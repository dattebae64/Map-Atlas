import {ID,bg,sceneData,matchImport,originalLevel} from "./data.mjs";
import {prepareFaScene,faAsset} from "./fa.mjs";
import {faTargets,linkFaScene} from "./fa-links.mjs";
import {bounded,label,mediaReferences,mediaProbe} from "./diagnostic-media.mjs";

const collections=["walls","lights","tiles","sounds","regions","tokens","drawings","notes","levels"];
const shortId=id=>typeof id==="string" && /^[\w-]{1,64}$/.test(id) ? id : undefined;
function reason(e) {
  if(Number.isInteger(e?.status)) return "http_"+e.status;
  if(e?.name==="TimeoutError") return "timeout";
  if(e?.name==="SyntaxError") return "invalid_json";
  if(e?.message?.includes("контрольная сумма")) return "leveldb_checksum";
  if(e?.message?.startsWith("LevelDB:")) return "leveldb_read";
  if(e?.message?.includes("В подключённой папке отсутствует")) return "local_pack_incomplete";
  if(e?.message?.includes("индекс сцен")) return "invalid_scene_index";
  if(e?.message?.includes("нет сцен с фоном")) return "no_usable_scene";
  if(e?.message?.includes("Несколько файлов Snowy")) return "ambiguous_media";
  if(e?.message?.includes("Не удалось прочитать папку Snowy")) return "snowy_directory";
  if(e?.message?.includes("Не найден файл Snowy")) return "missing_media";
  if(e?.message?.includes("Размер изображения")) return "size_mismatch";
  return "read_failed";
}
function validate(data,Scene,issue) {
  if(!(data.width>0 && data.height>0)) issue("error","invalid_dimensions");
  if(Math.max(data.width,data.height)>16384) issue("warning","large_texture");
  const levels=new Set(data.levels?.map(l=>l._id));
  if(!levels.has(data.initialLevel)) issue("error","invalid_initial_level");
  for(const field of collections) {
    const rows=data[field]??[];
    if(!Array.isArray(rows)) {issue("error","invalid_collection",{field}); continue;}
    const ids=new Set();
    for(const obj of rows) {
      if(!obj._id || ids.has(obj._id)) issue("error","invalid_embedded_id",{field,id:shortId(obj._id)});
      ids.add(obj._id);
      if(obj.levels?.some(id=>!levels.has(id))) issue("error","unknown_level",{field,id:shortId(obj._id)});
      if(field==="walls" && (!Array.isArray(obj.c) || obj.c.length!==4 || !obj.c.every(Number.isFinite)))
        issue("error","invalid_wall",{id:shortId(obj._id)});
    }
  }
  // Synchronous, isolated model validation only. Never call create/update or run actions.
  if(typeof Scene==="function") {
    try {
      const model=new Scene(structuredClone(data),{strict:true,temporary:true});
      if(model.invalid || model.validate?.({strict:true})===false) issue("error","foundry_invalid");
    } catch(e) {
      const fields=Object.keys(e?.failure?.fields??{}).filter(k=>/^[a-zA-Z]+$/.test(k)).slice(0,12);
      const kind=shortId(e?.name);
      issue("error","foundry_validation",{kind,fields});
    }
  }
}

