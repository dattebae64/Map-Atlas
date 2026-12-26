import {decodeName} from "./media-paths.mjs";
import {mediaFile} from "./data.mjs";

import {mapsRoot,snowyYears} from "./library-paths.mjs";
export {snowyYears};

export const authors = ["Czepeku","FA","Snowy"].map(name=>({name,root:mapsRoot+"/"+name}));

export async function snowySections(author,list,readText,errors=[]) {
  const groups=new Map([...snowyYears].map(([id,year])=>[year,author.root+"/"+id]));
  let dirs;
  try { ({dirs}=await list(author.root)); } catch { return groups; }
  for(const root of dirs) {
    const folder=root.split("/").pop();
    let name=snowyYears.get(folder);
    if(!name && /^\d{4}$/.test(folder)) name=folder;
    if(!name) try {
      const {files}=await list(root);
      if(files.includes(root+"/module.json")) {
        const manifest=JSON.parse(await readText(root+"/module.json"));
        name=snowyYears.get(manifest.id);
      }
    }
    catch(e) { errors.push(root+" — "+e.message); }
    if(name) groups.set(name,root);
  }
  return groups;
}

export async function discoverLibrary(author, category, list, readText, sectionRoot=author.root+"/"+category) {
  const packs=[];
  const pending=[sectionRoot];
  async function readDirectory(dir) {
    const {files,dirs}=await list(dir);
    if (files.some(p=>p.endsWith("/module.json")) || dirs.some(p=>p.endsWith("/packs"))) {
      const manifest=JSON.parse(await readText(dir+"/module.json"));
      if (manifest.packs?.some(p=>(p.type ?? p.entity)==="Scene")) {
        packs.push({root:dir,manifest,category,indexed:files.includes(dir+"/map-atlas-scene-index.json")});
        return;
      }
    }
    const images=files.filter(f=>mediaFile.test(f));
    if (author.name==="Snowy" && dir===sectionRoot) {
      for(const image of images) {
        const title=decodeName(image.split("/").pop()).replace(/\.[^.]+$/,"");
        packs.push({root:image,title,images:[image],category});
      }
    } else if (images.length) {
      const title=decodeName(dir.split("/").pop());
      packs.push({root:dir,title,images,category});
    }
    pending.push(...dirs.filter(path=>!path.endsWith("/_vtt-converter-backup")));
  }
  const errors=[];
  for(let i=0;i<pending.length;) {
    const batch=pending.slice(i,i+6);
    i+=batch.length;
    await Promise.all(batch.map(async dir=>{
      try { await readDirectory(dir); } catch(e) { errors.push(dir+" — "+e.message); }
    }));
  }
  return {packs,errors};
}

// Rewrite only asset paths belonging to this package, including embedded documents.
export function relocate(value,from,to) {
  if(typeof value==="string") {
    const path=value.startsWith("/modules/") ? value.slice(1) : value;
    return path.startsWith(from+"/") ? to+path.slice(from.length) : value;
  }
  if(Array.isArray(value)) return value.map(v=>relocate(v,from,to));
  if(value && typeof value==="object") return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,relocate(v,from,to)]));
  return value;
}
