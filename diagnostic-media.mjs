import {videoFile} from "./data.mjs";
import {pathKey,decodeName} from "./media-paths.mjs";

const audio=/\.(?:ogg|mp3|wav|flac|m4a|opus)$/i;
const asset=/\.(?:jpe?g|png|avif|webp|svg|gif|webm|mp4|m4v|ogv|ogg|mp3|wav|flac|m4a|opus)(?:[?#].*)?$/i;
const fields=new Set(["src","path","audiofile","texture","img","foreground","file","sound"]);

export function mediaReferences(data) {
  const paths=new Map();
  function visit(value,field,at) {
    if(typeof value==="string") {
      if(fields.has(field) && asset.test(value) && !paths.has(value)) paths.set(value,at);
    } else if(value && typeof value==="object") {
      for(const [key,item] of Object.entries(value)) {
        if(key==="code" || key==="source" || key==="thumb" || key==="map-atlas") continue;
        visit(item,key,at ? at+"."+key : key);
      }
    }
  }
  visit(data,"","");
  return paths;
}

// Do not export URLs, query strings, host directories or arbitrary error messages.
export function label(value) {
  if(/^(?:blob:|data:|https?:|file:)/i.test(value)) return "[external]";
  return String(value??"").split(/[?#]/)[0].split(/[\\/]/).at(-1).replace(/[\x00-\x1f]/g," ").slice(0,160);
}
function localPath(value) {
  const path=value.replace(/^\/(?!\/)/,"").split(/[?#]/)[0];
  if(!/^(?:modules|systems|icons|sounds|canvas|assets|worlds)\//.test(path)) return null;
  if(path.split("/").some(part=>/^(\.{1,2})$|[\\/:\x00-\x1f]/.test(decodeName(part)))) return null;
  return path;
}

export async function bounded(operation,signal,ms=30000) {
  signal.throwIfAborted();
  const controller=new AbortController();
  const abort=()=>controller.abort(signal.reason);
  const timeout=setTimeout(()=>controller.abort(new DOMException("Timeout","TimeoutError")),ms);
  signal.addEventListener("abort",abort,{once:true});
  try {
    const stopped=new Promise((_,reject)=>controller.signal.addEventListener("abort",()=>reject(controller.signal.reason),{once:true}));
    return await Promise.race([operation(controller.signal),stopped]);
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort",abort);
  }
}

async function decode(url,path,signal) {
  const image=!videoFile.test(path) && !audio.test(path);
  const el=document.createElement(image ? "img" : audio.test(path) ? "audio" : "video");
  try {
    if(image) {
      signal.addEventListener("abort",()=>el.removeAttribute("src"),{once:true});
      el.src=url;
      await el.decode();
      return {width:el.naturalWidth,height:el.naturalHeight};
    }
    el.muted=true;
    el.preload="auto";
    await new Promise((resolve,reject)=>{
      el.onloadeddata=resolve;
      el.onerror=reject;
      signal.addEventListener("abort",reject,{once:true});
      el.src=url;
    });
    return el.videoWidth ? {width:el.videoWidth,height:el.videoHeight} : {};
  } finally {
    el.onloadeddata=el.onerror=null;
    el.removeAttribute("src");
    if(!image) el.load();
  }
}

export function mediaProbe({deep,browse,route,signal}) {
  const dirs=new Map(),results=new Map();
  async function check(path) {
    const url=new URL(route(path),location.href);
    if(url.origin!==location.origin) return {warning:"external_media"};
    if(!deep) {
      const dir=path.slice(0,path.lastIndexOf("/"));
      if(!dirs.has(dir)) {
        try {
          const listing=await bounded(()=>browse(dir),signal,12000);
          dirs.set(dir,new Set(listing.files.map(pathKey)));
        } catch {signal.throwIfAborted(); dirs.set(dir,null);}
      }
      const files=dirs.get(dir);
      if(files?.has(pathKey(path))) return {};
      // FilePicker can hide some extensions. Confirm misses with a read-only request.
      try {
        return await bounded(async s=>{
          const response=await fetch(url,{method:"HEAD",signal:s,cache:"no-store",redirect:"error"});
          if(response.status===405 || response.status===501) return {warning:"head_unsupported"};
          if(!response.ok) return {error:"http_"+response.status};
          if(response.headers.get("content-type")?.includes("text/html")) return {error:"unexpected_html"};
          if(response.headers.get("content-length")==="0") return {error:"empty_file"};
          return {};
        },signal,12000);
      } catch(e) {
        signal.throwIfAborted();
        return {warning:e.name==="TimeoutError" ? "media_timeout" : "media_unverified"};
      }
    }
    try {return await bounded(s=>decode(url.href,path,s),signal,45000);}
    catch(e) {
      signal.throwIfAborted();
      return e.name==="TimeoutError" ? {warning:"media_timeout"} : {error:"decode_failed"};
    }
  }
  return value=>{
    signal.throwIfAborted();
    const path=localPath(value);
    if(!path) return {warning:"external_media"};
    if(!results.has(path)) results.set(path,check(path));
    return results.get(path);
  };
}
