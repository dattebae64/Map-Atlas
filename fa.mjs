import {mapsRoot} from "./library-paths.mjs";
import {ID,normalizeWalls} from "./data.mjs";

export const faRoot = "modules/"+ID+"/FA";
export function faAsset(value) {
  if(typeof value!=="string") return value;
  return value.replace(/(^|[\s"'(=])(?:modules\/fa-battlemaps\/|fa_battlemaps\/)/g, (match,leader)=>{
    const prefix=match.slice(leader.length);
    return leader+mapsRoot+"/FA/"+(prefix==="fa_battlemaps/" ? "fa_battlemaps/" : "fa-battlemaps/");
  });
}
function moveAssets(value,resolve) {
  if (Array.isArray(value)) return value.map(item=>moveAssets(item,resolve));
  if (value && typeof value==="object") {
    for (const key of Object.keys(value)) value[key]=moveAssets(value[key],resolve);
    return value;
  }
  return typeof value==="string" ? resolve(value) : value;
}
export function prepareFaScene(raw,sourceId,resolve=faAsset) {
  if(raw._id!==sourceId) throw Error("ID сцены FA отличается от записи каталога.");
  const data=moveAssets(structuredClone(raw),resolve);
  for (const key of ["_id","_stats","folder","ownership","permission","sort","thumb"]) delete data[key];
  normalizeWalls(data.walls);
  data.navigation=false;
  data.active=false;
  data.flags ??= {};
  data.flags[ID]={author:"FA",sourceId};
  return data;
}
