import {mapsRoot} from "./library-paths.mjs";
import {videoFile} from "./data.mjs";
import {pathKey,decodeName} from "./media-paths.mjs";

const audio=/\.(?:ogg|mp3|wav|flac|m4a|opus)$/i;
const asset=/\.(?:jpe?g|png|bmp|avif|webp|svg|gif|webm|mp4|m4v|ogv|mov|mkv|ogg|mp3|wav|flac|m4a|opus)(?:[?#].*)?$/i;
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
function localPath(value,faDirectory) {
  const path=value.replace(/^\/(?!\/)/,"").split(/[?#]/)[0];
  const fa=faDirectory && (pathKey(path).startsWith(pathKey(faDirectory)+"/") || path.startsWith("fa_battlemaps/"));
  if(!fa && !path.startsWith(mapsRoot+"/") && !/^(?:modules|systems|icons|sounds|canvas|assets|worlds)\//.test(path)) return null;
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
      el.onerror=()=>reject(el.error ?? Error());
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

export function mediaProbe({deep,browse,route,signal,faDirectory}) {
  const dirs=new Map(),results=new Map();
  async function listing(dir) {
    if(!dirs.has(dir)) {
      try {
        const {files}=await bounded(()=>browse(dir),signal,12000);
        dirs.set(dir,new Map(files.map(file=>[pathKey(file),file])));
      } catch {signal.throwIfAborted(); dirs.set(dir,null);}
    }
    return dirs.get(dir);
  }
  async function head(url) {
    try {
      return await bounded(async s=>{
        const response=await fetch(url,{method:"HEAD",signal:s,cache:"no-store",redirect:"error"});
        const httpStatus=response.status;
        if([405,501].includes(httpStatus)) return {warning:"head_unsupported",httpStatus};
        if(!response.ok) return {error:"http_"+httpStatus,httpStatus};
        if(response.headers.get("content-type")?.includes("text/html")) return {error:"unexpected_html",httpStatus};
        if(response.headers.get("content-length")==="0") return {error:"empty_file",httpStatus};
        return {httpStatus};
      },signal,12000);
    } catch(e) {
      signal.throwIfAborted();
      return {warning:e.name==="TimeoutError" ? "media_timeout" : "media_unverified"};
    }
  }
  async function check(path) {
    const url=new URL(route(path),location.href);
    if(url.origin!==location.origin) return {warning:"external_media"};
    if(!deep) {
      const files=await listing(path.slice(0,path.lastIndexOf("/")));
      return files?.has(pathKey(path)) ? {} : head(url);
    }
    try {return await bounded(s=>decode(url.href,path,s),signal,45000);}
    catch(e) {
      signal.throwIfAborted();
      if(e.name==="TimeoutError") return {warning:"media_timeout"};
      const status=await head(url);
      if(status.error) return status;
      const mediaCode=Number.isInteger(e.code) ? e.code : undefined;
      return {error:status.warning ? "decode_unverified" : "decode_failed",
        httpStatus:status.httpStatus,headWarning:status.warning,mediaCode};
    }
  }
  // MATT audio masks refer to files in a single directory. Never request the
  // literal mask, recurse through directories or change the authored action.
  async function checkMask(path) {
    const dir=path.slice(0,path.lastIndexOf("/"));
    const parts=pathKey(path).split("*");
    if(dir.includes("*") || parts.length!==2) return {warning:"mask_unverified"};
    const files=await listing(dir);
    if(!files) return {warning:"mask_unverified"};
    const matches=[];
    for(const [key,file] of files) {
      if(localPath(file,faDirectory) && !file.includes("*") && key.startsWith(parts[0]) && key.endsWith(parts[1])
          && key.slice(parts[0].length).indexOf("/")<0) matches.push(file);
    }
    if(!matches.length) return {warning:"mask_no_matches"};
    if(matches.length>100) return {warning:"mask_unverified",matches:matches.length};
    for(const file of matches) {
      const result=await probe(file);
      if(result.error || result.warning) return {...result,matchedFile:label(file),matches:matches.length};
    }
    return {matches:matches.length};
  }
  function probe(value) {
    signal.throwIfAborted();
    const path=localPath(value,faDirectory);
    if(!path) return {warning:"external_media"};
    if(!results.has(path)) results.set(path,audio.test(path) && path.includes("*") ? checkMask(path) : check(path));
    return results.get(path);
  }
  return probe;
}
