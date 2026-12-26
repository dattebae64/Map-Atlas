const image=/\.(?:jpe?g|png|bmp|avif|webp)$/i;

const video=/\.(?:mp4|m4v|mov|ogv|mkv|webm)$/i;
export const mediaKind=value=>image.test(value) ? "image" : video.test(value) ? "video" : null;

export function decodeName(value) {
  try {return decodeURIComponent(value);} catch {return value;}
}
export function pathKey(value) {
  // Decode each component independently. Encoded separators stay inside it.
  return value.split("/").map(part=>decodeName(part).normalize("NFC").replaceAll("%","%25").replaceAll("/","%2F")).join("/");
}
export function mediaStem(value) {
  return pathKey(value).replace(video.test(value)?video:image,"");
}
export function converted(from,to) {
  return !!mediaKind(from) && mediaKind(from)===mediaKind(to) && mediaStem(from)===mediaStem(to);
}

export async function reconcileMedia(scenes,files,root,list) {
  const refs=new Set(files);
  function collect(value) {
    if(typeof value==="string") {
      if(value.startsWith(root+"/") && mediaKind(value)) refs.add(value);
    } else if(value && typeof value==="object") Object.values(value).forEach(collect);
  }
  collect(scenes);
  const directories=new Map(), replacements=new Map(), warnings=[];
  for(const path of refs) {
    if(!mediaKind(path)) continue;
    const dir=path.slice(0,path.lastIndexOf("/"));
    if(!directories.has(dir)) {
      let entries=[];
      try { entries=(await list(dir)).files; }
      catch(e) { warnings.push(dir+" — "+e.message); }
      const exact=new Map(), stems=new Map();
      for(const file of entries) {
        exact.set(pathKey(file),file);
        if(!mediaKind(file)) continue;
        const key=mediaKind(file)+":"+mediaStem(file);
        stems.set(key,stems.has(key) ? null : file);
      }
      directories.set(dir,{exact,stems});
    }
    const {exact,stems}=directories.get(dir);
    const next=exact.get(pathKey(path)) ?? stems.get(mediaKind(path)+":"+mediaStem(path));
    if(next && next!==path) replacements.set(path,next);
  }
  function update(value) {
    if(typeof value==="string") return replacements.get(value)??value;
    if(Array.isArray(value)) return value.map(update);
    if(value && typeof value==="object") return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,update(v)]));
    return value;
  }
  return {scenes:replacements.size?update(scenes):scenes,files:files.map(update),warnings};
}
