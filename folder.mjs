import {mapsRoot,libraryPath} from "./library-paths.mjs";
// Store pack data and media paths. Foundry serves the artwork.
import {mediaFile} from "./data.mjs";
let session;

export async function indexDirectory(files) {
  if (!files.length || files.some(f=>!f.webkitRelativePath.startsWith("Maps/"))) throw Error("Выбери папку Data/"+mapsRoot+".");
  files=files.filter(f=>/^Maps\/(?:Czepeku\/(?:Maps|Scenes|Vista)|Snowy\/[^/]+)\//.test(f.webkitRelativePath));
  const manifests = new Map();
  for (const f of files) {
    const parts = f.webkitRelativePath.split("/");
    const root=parts.slice(0,-1).join("/");
    if (parts.at(-1)!=="module.json") continue;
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
    if (mediaFile.test(key)) {index.set(target,null); continue;}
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
export async function rememberedFolder() {
  if (session) return session;
  let db;
  try {
    db = await openDatabase();
    const index = await new Promise((resolve,reject)=>{
      const files = new Map(), tx = db.transaction("files");
      const cursor = tx.objectStore("files").openCursor();
      cursor.onsuccess = ()=>{
        const row = cursor.result;
        if (row) {
          // Reuse cached compendiums from 1.15.1 without overwriting the old cache.
          const key=row.key.startsWith("map-atlas/") ? libraryPath("modules/"+row.key) : row.key;
          if(key.startsWith(mapsRoot+"/")) files.set(key,row.value);
          row.continue();
        }
      };
      tx.oncomplete = ()=>resolve(files);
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
