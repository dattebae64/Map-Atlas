import {ID,baseChoices,withBase,sceneData} from "./data.mjs";
import {tagLibrary} from "./czepeku.mjs";
import {decodeName,pathKey} from "./media-paths.mjs";

const key=value=>decodeName(value).toLowerCase().replace(/[^a-z0-9]/g,"");
const stem=path=>path.split("/").pop().replace(/\.[^.]+$/,"");
function byVariant(items,variant) {
  const clean=s=>key(s).replace(/(ungridded|gridless|animated|4k|hd)+$/,"");
  const target=key(variant);
  return items.find(v=>clean(v.name)===target) ??
    items.find(v=>clean(stem(v.path)).endsWith(target));
}
export function preferred(items,variant) {
  return byVariant(items,variant) ?? items[0];
}

// Several markers can refer to distinct variants in a single map pack.
// Keep one generic entry for an unrecognized local variant, never six copies.
export function pointState(locations,point,items) {
  const related=locations.filter(l=>l.map===point.map);
  if(related.length===1) return "group";
  if(byVariant(items,point.variant)) return "variant";
  if(related[0]===point && !related.some(l=>byVariant(items,l.variant))) return "group";
  return "missing";
}

export async function resolveMarkers(rows,read) {
  for(const row of rows) {
    const groups=new Map();
    for(const point of row.points) {
      if(!point.targets.length || row.points.filter(p=>p.map===point.map).length===1) continue;
      if(!groups.has(point.map)) {
        const choices=[];
        for(const job of point.targets) {
          if(job.pack.images) choices.push(...job.pack.images.map(path=>({path,name:stem(path)})));
          else if(job.pack.hints) choices.push(...job.pack.hints);
          else try {
            for(const {path,name} of await read(job.pack)) choices.push({path,name});
          } catch { /* Leave a generic marker if the pack needs reconnecting. */ }
        }
        groups.set(point.map,choices);
      }
      const state=pointState(row.points,point,groups.get(point.map));
      if(state==="missing") point.targets=[];
      if(state==="group") point.generic=true;
    }
  }
}

// Loose downloads can be in a subdirectory (e.g. 4K) or directly in Vista.
// Only accept a known group with an exact title or a known variant suffix.
function loosePacks(pack,rows) {
  const names=pack.root.split("/").slice(4).reverse().map(key);
  const parent=names.map(n=>rows.find(r=>key(r.title)===n || key(r.slug)===n)).find(Boolean);
  const groups=new Map();
  for(const path of pack.images) {
    const name=key(stem(path)).replace(/^(?:gl|czepeku|vista|\d+)+/,"").replace(/(?:ungridded|gridless|animated|4k|hd)+$/,"");
    const row=parent ?? rows.find(r=>{
      const title=key(r.title);
      return name===title || (name.startsWith(title) &&
        Object.keys(r.variants).some(v=>name===title+key(v)));
    });
    if(!row) continue;
    if(!groups.has(row)) groups.set(row,{...pack,title:row.title,images:[]});
    groups.get(row).images.push(path);
  }
  return [...groups.values()];
}

export function vistaLibrary(vistas,index,sections,related) {
  // Include only directly linked maps at the original author's pin.
  const neighbors=new Map();
  for(const vista of vistas) for(const {map} of vista.locations) {
    if(!neighbors.has(map)) neighbors.set(map,(related?.("Maps",map)??[])
      .filter(r=>r.section==="Maps").map(r=>r.slug));
  }
  const libraries={};
  for(const section of ["Maps","Scenes"]) {
    const source=sections[section].filter(p=>!p.missing);
    const local=source.filter(p=>p.reference || !p.images);
    const loose=source.filter(p=>!p.reference && p.images);
    if(section==="Scenes") {
      const extra=sections.Vista ?? [];
      local.push(...extra.filter(p=>!p.images));
      loose.push(...extra.filter(p=>p.images));
    }
    const rows=index[section].filter(r=>vistas.some(v=>section==="Scenes" && v.slug===r.slug ||
      v.locations.some(l=>section==="Maps" ? (l.map===r.slug || neighbors.get(l.map).includes(r.slug)) : l.scene===r.slug)));
    const packs=[...local.map(p=>({...p})),...loose.flatMap(p=>loosePacks(p,rows))];
    libraries[section]=tagLibrary(index,section,packs);
  }
  function members(section,slug) {
    return libraries[section].packs.filter(p=>p.reference?.slug===slug);
  }
  const packs=vistas.map(vista=>{
    const jobs=[],facets=[];
    const groups=new Map();
    function group(section,slug) {
      if(!slug) return [];
      const id=section+"/"+slug;
      if(groups.has(id)) return groups.get(id);
      const parts=members(section==="Vista" ? "Scenes" : section,slug);
      const found=parts.filter(p=>!p.missing).map(pack=>({section,slug,title:pack.reference.title,pack}));
      groups.set(id,found);
      jobs.push(...found);
      for(const p of parts) {
        const name=p.reference.title.toLowerCase()+" ";
        for(const f of p.facets) facets.push({...f,text:name+f.text,missing:!!p.missing});
      }
      return found;
    }
    const overview=group("Vista",vista.slug);
    const points=vista.locations.map((loc,i)=>{
      const title=members("Maps",loc.map)[0].reference.title;
      const targets=[...group("Maps",loc.map),...group("Scenes",loc.scene)];
      for(const slug of neighbors.get(loc.map)) {
        for(const job of group("Maps",slug)) {
          job.via??=[];
          if(!job.via.includes(loc.map)) job.via.push(loc.map);
          targets.push(job);
        }
      }
      return {...loc,number:i+1,title,targets};
    });
    return {title:vista.title,root:"vista:"+vista.slug,vista,jobs,overview,points,facets,missing:!jobs.length};
  });
  return {packs:packs.sort((a,b)=>a.title.localeCompare(b.title)),search:libraries.Maps.search};
}

