import {authors,discoverLibrary,snowySections,snowyYears} from "./catalog.mjs";
import {mediaFile,titleOf} from "./data.mjs";
import {faLocalIds} from "./fa-library.mjs";
import {mapsRoot} from "./library-paths.mjs";
import {decodeName} from "./media-paths.mjs";

export const catalogName="map-atlas-catalog.json";
export const catalogPath=mapsRoot+"/"+catalogName;
const sections=["Maps","Scenes","Vista"];
const cze=authors.find(a=>a.name==="Czepeku");
const snow=authors.find(a=>a.name==="Snowy");
const builtin=new Set(snowyYears.values());
const basename=path=>path.split("/").at(-1);

// Persist only the display/search data. Paths to databases, scene documents,
// embedded scripts and user assets must never be supplied by a catalog file.
export async function buildCatalog({list,text,read,signal,faRows,progress=()=>{}}) {
  const data={format:"map-atlas-catalog/1",created:new Date().toISOString(),sections:{},snowy:[]};
  const errors=[];
  let folders=0;
  async function browse(dir) {
    signal.throwIfAborted();
    progress("Папок проверено · "+folders+" · "+decodeName(basename(dir)));
    try {
      const result=await list(dir);
      folders++;
      return result;
    } catch(e) {
      if(e.status===404 && sections.some(name=>dir===cze.root+"/"+name)) return {files:[],dirs:[]};
      throw e;
    }
  }
  async function collect(author,category,root) {
    const found=await discoverLibrary(author,category,browse,text,root);
    signal.throwIfAborted();
    if(found.errors.length) throw Error(found.errors[0]);
    const rows=[];
    for(const [i,p] of found.packs.entries()) {
      signal.throwIfAborted();
      if(p.images) {
        rows.push({root:p.root,images:p.images.map(basename)});
        continue;
      }
      const {id,name,version}=p.manifest;
      const title=titleOf(p.manifest);
      progress(category+" · "+(i+1)+" / "+found.packs.length+" · "+title);
      const row={root:p.root,title,id,name,version,indexed:p.indexed};
      try {
        const result=await read({...p,title},author===snow);
        if(author===snow) row.scenes=result.scenes.map(s=>[s._id,s.name]);
        else row.variants=result.options.map(v=>[v.name,basename(v.path),v.scene?.name??""]);
      } catch(e) {
        // A locked compendium still has a useful title. Load it on demand.
        if(author===snow) throw e;
        row.variants=[];
      }
      rows.push(row);
    }
    return rows;
  }
  for(const name of sections) data.sections[name]=await collect(cze,name,cze.root+"/"+name);
  // Store only positive local matches. Enabled modules and their indexes
  // belong to a world and must not be persisted in a shared library file.
  if(faRows) data.faLocalIds=[...await faLocalIds(faRows,browse,signal)].sort();
  const years=await snowySections(snow,browse,text,errors);
  signal.throwIfAborted();
  if(errors.length) throw Error(errors[0]);
  for(const [name,root] of years) {
    const packs=builtin.has(name) ? [] : await collect(snow,name,root);
    data.snowy.push({name,root,packs});
  }
  signal.throwIfAborted();
  return data;
}

function check(ok) {
  if(!ok) throw Error("Формат каталога не поддерживается или файл повреждён.");
}
function string(v) {
  check(typeof v==="string" && v.length<=4096);
  return v;
}
function segment(name) {
  const part=decodeName(string(name));
  check(part && part!=="." && part!==".." && !/[\\/\x00-\x1f]/.test(part) && !/[?#]/.test(name));
  return name;
}
function under(path,parent) {
  check(string(path)===parent || path.startsWith(parent+"/"));
  if(path!==parent) path.slice(parent.length+1).split("/").forEach(segment);
}

// Treat the file as untrusted. Reconstruct only allowed fields under the
// expected collection and re-read the real manifest for preview/import.
export function openCatalog(data) {
  check(data?.format==="map-atlas-catalog/1" && Number.isFinite(Date.parse(string(data.created))));
  check(Array.isArray(data.snowy) && data.sections);
  const library=new Map(),years=new Map();
  const stats={packs:0,variants:0,unreadable:0};
  function restore(rows,base,category,annual=false) {
    check(Array.isArray(rows));
    const roots=new Set(),packs=[];
    for(const row of rows) {
      const root=row.root;
      under(root,base);
      check(!roots.has(root));
      roots.add(root);
      stats.packs++;
      if(row.images) {
        check(Array.isArray(row.images) && row.images.length);
        const single=annual && root.slice(0,root.lastIndexOf("/"))===base && row.images.length===1 && basename(root)===row.images[0];
        const images=row.images.map(name=>{
          check(mediaFile.test(segment(name)));
          return single ? root : root+"/"+name;
        });
        const title=decodeName(basename(root));
        packs.push({root,category,images,title:single ? title.replace(/\.[^.]+$/,"") : title});
        stats.variants+=images.length;
        continue;
      }
      const title=string(row.title);
      const manifest={title};
      for(const field of ["id","name","version"]) if(row[field]!=null) manifest[field]=string(row[field]);
      const pack={root,title,category,manifest,indexed:row.indexed===true,fromCatalog:true};
      if(annual) {
        check(Array.isArray(row.scenes));
        for(const [id,name] of row.scenes) {
          packs.push({root,title:string(name),sourceId:string(id),annualPack:pack});
          stats.variants++;
        }
      } else {
        check(Array.isArray(row.variants));
        pack.hints=row.variants.map(([name,file,scene])=>({name:string(name),path:segment(file),scene:{name:string(scene)}}));
        if(!pack.hints.length) stats.unreadable++;
        stats.variants+=pack.hints.length;
        packs.push(pack);
      }
    }
    library.set(base,packs.sort((a,b)=>a.title.localeCompare(b.title)));
  }
  for(const category of sections) restore(data.sections[category],cze.root+"/"+category,category);
  for(const {name,root,packs} of data.snowy) {
    check(builtin.has(name) || /^\d{4}$/.test(string(name)));
    under(root,snow.root);
    check(root.split("/").length===snow.root.split("/").length+1 && !years.has(name));
    years.set(name,root);
    if(!builtin.has(name)) restore(packs,root,name,true);
  }
  for(const name of builtin) check(years.has(name));
  let localFA;
  if(data.faLocalIds!==undefined) {
    check(Array.isArray(data.faLocalIds) && data.faLocalIds.every(id=>/^[a-zA-Z0-9_-]{1,64}$/.test(string(id))));
    localFA=new Set(data.faLocalIds);
  }
  return {created:data.created,library,years,stats,localFA};
}

export async function loadCatalog(picker,json) {
  let files;
  try { ({files}=await picker.browse("data",mapsRoot,{extensions:[".json"]})); }
  catch { return null; } // First run can precede automatic folder creation.
  if(!files?.includes(catalogPath)) return null;
  return openCatalog(await json(catalogPath));
}

export async function saveCatalog(file,picker,json) {
  const result=await picker.upload("data",mapsRoot,file,{},{notify:false});
  if(!result || result.error || result.path && result.path!==catalogPath)
    throw Error("Сервер не сохранил файл под исходным именем.");
  const saved=await json(catalogPath);
  if(JSON.stringify(saved)!==await file.text()) throw Error("Не удалось подтвердить запись каталога.");
}
