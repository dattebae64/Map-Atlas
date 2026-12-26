// Foundry paths are relative to the User Data source. Only bundled catalogs
// and executable module files belong below modules/map-atlas.
export const mapsRoot="Atlas/Maps";
export const oldRoot="modules/map-atlas";
export const snowyYears=new Map([
  ["snowystar-year-1-content","Год 1"],
  ["snowystar-2-years","Год 2"],
  ["snowysmaps-year-3","Год 3"]
]);

const locations=["Czepeku/Maps","Czepeku/Scenes","Czepeku/Vista","FA/fa_battlemaps/Maps","FA/fa-battlemaps/images",
  ...Array.from(snowyYears.keys(),year=>"Snowy/"+year+"/maps")];

// Only user collections move. In particular FA/index.json, FA/catalog/ and
// scene-data/ are still release assets. Keep the rest of the path byte-for-byte.
const collection=/^\/?modules\/map-atlas\/(?=Czepeku(?:\/|$)|Snowy(?:\/|$)|FA\/(?:fa_battlemaps|fa-battlemaps)(?:\/|$))/;
export function libraryPath(value) {
  return typeof value==="string" ? value.replace(collection,mapsRoot+"/") : value;
}

export function samePack(saved,root) {
  return saved===root || libraryPath(saved)===root;
}

// Only create missing directories. A concurrent GM may have just created one.
export async function ensureMapFolders(picker) {
  if(typeof picker.createDirectory!=="function") return;
  const known=new Map();
  async function children(parent) {
    const {dirs}=await picker.browse("data",parent);
    return new Set(dirs.map(dir=>dir.replace(/\/$/,"")));
  }
  for(const leaf of locations) {
    let parent="";
    for(const part of (mapsRoot+"/"+leaf).split("/")) {
      const path=parent ? parent+"/"+part : part;
      if(!known.has(parent)) known.set(parent,await children(parent));
      if(!known.get(parent).has(path)) {
        try { await picker.createDirectory("data",path,{notify:false}); }
        catch(e) { if(!(await children(parent)).has(path)) throw e; }
        known.get(parent).add(path);
        known.set(path,new Set());
      }
      parent=path;
    }
  }
}
