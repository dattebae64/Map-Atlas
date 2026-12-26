import {libraryPath,samePack} from "./library-paths.mjs";
import {converted,decodeName,pathKey} from "./media-paths.mjs";
export const ID = "map-atlas";
export const videoFile = /\.(?:webm|mp4|m4v|ogv|mov|mkv)(?:[?#].*)?$/i;
export const mediaFile = /\.(?:webp|png|jpe?g|bmp|avif|webm|mp4|m4v|ogv|mov|mkv)(?:[?#].*)?$/i;
const brand = /cze[\s_-]*(?:(?:and|&|n)[\s_-]*)?peku/i;
export function isPack(manifest) {
  return brand.test([manifest.id, manifest.name, manifest.title, ...(manifest.authors ?? []).map(a => a.name ?? a)].join(" ")) &&
    manifest.packs?.some(p => (p.type ?? p.entity) === "Scene");
}
export function titleOf(manifest) {
  return (manifest.title || manifest.id || manifest.name || "Без названия").replace(/^cze[\s_-]*(?:(?:and|&|n)[\s_-]*)?peku\s*[-–—:|]?\s*/i, "") || manifest.title;
}
export function unpack(text) {
  const records = new Map();
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (!row._id) continue;
    if (row.$$deleted) records.delete(row._id);
    else records.set(row._id, row);
  }
  return [...records.values()];
}
export const initial = s => s.levels?.find(l=>l._id===s.initialLevel) ?? s.levels?.[0];
export const bg = s => initial(s)?.background?.src || s.background?.src || s.img;
const rank = p => /original[_ -]day/i.test(p) ? 0 : /original[_ -]night/i.test(p) ? 1 : 2;
const stem = p => decodeName(p.split("/").pop()).replace(/\.[^.]+$/, "");
export function variants(scenes, files, title) {
  const images = new Map();
  for (const scene of scenes) {
    const path = bg(scene);
    if (!path) continue;
    if(!images.has(path)) images.set(path,[]);
    images.get(path).push(scene);
  }
  const paths = [...new Set([...images.keys(), ...files])].sort((a,b) => rank(a)-rank(b) || a.localeCompare(b));
  const names = paths.map(stem);
  // Strip only shared filename tokens, retaining at least one token for the label.
  const prefix = (names[0] ?? "").split("_");
  prefix.pop();
  while (prefix.length && !names.every(n => n.startsWith(prefix.join("_") + "_"))) prefix.pop();
  const bases = [...images.values()].flat();
  return paths.flatMap(path => (images.get(path) ?? [null]).map((scene,i) => {
    let name = stem(path).slice(prefix.length ? prefix.join("_").length+1 : 0)
      .replace(/[_ -]Ungridded$/i,"").replaceAll("_"," ").replace(/([a-z])([A-Z])/g,"$1 $2");
    const authorName = scene?.name?.match(/\(([^()]+)\)$/)?.[1];
    const key = text => text.toLowerCase().replace(/[^a-z0-9]/g,"");
    const time = name.match(/ (Day|Night)$/i);
    if (authorName && time && key(authorName) === key(name.slice(0,-time[0].length))) name = authorName + time[0];
    const shared=images.get(path)?.length>1;
    if(shared) name=(scene.name || name)+" · "+(i+1);
    const variant={path,shared,name:name || scene?.name || title,scene,exact:!!scene};
    if(!scene && bases.length) {
      // An extra file is a standalone background until the preview supplies dimensions.
      variant.bases=bases;
      variant.imageOnly=true;
      variant.scene={name:variant.name,grid:{type:0},tokenVision:false,environment:{globalLight:{enabled:true}}};
    }
    return variant;
  }));
}
// Keep structural tokens (roof, floor, B4, etc.) and the directory. A matching
// size alone is insufficient in packs containing several unrelated maps.
function family(path) {
  const name=stem(path).toLowerCase().split(/[_ -]+/)
    .filter(t=>t && !["gl","gridless","ungridded","original","day","night","rain","snow","4k","hd"].includes(t))
    .join("");
  return name && pathKey(path.slice(0,path.lastIndexOf("/")+1))+name;
}
export function baseChoices(variant,size) {
  const key=family(variant.path);
  const candidates=variant.bases.filter(s=>size.width>0 && size.height>0 && s.width===size.width && s.height===size.height);
  const related=candidates.filter(s=>key && family(bg(s))===key);
  const best=related.filter(s=>rank(bg(s))===0);
  const matches=best.length ? best : related;
  const sameFamily=new Set(related);
  return {candidates:[...related,...candidates.filter(s=>!sameFamily.has(s))],selected:matches.length===1 ? matches[0] : null};
}
export function withBase(variant,base) {
  return base ? {...variant,scene:base,imageOnly:false} : variant;
}

export function normalizeWalls(walls) {
  for (const wall of walls ?? []) {
    const inherited = wall.sense;
    for (const key of ["sight", "light", "sound"]) {
      const value = wall[key] ?? inherited;
      if (value == null) continue;
      if (value === 1 && key === "sound" && wall.sound === 1) {
        wall.sound = 20;
      } else {
        wall[key] = value === 1 ? 10 : value === 2 ? 20 : value;
      }
    }
    if (wall.move === 1) wall.move = 20;
    delete wall.sense;
  }
}

export function sceneData(variant, pack, size) {
  const s = structuredClone(variant.scene);
  if (variant.imageOnly) { s.width=size.width; s.height=size.height; }
  if (!variant.exact && (size.width !== s.width || size.height !== s.height))
    throw Error("Размер изображения отличается от базовой сцены. Автоматический перенос стен отменён.");
  for (const key of ["_id","_stats","folder","permission","ownership","sort"]) delete s[key];
  if (s.flags?.core) delete s.flags.core.sourceId;
  s.flags ??= {};
  s.flags[ID] = {path: variant.path, pack: pack.root};
  s.name = pack.title + " — " + variant.name;
  s.active = s.navigation = false;
  for (const k of ["playlist","journal","weather","navOrder"]) if (!s[k]) delete s[k];
  delete s.thumb; // The pack thumbnail may reference a missing file.
  if (typeof s.grid === "number") {
    s.grid = {size:s.grid, type:s.gridType, distance:s.gridDistance, units:s.gridUnits, color:s.gridColor, alpha:s.gridAlpha};
  }
  if (!s.levels?.length) {
    const id = foundry.utils.randomID();
    const level = {_id:id, name:"Основной", background:{src:variant.path}};
    if (s.backgroundColor) level.background.color = s.backgroundColor;
    if (s.foreground) level.foreground = {src:s.foreground};
    const old = s.background ?? {};
    level.textures = {
      anchorX:0.5, anchorY:0.5,
      offsetX:old.offsetX ?? s.shiftX ?? 0, offsetY:old.offsetY ?? s.shiftY ?? 0
    };
    for (const k of ["fit","scaleX","scaleY","rotation"]) if (old[k] != null) level.textures[k] = old[k];
    for (const k of ["tint","alphaThreshold"]) if (old[k] != null) level.background[k] = old[k];
    s.levels = [level];
    s.initialLevel = id;
    delete s.background;
    delete s.img;
  } else if(variant.path) {
    initial(s).background ??= {};
    initial(s).background.src=variant.path;
  }
  if (typeof s.globalLight === "boolean") {
    s.environment ??= {};
    s.environment.globalLight ??= {enabled:s.globalLight, darkness:{min:0,max:s.globalLightThreshold ?? 1}};
    s.environment.darknessLevel ??= s.darkness ?? 0;
  }
  if (s.fogExploration != null) {
    s.fog ??= {};
    s.fog.mode ??= s.fogExploration ? 1 : 0;
    delete s.fogExploration;
  }
  s.flags[ID].levelId=initial(s)._id;
  if(size.width && size.height) s.flags[ID].mediaSize={width:size.width,height:size.height};
  if(variant.exact && variant.scene._id) s.flags[ID].sourceId=variant.scene._id;
  normalizeWalls(s.walls);
  for (const l of s.lights ?? []) {
    if (!l.config && l.dim != null) {
      l.config = {dim:l.dim, bright:l.bright, angle:l.angle, color:l.tintColor || null, alpha:l.tintAlpha,
        animation:l.lightAnimation, darkness:{min:l.darknessThreshold ?? 0, max:1}};
    }
  }
  return s;
}

// A converted image can only replace a missing path when the stem is unique.
export function matchImport(scenes,variant,options,pack,originalRoot) {
  const path=pathKey(variant.path);
  const matches=[];
  for(const scene of scenes) {
    const flag=scene.flags?.[ID] ?? scene.flags?.["czepeku-atlas"];
    if(flag?.vista || !flag?.path || !flag.pack || (!samePack(flag.pack,pack.root) && flag.pack!==originalRoot)) continue;
    const old=flag.path.startsWith(flag.pack+"/") ? pack.root+flag.path.slice(flag.pack.length) : libraryPath(flag.path);
    if(flag.sourceId && (!variant.exact || flag.sourceId!==variant.scene._id)) continue;
    if(old!==variant.path && pathKey(old)!==path) {
      if(!converted(old,variant.path)) continue;
      if(options.some(v=>v.path && pathKey(v.path)===pathKey(old))) continue;
      if(options.some(v=>v.path && v!==variant && converted(old,v.path) && (!flag.sourceId || v.scene._id===flag.sourceId)))
        return {conflict:true};
    }
    if(!flag.sourceId && variant.shared) return {conflict:true};
    matches.push({scene,flag});
  }
  return matches.length>1 ? {conflict:true} : matches[0];
}

export function originalLevel(current,flag,path) {
  const allowed=[flag.path,libraryPath(flag.path),path].filter(Boolean).map(pathKey);
  const levels=current.levels??[];
  const matches=levels.filter(l=> (!flag.levelId || l._id===flag.levelId) &&
    l.background?.src && allowed.includes(pathKey(l.background.src)));
  if(matches.length!==1) throw Error("Фон изменён или уровень не определён. Пользовательские настройки сохранены.");
  return matches[0];
}

export async function repairImport(match,variant,thumb,size,pack,relocate) {
  const {scene,flag}=match;
  const current=scene.toObject();
  const level=originalLevel(current,flag,variant.path);
  const oldSize=flag.mediaSize ?? current;
  if(libraryPath(level.background.src)!==variant.path &&
     (oldSize.width!==size.width || oldSize.height!==size.height))
    throw Error("Размер нового фона отличается. Замена отменена.");
  // Only migrate assets owned by the legacy package after verifying the level.
  const moved=flag.pack===pack.root ? structuredClone(current) : relocate(current,flag.pack,pack.root);
  const target=moved.levels.find(l=>l._id===level._id);
  target.background.src=variant.path;
  if(!variant.bases && !variant.scene.levels?.length) {
    for(const key of ["anchorX","anchorY"]) {
      if(target.textures?.[key]===0 && (variant.scene.background?.[key]??0)===0) target.textures[key]=0.5;
    }
  }
  const next={...flag,levelId:level._id,path:variant.path,pack:pack.root,mediaSize:size};
  if(variant.exact && variant.scene._id) next.sourceId=variant.scene._id;
  moved.flags[ID]=next;
  moved.thumb=thumb;
  await scene.update(foundry.utils.diffObject(current,moved));
}
