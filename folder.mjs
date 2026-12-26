import {mapsRoot,libraryPath} from "./library-paths.mjs";
// Store pack data and media paths. Foundry serves the artwork.
import {mediaFile} from "./data.mjs";
let session;

export async function indexDirectory(files) {
  if (!files.length || files.some(f=>!f.webkitRelativePath.startsWith("Maps/"))) throw Error("Выбери папку Data/"+mapsRoot+".");
  files=files.filter(f=>/^Maps\/(?:Czepeku\/(?:Maps|Scenes|Vista)|Snowy\/[^/]+|FA\/(?:fa_battlemaps|fa-battlemaps))\//.test(f.webkitRelativePath));
  const manifests = new Map();
  for (const f of files) {
    const parts = f.webkitRelativePath.split("/");
    const root=parts.slice(0,-1).join("/");
    if (parts[1]==="FA" || parts.at(-1)!=="module.json") continue;
    try {
      const m = JSON.parse(await f.text());
      if (Array.isArray(m.packs)) manifests.set(root, m.packs.filter(p=>(p.type ?? p.entity)==="Scene")
        .map(p=>p.path.replace(/^\.?\//,"").replace(/\/$/,"")));
    } catch(e) { console.warn("Map Atlas", f.webkitRelativePath, e); }
  }

  const index = new Map();
  for (const f of files) {
    const key=f.webkitRelativePath;
    const target=mapsRoot+key.slice("Maps".length);
    if (mediaFile.test(key) || (key.startsWith("Maps/FA/") && /\.(?:ogg|mp3|wav|flac|m4a|opus|svg|gif)$/i.test(key))) {
      index.set(target,null);
      continue;
    }
    if(key.startsWith("Maps/FA/")) continue;
    let root=key.slice(0,key.lastIndexOf("/"));
    while (root.includes("/") && !manifests.has(root)) root=root.slice(0,root.lastIndexOf("/"));
    const packs=manifests.get(root);
    if (!packs) continue;
    const path=key.slice(root.length+1);
    if (path==="module.json" || packs.some(p=>path===p || path.startsWith(p+"/") || (/\.db$/i.test(p) && path.startsWith(p.slice(0,-3)+"/")))) index.set(target,f);
  }
  if (!index.size) throw Error("Добавь набор в папку автора внутри Data/"+mapsRoot+".");
  return index;
}

function openDatabase() {
  return new Promise((resolve,reject)=>{
    if (!globalThis.indexedDB) return reject(Error("Хранилище браузера недоступно"));
    const request = indexedDB.open("map-atlas-internal:"+foundry.utils.getRoute("modules/map-atlas"),1);
    request.onupgradeneeded = ()=>request.result.createObjectStore("files");
    request.onsuccess = ()=>resolve(request.result);
    request.onerror = ()=>reject(request.error);
  });
}
export async function rememberFolder(index) {
  session = index;
  const db = await openDatabase();
  try {
    await new Promise((resolve,reject)=>{
      const tx = db.transaction("files","readwrite");
      tx.oncomplete = resolve;
      tx.onabort = ()=>reject(tx.error ?? Error("Запись отменена"));
      const store = tx.objectStore("files");
      try {
        store.clear();
        for(const [path,file] of index) store.put(file,path);
      } catch(e) { tx.abort(); reject(e); }
    });
  } finally { db.close(); }
}
// With a saved catalog the header only needs to know whether a PC folder
// is attached. Defer loading the actual cached files until an asset is opened.
export async function hasRememberedFolder() {
  if(session) return true;
  let db;
  try {
    db=await openDatabase();
    return await new Promise((resolve,reject)=>{
      const request=db.transaction("files").objectStore("files").count();
      request.onsuccess=()=>resolve(request.result>0);
      request.onerror=()=>reject(request.error);
    });
  } catch { return false; }
  finally { db?.close(); }
}
export async function rememberedFolder() {
  if (session) return session;
  let db;
  try {
    db = await openDatabase();
    const index = await new Promise((resolve,reject)=>{
      const files = new Map(), tx = db.transaction("files");
      // Both requests share key order and transaction. A cursor would require
      // one browser callback per image, even though its value is only null.
      const store=tx.objectStore("files");
      const keys=store.getAllKeys(),values=store.getAll();
      tx.oncomplete=()=>{
        for(const [i,path] of keys.result.entries()) {
          const key=path.startsWith("map-atlas/") ? libraryPath("modules/"+path) : path;
          if(key.startsWith(mapsRoot+"/")) files.set(key,values.result[i]);
        }
        resolve(files);
      };
      tx.onabort = ()=>reject(tx.error);
    });
    if (index.size && !session) session=index;
  } catch(e) { console.debug("Map Atlas",e); }
  finally { db?.close(); }
  return session;
}

export async function forgetFolder() {
  session=undefined;
  const db=await openDatabase();
  try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction("files","readwrite");
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error);
      tx.objectStore("files").clear();
    });
  } finally {db.close();}
}
