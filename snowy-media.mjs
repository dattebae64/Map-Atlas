import {mediaFile,videoFile} from "./data.mjs";

function normalized(path) {
  try { path=decodeURIComponent(path); } catch { /* A literal percent is valid. */ }
  return path.normalize("NFC").toLowerCase();
}

export function snowyMedia(list) {
  const listings=new Map(), trees=new Map();
  function group(files) {
    const groups=new Map();
    for(const file of new Set(files)) {
      if(!mediaFile.test(file)) continue;
      const stem=normalized(file.split("/").pop()).replace(/\.[^.]+$/,"");
      if(!groups.has(stem)) groups.set(stem,[]);
      groups.get(stem).push(file);
    }
    return groups;
  }
  function entries(dir) {
    if(!listings.has(dir)) listings.set(dir,list(dir)
      .then(({dirs,files})=>({dirs,groups:group(files)}))
      .catch(error=>{
        listings.delete(dir);
        return {dirs:[],groups:new Map(),error};
      }));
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
        if(child.startsWith(dir+"/") && !/\/(?:packs|_vtt-converter-backup)$/i.test(child)) pending.push(child);
      }
      for(const [stem,paths] of listing.groups) {
        if(!files.has(stem)) files.set(stem,[]);
        files.get(stem).push(...paths);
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
    const original="modules/"+row.snowyModule;
    const roots=[row.root,original];
    async function lookup(path) {
      const input=path;
      path=path.replace(/^\/(?=modules\/)/,"");
      const from=roots.find(root=>path.startsWith(root+"/"));
      if(!from || !mediaFile.test(path)) return input;
      const relative=path.slice(from.length+1);
      const name=normalized(relative.split("/").pop());
      const stem=name.replace(/\.[^.]+$/,"");
      let failure;
      for(const root of roots) {
        const dir=(root+"/"+relative).split("/").slice(0,-1).join("/");
        const listing=await entries(dir);
        if(root===row.root) failure=listing.error;
        const hit=choose(listing.groups.get(stem)??[],name);
        if(hit) return hit;
      }
      for(const root of roots) {
        if(!trees.has(root)) trees.set(root,index(root));
        const files=await trees.get(root);
        const hit=choose(files.get(stem)??[],name);
        if(hit) return hit;
      }
      if(failure) throw Error("Не удалось прочитать папку Snowy "+row.root+": "+failure.message);
      return null;
    }
    const copy=structuredClone(scene);
    async function visit(obj) {
      for(const [k,v] of Object.entries(obj)) {
        if(typeof v==="string" && mediaFile.test(v)) {
          if(k==="thumb") {
            try {obj[k]=await lookup(v);} catch {delete obj[k];}
            if(!obj[k]) delete obj[k];
            continue;
          }
          const path=await lookup(v);
          if(path!==null) obj[k]=path;
          else throw Error("Не найден файл Snowy «"+v.split("/").pop()+"». Проверь ресурсы в "+row.root+".");
        } else if(v && typeof v==="object") await visit(v);
      }
    }
    await visit(copy);
    return copy;
  };
}