// Do not request stale compendium backgrounds that are absent from the local directory.
export async function vistaOptions(pack,read,list) {
  const {options}=await read(pack);
  if(pack.images) return options;
  const dirs=new Map(),available=[];
  for(const v of options) {
    if(!v.path.startsWith(pack.root+"/")) continue;
    const dir=v.path.slice(0,v.path.lastIndexOf("/"));
    if(!dirs.has(dir)) {
      try { dirs.set(dir,new Set((await list(dir)).files.map(pathKey))); }
      catch { dirs.set(dir,null); } // Some hosts allow media but hide listings.
    }
    if(!dirs.get(dir) || dirs.get(dir).has(pathKey(v.path))) available.push(v);
  }
  return available;
}

function identity(section,path,sourceId) {
  return JSON.stringify([section,pathKey(path),sourceId??""]);
}

export async function importVista(row,{world,Folder,Scene,read,probe,progress,signal,cover}) {
  if(!world.user.isGM) throw Error("Импорт доступен только ведущему.");
  const {slug,title}=row.vista;
  const report={created:0,existing:0,unavailable:0,errors:[]};
  const known=new Set(),folders=new Map();
  let primary=false;
  for(const s of world.scenes.contents ?? world.scenes) {
    const f=s.flags?.[ID];
    if(f?.vista?.slug!==slug || !f.path) continue;
    known.add(identity(f.vista.section,f.path,f.sourceId));
    if(f.vista.primary) primary=true;
  }
  for(const f of world.folders.contents ?? world.folders) {
    const meta=f.flags?.[ID]?.vistaFolder;
    if(f.type==="Scene" && meta?.slug===slug) folders.set(meta.key,f.id);
  }
  async function folder(key,name,parent=null) {
    if(folders.has(key)) return folders.get(key);
    const doc=await Folder.create({type:"Scene",name,folder:parent,flags:{[ID]:{vistaFolder:{slug,key}}}});
    if(!doc) throw Error("Не удалось создать папку "+name);
    folders.set(key,doc.id);
    return doc.id;
  }
  async function destination(job,main) {
    const root=await folder("root","Vista · "+title);
    if(main) return root;
    const part=await folder(job.section,job.section==="Vista" ? "Варианты Vista" : job.section,root);
    if(job.section==="Vista") return part;
    return folder(job.section+"/"+job.slug,job.title,part);
  }
  // Overview first, then one pack and one decoded image at a time.
  const jobs=[...row.jobs];
  if(cover) jobs.sort((a,b)=>Number(b===cover.job)-Number(a===cover.job));
  for(const [i,job] of jobs.entries()) {
    if(signal.aborted) break;
    const {pack,section}=job;
    const prefix=(i+1)+" / "+jobs.length+" · "+section+" · "+job.title;
    progress(prefix);
    let options;
    try { options=await read(pack); }
    catch(e) { report.errors.push(job.title+" — "+e.message); continue; }
    if(!options.length) { report.unavailable++; continue; }
    if(section==="Vista") {
      const first=options.find(v=>v.path===cover?.path) ?? preferred(options,"Original Day");
      options=[first,...options.filter(v=>v!==first)];
    }
    for(const [j,v] of options.entries()) {
      if(signal.aborted) break;
      const id=identity(section,v.path,v.exact ? v.scene._id : undefined);
      if(known.has(id)) { report.existing++; continue; }
      progress(prefix+" · "+(j+1)+" / "+options.length+" · "+v.name);
      let media;
      try { media=await probe(v.path); }
      catch { report.unavailable++; continue; }
      if(signal.aborted) break;
      try {
        const variant=v.bases ? withBase(v,baseChoices(v,media.size).selected) : v;
        const data=sceneData(variant,pack,media.size);
        const main=section==="Vista" && !primary;
        data.thumb=media.thumb;
        data.folder=await destination(job,main);
        data.flags[ID].vista={slug,title,section,group:job.slug,primary:main,variant:v.name};
        if(job.via) data.flags[ID].vista.via=[...job.via];
        if(main) data.name="Vista · "+title;
        const created=await Scene.create(data,{keepEmbeddedIds:true});
        if(!created) throw Error("Foundry отменил создание сцены.");
        known.add(id);
        if(main) primary=true;
        report.created++;
      } catch(e) { report.errors.push(job.title+" · "+v.name+" — "+e.message); }
    }
  }
  return report;
}
