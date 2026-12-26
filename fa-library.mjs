import {libraryPath,oldRoot} from "./library-paths.mjs";
import {bg, initial, ID} from "./data.mjs";
import {faAsset, faRoot, prepareFaScene} from "./fa.mjs";
import {mediaReferences} from "./diagnostic-media.mjs";
import {decodeName, pathKey, imageKey} from "./media-paths.mjs";

export const faModule="fa-battlemaps";
const defaults="fa_battlemaps";
const moduleRoot="modules/"+faModule;
const collection=faModule+".maps";

// Some original FA records (e.g. Mana Falls) contain duplicate separators.
function assetPath(src) {
  return typeof src==="string" && /^\/?(?:fa_battlemaps|modules\/fa-battlemaps)\//.test(src)
    ? src.replace(/^\//,"").replace(/\/{2,}/g,"/") : src;
}
function safePath(path) {
  return path && path.split("/").every(p=>p && !/^(?:\.|\.\.)$|[\\/:?#\x00-\x1f]/.test(decodeName(p)));
}

export function faDownloadPath(game) {
  try {
    const path=game.settings.get(faModule,"download-path").replaceAll("\\","/").replace(/^\/+|\/+$/g,"");
    if(safePath(path) && path!==oldRoot && !path.startsWith(oldRoot+"/")) return path;
  } catch { /* FA is optional. */ }
  return defaults;
}

// A module index entry describes a scene, not which media are installed.
// Traverse only existing branches of the user's FA tree. Never load images or
// compendium documents to decide which badges to show.
export async function faLocalIds(rows,browse,signal) {
  const root=faAsset(defaults+"/Maps");
  const targets=[];
  for(const row of rows) {
    const path=assetPath(row.preview);
    if(path?.startsWith(defaults+"/Maps/") && safePath(path)) targets.push({id:row.id,path:faAsset(path)});
  }
  const pending=targets.length ? [{dir:root,targets}] : [],ids=new Set();
  for(let i=0;i<pending.length;) {
    signal?.throwIfAborted();
    const batch=pending.slice(i,i+6);
    i+=batch.length;
    await Promise.all(batch.map(async({dir,targets})=>{
      let listing;
      try { listing=await browse(dir); }
      catch { return; }
      const dirs=new Set((listing.dirs??[]).map(d=>d.replace(/\/$/,"")));
      const next=new Map();
      for(const row of targets) {
        const slash=row.path.indexOf("/",dir.length+1);
        if(slash<0) {
          if(lookup(listing.files??[],row.path)) ids.add(row.id);
          continue;
        }
        const child=row.path.slice(0,slash);
        if(!dirs.has(child)) continue;
        if(!next.has(child)) next.set(child,[]);
        next.get(child).push(row);
      }
      for(const [dir,targets] of next) pending.push({dir,targets});
    }));
  }
  signal?.throwIfAborted();
  return ids;
}

export const moduleBadge=pack=>!!pack.compendium && !pack.local;

export async function faCatalog(game,rows,{browse,localIds,signal}={}) {
  const packs=new Map(rows.map(row=>[row.id,{...row,fa:true,title:row.name,root:faRoot+"/catalog/"+row.id+".json"}]));
  const errors=[];
  if(game.modules.get(faModule)?.active) {
    try {
      const compendium=game.packs.get(collection);
      const index=await compendium.getIndex({fields:["levels","initialLevel","background.src","img"]});
      for(const row of index.values()) {
        if(!row._id || !row.name) continue;
        const pack=packs.get(row._id) ?? {id:row._id,fa:true,root:collection+"."+row._id,
          name:row.name,title:row.name,preview:bg(row)};
        pack.compendium=compendium;
        pack.moduleTitle=row.name;
        packs.set(row._id,pack);
      }
    } catch { errors.push(collection+" — не удалось прочитать компендиум FA. Доступен встроенный каталог."); }
  }
  const all=[...packs.values()];
  const check=localIds ? all.filter(p=>!p.root.startsWith(faRoot+"/catalog/")) : all;
  const found=browse ? await faLocalIds(check,browse,signal) : new Set();
  for(const pack of all) {
    pack.local=!!localIds?.has(pack.id) || found.has(pack.id);
    if(moduleBadge(pack)) pack.title=pack.moduleTitle;
  }
  return {packs:all.sort((a,b)=>a.title.localeCompare(b.title)),errors};
}

export function nativeImport(world,id) {
  const prefix="Compendium."+collection+".";
  return world.find(scene=>{
    const source=scene._stats?.compendiumSource ?? scene.flags?.core?.sourceId;
    return !scene.flags?.[ID] && (source===prefix+"Scene."+id || source===prefix+id);
  });
}

// Keep exact references ahead of converted images. A trailing space before the
// extension exists in some FA exports (Forest River B). Never guess between files.
const image=/\.(?:webp|png|jpe?g|avif)$/i;
const stem=path=>imageKey(path).trimEnd().toLowerCase();
function lookup(files,path) {
  const exact=files.find(f=>pathKey(f)===pathKey(path));
  if(exact || !image.test(path)) return exact;
  const candidates=files.filter(f=>image.test(f) && stem(f)===stem(path));
  if(candidates.length===1) return candidates[0];
}

// Share directory listings across one scan. Do not fetch media or contact FA.
export function faReader({browse,json,downloadPath=defaults}) {
  const listings=new Map();
  async function files(path) {
    const dir=path.slice(0,path.lastIndexOf("/"));
    if(!listings.has(dir)) listings.set(dir,Promise.resolve().then(()=>browse(dir)).then(r=>r.files).catch(()=>null));
    return listings.get(dir);
  }
  return async function read(pack,signal) {
    let raw,fallback=false;
    const bundled=pack.root.startsWith(faRoot+"/catalog/");
    // Re-check the actual file before opening. A saved catalog can be stale.
    async function localMedia(src) {
      const path=assetPath(src);
      if(!path?.startsWith(defaults+"/Maps/") || !safePath(path)) return false;
      const target=faAsset(path);
      const entries=await files(target);
      return entries ? !!lookup(entries,target) : !!pack.local;
    }
    let local=await localMedia(pack.preview);
    signal?.throwIfAborted();
    const useModule=!!pack.compendium && !(local && bundled);
    if(useModule) {
      try {
        const doc=await pack.compendium.getDocument(pack.id);
        raw=doc.toObject();
        if(raw._id!==pack.id || !raw.levels?.length) throw Error("Несовместимая сцена FA");
      } catch(e) {
        if(!bundled) throw e;
        raw=null;
        fallback=true;
      }
    }
    raw??=await json(pack.root,signal);
    const live=useModule && !fallback;
    const firstTile=raw.tiles?.find(t=>t.texture?.src && !t.hidden && t.alpha!==0 &&
      t.width>=raw.width*0.8 && t.height>=raw.height*0.8);
    const preview=bg(raw) || pack.preview || firstTile?.texture.src || initial(raw)?.foreground?.src;
    if(!local && preview!==pack.preview) local=await localMedia(preview);
    const refs=mediaReferences(raw);
    if(preview) refs.set(preview,"preview");
    const replacements=new Map(), verified=new Set(), missing=new Set();
    for(const ref of refs.keys()) {
      const src=assetPath(ref);
      signal?.throwIfAborted();
      if(!safePath(src) || (!src.startsWith(defaults+"/") && !src.startsWith(moduleRoot+"/"))) continue;
      const original=src.startsWith(defaults+"/") ? downloadPath+src.slice(defaults.length) : src;
      const atlas=faAsset(src);
      // Purchased maps must remain independent of FA's downloader and
      // optional module assets, including foregrounds, tiles and sounds.
      const paths=local ? [atlas] : [...new Set([atlas,original,src])];
      let target=live && !local ? original : atlas,listed=false;
      for(const path of paths) {
        const entries=await files(path);
        if(!entries) continue;
        listed=true;
        const match=lookup(entries,path);
        if(match) {
          target=match;
          verified.add(match);
          break;
        }
      }
      if(listed && !verified.has(target)) missing.add(target);
      replacements.set(ref,target);
    }
    const resolve=src=>replacements.get(src) ?? (live && !local ? src?.replace(/^fa_battlemaps\//,()=>downloadPath+"/") : faAsset(src));
    const data=prepareFaScene(raw,pack.id,resolve);
    return {data,raw,preview:resolve(preview),verified,missing,fallback,live,local};
  };
}

const tree=/tree|canop|foliage|leaves/i;
export function faLayers(data) {
  const layers=[];
  for(const level of data.levels??[]) {
    if(level.foreground?.src) layers.push({field:"foreground",id:level._id,src:level.foreground.src});
  }
  for(const tile of data.tiles??[]) {
    const src=tile.texture?.src;
    if(src && tree.test(src.split("/").at(-1).replace(/street/gi,""))) layers.push({field:"texture",id:tile._id,src,tile});
  }
  return layers;
}

// Only patch Atlas-owned paths still matching the source, by embedded ID.
// Keep GM edits, opacity, occlusion, levels, transforms and automation intact.
export function faLayerRepairs(current,{raw,data,verified}) {
  const patches={levels:[],tiles:[]};
  for(const {field,id,src} of faLayers(data)) {
    if(!verified.has(src)) continue;
    const key=field==="foreground" ? "levels" : "tiles";
    const original=raw[key]?.find(o=>o._id===id)?.[field]?.src;
    const before=current[key]?.find(o=>o._id===id)?.[field]?.src;
    if(!original || !before || pathKey(before)===pathKey(src)) continue;
    if(![original,faAsset(original)].some(path=>pathKey(path)===pathKey(libraryPath(before)))) continue;
    patches[key].push({_id:id,[field+".src"]:src});
  }
  return patches;
}

// Inspect the actual scene when available, including edits made after import.
export async function inspectFaLayers(template,current,probe) {
  const result={checked:0,occlusion:0,hidden:0,absent:0,failed:new Map()};
  const seen=new Set();
  for(const {field,id} of faLayers(template)) {
    const rows=field==="foreground" ? current.levels : current.tiles;
    const obj=rows?.find(o=>o._id===id);
    const src=obj?.[field]?.src;
    if(!src) {result.absent++;continue;}
    if(field==="texture") {
      if(obj.hidden || obj.alpha===0) result.hidden++;
      if(obj.occlusion?.modes?.length && obj.occlusion.alpha<1) result.occlusion++;
    }
    if(seen.has(src)) continue;
    seen.add(src);
    const status=await probe(src);
    result.checked++;
    if(status.error || status.warning) result.failed.set(src,status.error??status.warning);
  }
  return result;
}