export async function diagnose(ctx) {
  const {packs,signal,progress,deep,world,Scene}=ctx;
  const targets=faTargets(world);
  const probe=ctx.probe ?? mediaProbe(ctx);
  const summary={packs:packs.length,finishedPacks:0,packErrors:0,scenes:0,ok:0,warnings:0,errors:0,media:0};
  const report={format:1,started:new Date().toISOString(),...ctx.info,mode:deep?"deep":"quick",
    modelValidation:typeof Scene==="function",summary,scanErrors:ctx.scanErrors,packFailures:[],scenes:[]};
  const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  let lastYield=0;
  async function tick(title) {
    signal.throwIfAborted();
    if(performance.now()-lastYield<75) return;
    progress(summary,title);
    await pause();
    lastYield=performance.now();
    signal.throwIfAborted();
  }
  async function inspect(pack,variant,warnings,group) {
    const row={pack:label(pack.title),packId:shortId(pack.manifest?.id??pack.snowyModule),
      name:label(variant.name),sourceId:shortId(variant.id??variant.scene?._id),
      issues:[],media:0};
    let failed=false;
    function issue(severity,code,details={}) {
      if(severity==="error") failed=true;
      if(row.issues.length<50) row.issues.push({severity,code,stage,...details});
      else row.omitted=(row.omitted??0)+1;
    }
    let stage="source";
    try {
      await tick(row.name);
      for(const warning of warnings) issue("warning",warning.startsWith("LevelDB:")?"incomplete_leveldb":"directory_unavailable");
      let data,primary,existing;
      if(pack.fa) {
        const raw=await bounded(s=>ctx.json(pack.root,s),signal);
        if(raw._id!==pack.id) throw Error("ID");
        data=prepareFaScene(raw,pack.id);
        existing=targets.get(pack.id);
        if(existing===null) issue("warning","duplicate_import");
        if(existing?.flags?.[ID]?.pending?.length) issue("warning","pending_world_links");
        if(existing?.toObject) {
          const repair=linkFaScene(existing.toObject(),targets,raw);
          if(repair.tiles.length || repair.walls.length || repair.regions.length) issue("warning","world_links_outdated");
        }
        data._id=existing?._id ?? pack.id;
        const links=linkFaScene(data,targets,raw);
        for(const ref of links.issues) issue("warning","missing_target",{ref});
        if(links.pending.length) issue("warning","needs_other_scene",{
          count:links.pending.length,sourceIds:[...new Set(links.pending.flatMap(item=>item.paths.map(p=>shortId(p.split(".")[1]))))]
        });
        for(const key of ["levels","walls","tiles","lights"]) {
          if(pack[key]!==undefined && pack[key]!==data[key]?.length) issue("warning","index_mismatch",{field:key});
        }
        primary=faAsset(pack.preview);
      } else {
        let v=variant;
        if(pack.snowyModule) {
          const raw=await bounded(s=>ctx.json(pack.catalog+"/"+variant.id+".json",s),signal);
          if(raw._id!==variant.id) throw Error("ID");
          stage="snowy_media";
          row.background=label(bg(raw));
          const scene=await bounded(()=>ctx.snowy(raw,pack),signal,60000);
          v={scene,name:raw.name,path:bg(scene),exact:true};
        }
        if(group) {
          const match=matchImport(world,v,group.options,pack,group.originalRoot);
          if(match?.conflict) issue("warning","duplicate_import");
          existing=match?.scene;
        } else {
          const matches=world.filter(doc=>doc.flags?.[ID]?.pack===pack.root && doc.flags[ID].sourceId===variant.id);
          if(matches.length>1) issue("warning","duplicate_import");
          else existing=matches[0];
        }
        if(existing?.toObject) {
          const flag=existing.flags[ID] ?? existing.flags["czepeku-atlas"];
          try {
            const level=originalLevel(existing.toObject(),flag,v.path);
            if(level.background.src!==v.path) issue("warning","world_path_outdated");
          } catch {issue("warning","world_background_changed");}
        }
        primary=v.path;
        const size={width:v.scene.width,height:v.scene.height};
        if(!primary) issue("error","no_background");
        else {
          stage="background";
          row.background=label(primary);
          const result=await probe(primary);
          row.media++;
          if(result.error || result.warning) issue(result.error?"error":"warning",result.error??result.warning,{field:"background",file:row.background});
          if(result.width) {
            size.width=result.width;
            size.height=result.height;
            row.mediaSize=[size.width,size.height];
          } else if(v.imageOnly) {
            // There is no authored scene or size to validate until the image is decoded.
            row.dimensionsUnchecked=true;
          }
        }
        stage="prepare";
        data=sceneData(v,pack,size);
        if(pack.snowyModule || pack.scene) data.name=v.scene.name;
        if(!v.exact) issue("warning","borrowed_settings");
      }
      row.imported=!!existing;
      if(existing?.invalid) issue("error","invalid_world_document");
      stage="validate";
      if(!row.dimensionsUnchecked) row.size=[data.width,data.height];
      row.counts=Object.fromEntries(collections.map(k=>[k,data[k]?.length??0]));
      if(!row.dimensionsUnchecked) validate(data,Scene,issue);
      else row.modelSkipped="image_size_unknown";
      stage="assets";
      const paths=mediaReferences(data);
      if(pack.fa && primary && !paths.has(primary)) paths.set(primary,"preview");
      if(!pack.fa) paths.delete(primary);
      for(const [path,field] of paths) {
        await tick(row.name);
        const result=await probe(path);
        row.media++;
        if(result.error || result.warning) {
          const code=result.error??result.warning;
          const file=code==="external_media" ? undefined : label(path);
          issue(result.error && field!=="preview"?"error":"warning",code,{field:field.slice(0,120),file});
        }
      }
    } catch(e) {
      signal.throwIfAborted();
      issue("error",e?.message==="ID"?"id_mismatch":reason(e),{stage});
    }
    signal.throwIfAborted();
    row.status=failed?"errors":row.issues.length?"warnings":"ok";
    summary[row.status]++;
    summary.scenes++;
    summary.media+=row.media;
    report.scenes.push(row);
  }
  try {
    for(const pack of packs) {
      await tick(pack.title);
      try {
        if(pack.fa) await inspect(pack,{name:pack.title,id:pack.id},[]);
        else if(pack.snowyModule) {
          for(const variant of pack.variants) await inspect(pack,variant,[]);
        } else if(pack.scene) {
          await inspect(pack,{scene:pack.scene,id:pack.sourceId,name:pack.title,path:bg(pack.scene),exact:true},pack.warnings??[]);
        } else {
          const result=await bounded(()=>ctx.readPack(pack),signal,120000);
          for(const v of result.options) await inspect(pack,v,result.warnings,result);
        }
      } catch(e) {
        signal.throwIfAborted();
        summary.packErrors++;
        report.packFailures.push({pack:label(pack.title),code:reason(e)});
      }
      summary.finishedPacks++;
    }
  } catch(e) {
    if(!signal.aborted) throw e;
  }
  report.finished=new Date().toISOString();
  report.cancelled=signal.aborted;
  report.complete=!report.cancelled && !summary.packErrors && !ctx.scanErrors.length && summary.scenes>0;
  return report;
}
