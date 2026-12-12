// Reconcile embedded media references with a current FilePicker listing before
// variants are grouped. This keeps the authored scene attached to its image.
const oldImage=/\.(?:jpe?g|png|avif|webp)$/i;
function key(path) {
  try {return decodeURI(path).normalize("NFC");} catch {return path;}
}
export async function reconcileMedia(scenes,files,root,list) {
  const refs=new Set(files);
  function collect(value) {
    if(typeof value==="string") {if(value.startsWith(root+"/") && oldImage.test(value)) refs.add(value);}
    else if(value && typeof value==="object") Object.values(value).forEach(collect);
  }
  collect(scenes);
  const directories=new Map(), replacements=new Map();
  for(const path of refs) {
    if(!oldImage.test(path)) continue;
    const dir=path.slice(0,path.lastIndexOf("/"));
    if(!directories.has(dir)) {
      const listing=await list(dir);
      directories.set(dir,new Map(listing.files.map(p=>[key(p),p])));
    }
    const entries=directories.get(dir);
    if(entries.has(key(path))) continue;
    const next=entries.get(key(path.replace(oldImage,".webp")));
    if(next) replacements.set(path,next);
  }
  function update(value) {
    if(typeof value==="string") return replacements.get(value)??value;
    if(Array.isArray(value)) return value.map(update);
    if(value && typeof value==="object") return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,update(v)]));
    return value;
  }
  return {scenes:replacements.size?update(scenes):scenes,files:files.map(p=>replacements.get(p)??p)};
}
