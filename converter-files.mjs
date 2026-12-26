import {dataPath,mediaLinks,outputName,rewriteFile} from "./converter-paths.mjs";
import {encodeMedia} from "./converter-media.mjs";
import {scanDocuments,updateDocuments} from "./document-paths.mjs";

export const backupName="_vtt-converter-backup";
const metadata=/\.(?:json|jsonl|ndjson|db|html?|css)$/i;
const folded=value=>value.normalize("NFC").toLowerCase();
const same=(a,b)=>a.size===b.size && a.lastModified===b.lastModified;
const ignored=name=>name.startsWith(".") || [backupName,"node_modules"].includes(folded(name));

async function unchanged(row) {
  const file=await row.handle.getFile();
  if(!same(row,file)) throw Error("После проверки файл изменился — "+row.path);
  return file;
}

async function textOf(file) {
  if(file.size>128*1024*1024) throw Error("Текстовый файл больше 128 МБ. Выбери папку поменьше.");
  return new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
}

export async function inspectFolder(root,{images=true,videos=true,signal,progress=()=>{}}={}) {
  if(/^(?:data|modules|worlds|systems|_vtt-converter-backup)$/i.test(root.name))
    throw Error("Выбери папку коллекции, например Data/Atlas/Maps.");
  const jobs=[],texts=[],skipped=[],binary=[],packages=[];
  let bytes=0;
  async function visit(dir,parent) {
    signal?.throwIfAborted();
    progress(parent||root.name);
    const files=[],names=new Set(),counts=new Map();
    for await(const [name,handle] of dir.entries()) {
      signal?.throwIfAborted();
      names.add(folded(name));
      if(ignored(name)) continue;
      const path=parent+name;
      if(handle.kind==="directory") {files.push({path,handle});continue;}
      const target=outputName(name);
      if(!target && !metadata.test(name)) continue;
      if(target) {
        const key=folded(target);
        counts.set(key,(counts.get(key)??0)+1);
        if(target.endsWith(".webp") ? !images : !videos) continue;
      }
      files.push({path,handle,target});
    }
    if(names.has("world.json") || (names.has("worlds") && names.has("modules")))
      throw Error("Папки миров и весь Data обрабатывать нельзя. Выбери только каталог медиа.");
    if(names.has("current") && [...names].some(n=>n.startsWith("manifest-"))) {
      binary.push(parent);
      return;
    }
    for(const row of files) {
      signal?.throwIfAborted();
      const {path,handle,target}=row;
      if(handle.kind==="directory") {await visit(handle,path+"/");continue;}
      if(target && (names.has(folded(target)) || counts.get(folded(target))>1 || /[\\:?#\x00-\x1f]/.test(path))) {
        skipped.push(path+" — совпадение имён или небезопасный путь");
        continue;
      }
      const file=await handle.getFile();
      Object.assign(row,{dir,size:file.size,lastModified:file.lastModified});
      if(target) {jobs.push(row);bytes+=file.size;continue;}
      if(/\.db$/i.test(path) && new Uint8Array(await file.slice(0,512).arrayBuffer()).includes(0)) {
        binary.push(path); continue;
      }
      if(handle.name==="module.json") {
        const manifest=JSON.parse(await textOf(file));
        const id=manifest.id??manifest.name;
        if(typeof id==="string" && /^[\w.-]+$/.test(id)) packages.push([parent,id]);
      }
      texts.push(row);
    }
  }
  await visit(root,"");
  return {root,jobs,texts,skipped,bytes,binary,packages};
}

async function absent(dir,name) {
  try {await dir.getFileHandle(name);return false;}
  catch(e) {if(e.name!=="NotFoundError") throw e;return true;}
}

async function writeBlob(handle,blob) {
  const stream=await handle.createWritable();
  await blob.stream().pipeTo(stream);
  if((await handle.getFile()).size!==blob.size) throw Error("Запись не завершена — "+handle.name);
}

async function saveCopy(folder,path,blob) {
  const parts=path.split("/");
  const name=parts.pop();
  for(const part of parts) folder=await folder.getDirectoryHandle(part,{create:true});
  if(!await absent(folder,name)) throw Error("Копия уже существует — "+path);
  await writeBlob(await folder.getFileHandle(name,{create:true}),blob);
}

export async function worldChanges(world,report,route,confirmPlan,progress) {
  if(report?.format!=="vtt-media-converter/1" || !Array.isArray(report.files)) throw Error("Выбери changes.json из резервной папки.");
  const replace=mediaLinks(report.base,report.files,{route});
  const preview=await scanDocuments(world,replace);
  if(preview.failed.length) throw Error("Не удалось проверить документы мира — "+preview.failed.slice(0,5).join(", "));
  if(!preview.fields) return 0;
  if(confirmPlan && !confirmPlan(preview)) throw Error("Обновление мира отменено.");
  const result=await updateDocuments(world,preview,progress);
  if(result.failed.length || result.skipped) throw Error("Часть документов пропущена. Проверь мир и повторно примени changes.json.");
  return result.updated;
}

async function removeOutput(row) {
  const current=await row.dir.getFileHandle(row.target);
  if(await current.isSameEntry(row.output) && (!row.saved || same(row.saved,await current.getFile())))
    await row.dir.removeEntry(row.target);
}

export async function convertFolder(plan,options) {
  if(!globalThis.navigator?.locks) return runConversion(plan,options);
  return navigator.locks.request("vtt-media-converter",{ifAvailable:true},lock=>{
    if(!lock) throw Error("Конвертация уже выполняется в другом окне.");
    return runConversion(plan,options);
  });
}

async function runConversion(plan,{base,quality=80,backup=true,smaller=false,world,route,
  signal=new AbortController().signal,progress=()=>{},warn=()=>{}}) {
  base=dataPath(base);
  const {root,jobs,texts,packages}=plan;
  const aliases=new Map(packages.map(([parent,id])=>[(base+"/"+parent).slice(0,-1),id]));
  const done=[],changed=[];
  const jobId=new Date().toISOString().replaceAll(":","-")+"-"+crypto.randomUUID().slice(0,8);
  const result={created:0,removed:0,documents:0,rewritten:0,before:0,after:0,errors:[],backup:backupName+"/"+jobId};
  let committing=false;
  const issue=msg=>{result.errors.push(msg);warn(msg);};
  try {
    for(const [i,source] of jobs.entries()) {
      const row={...source};
      signal.throwIfAborted();
      const notify=p=>progress("Конвертация",i+p,jobs.length,row.path);
      notify(0);
      try {
        const input=await unchanged(row);
        if(!await absent(row.dir,row.target)) throw Error("Файл назначения уже существует.");
        row.output=await row.dir.getFileHandle(row.target,{create:true});
        await encodeMedia(input,row.output,quality,signal,notify);
        row.saved=await row.output.getFile();
        if(!row.saved.size) throw Error("Пустой результат.");
        if(smaller && row.saved.size>=input.size) throw Error("Размер не уменьшился.");
        done.push(row);
      } catch(e) {
        if(row.output) await removeOutput(row);
        signal.throwIfAborted();
        issue(row.path+" — "+e.message);
      }
    }
    signal.throwIfAborted();
    if(!done.length) return result;
    const report={format:"vtt-media-converter/1",base,files:done.map(row=>row.path)};
    report.skipped=[...plan.skipped,...result.errors];
    const replace=mediaLinks(base,report.files,{packages:aliases,route});
    const copies=await (await root.getDirectoryHandle(backupName,{create:true})).getDirectoryHandle(jobId,{create:true});
    // Stage and verify all metadata and backups before the first reference
    // changes. Never hold a library's worth of media or text in memory.
    for(const [i,row] of texts.entries()) {
      signal.throwIfAborted();
      progress("Проверка ссылок",i,texts.length,row.path);
      try {
        const file=await unchanged(row);
        const text=await textOf(file);
        if(rewriteFile(row.path,text,base,replace)===text) continue;
        await saveCopy(copies,"files/"+row.path+".bak",file);
        changed.push(row);
      } catch(e) { throw Error(row.path+" — "+e.message); }
    }
    for(const [i,row] of done.entries()) {
      signal.throwIfAborted();
      progress(backup?"Копирование":"Проверка файлов",i,done.length,row.path);
      const original=await unchanged(row);
      if(backup) await saveCopy(copies,"files/"+row.path+".bak",original);
      if(!same(row.saved,await row.output.getFile())) throw Error("Результат изменён — "+row.target);
    }
    signal.throwIfAborted();
    // Record the planned metadata edits before committing them. These names
    // also identify the original files in files/*.bak after an interruption.
    report.referenceFiles=changed.map(row=>row.path);
    report.binarySkipped=plan.binary;
    await saveCopy(copies,"changes.json",new Blob([JSON.stringify(report,null,2)]));
    signal.throwIfAborted();
    // From here on some records may point at the new files. On failure keep
    // both sets, with a replayable report and the original metadata.
    committing=true;
    progress("Обновление ссылок",0,changed.length,"",true);
    for(const [i,row] of changed.entries()) {
      progress("Обновление ссылок",i,changed.length,row.path,true);
      const value=rewriteFile(row.path,await textOf(await unchanged(row)),base,replace);
      await writeBlob(row.handle,new Blob([value]));
      if(await textOf(await row.handle.getFile())!==value) throw Error("Проверка записи не пройдена — "+row.path);
      result.rewritten++;
    }
    if(world) {
      progress("Проверка мира",0,0,"",true);
      result.documents=await worldChanges(world,report,route,null,(i,n)=>progress("Обновление мира",i,n,"",true));
    }
    result.created=done.length;
    result.referenceFiles=report.referenceFiles;
    for(const [i,row] of done.entries()) {
      progress("Замена оригиналов",i,done.length,row.path,true);
      try {
        const handle=await row.dir.getFileHandle(row.handle.name);
        if(!await handle.isSameEntry(row.handle) || !same(row.saved,await row.output.getFile())) throw Error("Файл изменился.");
        await unchanged(row);
        await row.dir.removeEntry(row.handle.name);
        result.removed++;
        result.before+=row.size;
        result.after+=row.saved.size;
      } catch(e) {issue(row.path+" — оригинал оставлен. "+e.message);}
    }
    return result;
  } catch(e) {
    if(!committing) {
      for(const row of done) {
        try {await removeOutput(row);} catch {warn("Проверь оставшийся файл — "+row.path);}
      }
      throw e;
    }
    throw Error(e.message+" Обе версии оставлены. Копии и отчёт — "+result.backup);
  }
}
