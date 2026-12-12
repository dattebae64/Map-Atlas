export const ID = "map-atlas";
export const videoFile = /\.(?:webm|mp4|m4v|ogv)(?:[?#].*)?$/i;
export const mediaFile = /\.(?:webp|png|jpe?g|avif|webm|mp4|m4v|ogv)(?:[?#].*)?$/i;
const brand = /cze[\s_-]*(?:(?:and|&|n)[\s_-]*)?peku/i;
export function isPack(manifest) {
  return brand.test([manifest.id, manifest.name, manifest.title, ...(manifest.authors ?? []).map(a => a.name ?? a)].join(" ")) &&
    manifest.packs?.some(p => (p.type ?? p.entity) === "Scene");
}
export function titleOf(manifest) {
  return manifest.title.replace(/^cze[\s_-]*(?:(?:and|&|n)[\s_-]*)?peku\s*[-–—:|]?\s*/i, "") || manifest.title;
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
const bg = s => s.levels?.[0]?.background?.src || s.background?.src || s.img;
const rank = p => /original[_ -]day/i.test(p) ? 0 : /original[_ -]night/i.test(p) ? 1 : 2;
const stem = p => decodeURIComponent(p.split("/").pop()).replace(/\.[^.]+$/, "");
export function variants(scenes, files, title) {
  const images = new Map();
  for (const scene of scenes) {
    const path = bg(scene);
    if (!path) continue;
    const old = images.get(path);
    if (!old || /\(copy\)$/i.test(old.name)) images.set(path, scene);
  }
  const paths = [...new Set([...images.keys(), ...files])].sort((a,b) => rank(a)-rank(b) || a.localeCompare(b));
  const names = paths.map(stem);
  // Strip only shared filename tokens, retaining at least one token for the label.
  const prefix = (names[0] ?? "").split("_");
  prefix.pop();
  while (prefix.length && !names.every(n => n.startsWith(prefix.join("_") + "_"))) prefix.pop();
  const base = images.get(paths.find(p => rank(p) === 0)) ?? scenes.find(s => s.name === title) ?? images.values().next().value;
  return paths.map(path => {
    const scene = images.get(path);
    let name = stem(path).slice(prefix.length ? prefix.join("_").length+1 : 0)
      .replace(/[_ -]Ungridded$/i,"").replaceAll("_"," ").replace(/([a-z])([A-Z])/g,"$1 $2");
    const authorName = scene?.name.match(/\(([^()]+)\)$/)?.[1];
    const key = text => text.toLowerCase().replace(/[^a-z0-9]/g,"");
    const time = name.match(/ (Day|Night)$/i);
    if (authorName && time && key(authorName) === key(name.slice(0,-time[0].length))) name = authorName + time[0];
    return {path, name: name || scene?.name || title, scene: scene ?? base, exact: !!scene};
  });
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
    s.levels[0].background ??= {};
    s.levels[0].background.src=variant.path;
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
  normalizeWalls(s.walls);
  for (const l of s.lights ?? []) {
    if (!l.config && l.dim != null) {
      l.config = {dim:l.dim, bright:l.bright, angle:l.angle, color:l.tintColor || null, alpha:l.tintAlpha,
        animation:l.lightAnimation, darkness:{min:l.darknessThreshold ?? 0, max:1}};
    }
  }
  return s;
}

export async function repairImport(scene, variant, thumb) {
  const level = scene.levels.find(l=>l.background.src===variant.path);
  if (!level) throw Error("Фон этой сцены изменён после импорта. Выбери сцену с исходным фоном.");
  if (!variant.scene.levels?.length) {
    const changes = {};
    for (const key of ["anchorX","anchorY"]) {
      if (level.textures[key] === 0 && (variant.scene.background?.[key] ?? 0) === 0) {
        changes["textures."+key] = 0.5;
      }
    }
    if (Object.keys(changes).length) await level.update(changes);
  }
  await scene.update({thumb});
}
