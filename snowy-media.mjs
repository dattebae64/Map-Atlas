import {mediaFile,videoFile} from "./data.mjs";

function normalized(path) {
  try { path=decodeURIComponent(path); } catch { /* A literal percent is valid. */ }
  return path.normalize("NFC").toLowerCase();
}

export function snowyMedia(list) {
  const listings=new Map(), trees=new Map();
  function entries(dir) {
    if(!listings.has(dir)) listings.set(dir,list(dir).catch(()=>({dirs:[],files:[]})));
    return listings.get(dir);
  }
  async function index(root) {
    const files=new Map(), pending=[root], seen=new Set();
    while(pending.length) {
      const dir=pending.pop();
      if(seen.has(dir)) continue;
      seen.add(dir);
      const listing=await entries(dir);
      for(const child of listing.dirs) {
        if(child.startsWith(dir+"/") && !/\/packs$/i.test(child)) pending.push(child);
      }
      for(const file of listing.files.filter(f=>mediaFile.test(f))) {
        const stem=normalized(file.split("/").pop()).replace(/\.[^.]+$/,"");
        if(!files.has(stem)) files.set(stem,[]);
        files.get(stem).push(file);
      }
    }
    return files;
  }
  function choose(files,name) {
    const stem=name.replace(/\.[^.]+$/,"");
    const candidates=files.filter(file=>{
      const base=normalized(file.split("/").pop());
      return base.replace(/\.[^.]+$/,"")===stem && videoFile.test(base)===videoFile.test(name);
    });
    const exact=candidates.filter(file=>normalized(file.split("/").pop())===name);
    const matches=exact.length ? exact : candidates;
    if(matches.length>1) throw Error("Несколько файлов Snowy с именем «"+name+"». Проверь папку года.");
    return matches[0];
  }
  return async function resolve(scene,row) {
    const atlas="modules/map-atlas/Snowy", original="modules/"+row.snowyModule;
    const roots=[row.root,original];
    async function lookup(path) {
      path=path.replace(/^\/(?=modules\/)/,"");
      const from=roots.find(root=>path.startsWith(root+"/"));
      if(!from || !mediaFile.test(path)) return path;
      const relative=path.slice(from.length+1);
      const name=normalized(relative.split("/").pop());
      for(const root of roots) {
        const dir=(root+"/"+relative).split("/").slice(0,-1).join("/");
        const hit=choose((await entries(dir)).files,name);
        if(hit) return hit;
      }
      for(const root of [...roots,atlas]) {
        if(!trees.has(root)) trees.set(root,index(root));
        const files=await trees.get(root);
        const hit=choose(files.get(name.replace(/\.[^.]+$/,""))??[],name);
        if(hit) return hit;
      }
      return null;
    }
    const copy=structuredClone(scene);
    async function visit(obj) {
      for(const [k,v] of Object.entries(obj)) {
        if(typeof v==="string") {
          const path=await lookup(v);
          if(path!==null) obj[k]=path;
          else if(k==="thumb") delete obj[k];
          else throw Error("Не найден файл Snowy «"+v.split("/").pop()+"». Проверь ресурсы в "+row.root+".");
        } else if(v && typeof v==="object") await visit(v);
      }
    }
    await visit(copy);
    return copy;
  };
}
