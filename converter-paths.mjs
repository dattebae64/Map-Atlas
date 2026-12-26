const pictures=/\.(?:png|jpe?g|bmp|avif)$/i;
const movies=/\.(?:mp4|m4v|mov|ogv|mkv)$/i;
const hasMedia=/\.(?:png|jpe?g|bmp|avif|mp4|m4v|mov|ogv|mkv)\b/i;
export const outputName=path=>pictures.test(path) ? path.replace(pictures,".webp")
  : movies.test(path) ? path.replace(movies,".webm") : null;

export function dataPath(value) {
  const clean=value.trim().replaceAll("\\","/").replace(/^\/+|\/+$/g,"").replace(/^Data\//i,"");
  if(!clean || clean.split("/").some(part=>!part || /^\.{1,2}$|[:?#%\x00-\x1f]/.test(part)))
    throw Error("Укажи путь от Data, например Atlas/Maps.");
  return clean;
}

function localParts(path) {
  const parts=[];
  for(const name of path.split("/")) {
    if(name==="." || !name) continue;
    if(name==="..") {
      if(!parts.length) return;
      parts.pop();
    } else {
      let decoded;
      try {decoded=decodeURIComponent(name);} catch {decoded=name;}
      if(/^\.{1,2}$|[\\/\x00-\x1f]/.test(decoded)) return;
      parts.push(decoded.normalize("NFC"));
    }
  }
  return parts.join("/");
}

// The keys are physical paths relative to Data. Never infer a conversion from a
// basename alone. Only local metadata can refer to an extracted package by ID.
export function mediaLinks(base,paths,{route="",packages=new Map()}={}) {
  base=dataPath(base);
  const known=new Map();
  for(const path of paths) {
    const target=outputName(path);
    if(!target || /[\\:?#\x00-\x1f]/.test(path) || path.split("/").some(v=>!v || v==="." || v===".."))
      throw Error("Некорректный файл в списке замен.");
    const key=(base+"/"+path).normalize("NFC");
    if(known.has(key)) throw Error("Повторяющийся путь в списке замен.");
    known.set(key,target.slice(target.lastIndexOf(".")));
  }
  const prefix=route.replace(/^\/+|\/+$/g,"");
  const origin=globalThis.location?.origin;
  function link(value,dir) {
    const cut=value.search(/[?#]/);
    let path=(cut<0 ? value : value.slice(0,cut)).replaceAll("\\","/");
    if(!outputName(path)) return value;
    if(origin && origin!=="null" && path.startsWith(origin+"/")) path=path.slice(origin.length);
    if(/^(?:[a-z][\w+.-]*:|\/\/)/i.test(path)) return value;
    if(prefix && path.startsWith("/"+prefix+"/")) path=path.slice(prefix.length+1);
    const key=localParts(path);
    let ext=known.get(key);
    if(dir!==undefined && !ext) {
      // Paths in packages may use modules/<id> even when the files have
      // been moved out of modules/. Resolve only the enclosing package.
      let pack=dir;
      while(pack && !packages.has(pack)) pack=pack.slice(0,Math.max(0,pack.lastIndexOf("/")));
      const id=packages.get(pack);
      if(id && key?.startsWith("modules/"+id+"/")) ext=known.get(pack+key.slice(("modules/"+id).length));
      if(key?.startsWith("fa_battlemaps/")) ext??=known.get("Atlas/Maps/FA/"+key);
      if(key?.startsWith("modules/fa-battlemaps/")) ext??=known.get("Atlas/Maps/FA/"+key.slice(8));
      if(!path.startsWith("/")) {
        ext??=known.get(localParts(dir+"/"+path));
        if(pack) ext??=known.get(localParts(pack+"/"+path));
      }
    }
    if(!ext) return value;
    const end=cut<0 ? value.length : cut;
    return value.slice(0,value.lastIndexOf(".",end-1))+ext+value.slice(end);
  }
  function replace(value,dir) {
    if(!hasMedia.test(value)) return value;
    const direct=link(value,dir);
    if(direct!==value) return direct;
    // Quoted HTML/CSS and macro arguments can contain unescaped spaces.
    return value.replace(/(["'\x60])([^\r\n]*?)\1|\burl\(([^)"'\r\n]+)\)|(\bsrc=)([^\s"'<>]+)/gi,
      (match,q,quoted,url,attr,src)=>{
        const token=quoted??url??src;
        return match.replace(token,()=>link(token,dir));
      });
  }
  return replace;
}

// Edit string tokens in-place. Preserve CRLF, indentation, a UTF-8 BOM,
// integer precision, keys and labels. Validate each record before writing.
function record(text,replace) {
  JSON.parse(text);
  // Scene indexes can contain a multi-megabyte JSONL string. Scan quotes
  // without a backtracking expression or serializing the entire document.
  const chunks=[];
  let key="",cursor=0,offset=0;
  while(cursor<text.length) {
    const start=text.indexOf('"',cursor);
    if(start===-1) break;
    cursor=start+1;
    while(text[cursor]!=='"') cursor+=text[cursor]==="\\" ? 2 : 1;
    const token=text.slice(start,++cursor);
    while(/\s/.test(text[cursor])) cursor++;
    if(text[cursor]===":") {key=JSON.parse(token);continue;}
    if(/^(?:_id|id|name|title|label|slug|uuid)$/.test(key) || (!hasMedia.test(token) && !token.includes("\\u"))) continue;
    const original=JSON.parse(token);
    const value=replace(original);
    if(original!==value) {
      chunks.push(text.slice(offset,start),JSON.stringify(value));
      offset=start+token.length;
    }
  }
  if(!chunks.length) return text;
  chunks.push(text.slice(offset));
  return chunks.join("");
}

function records(text,replace) {
  return text.replace(/[^\r\n]+/g,line=>line.trim() ? record(line,replace) : line);
}

export function rewriteFile(path,source,base,replace) {
  const dir=base+(path.includes("/") ? "/"+path.slice(0,path.lastIndexOf("/")) : "");
  const change=value=>replace(value,dir);
  const bom=source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const text=source.slice(bom.length);
  if(!hasMedia.test(text) && !text.includes("\\u")) return source;
  if(/(?:^|\/)map-atlas-catalog\.json$/i.test(path)) {
    const catalog=JSON.parse(text);
    if(catalog.format!=="map-atlas-catalog/1") throw Error("Неизвестный формат каталога.");
    let changed=false;
    const update=(obj,k,root)=>{
      const next=replace(obj[k],root);
      if(obj[k]!==next) {obj[k]=next;changed=true;}
    };
    for(const group of [...Object.values(catalog.sections),...catalog.snowy.map(y=>y.packs)]) {
      for(const row of group) {
        const root=outputName(row.root) ? row.root.slice(0,row.root.lastIndexOf("/")) : row.root;
        update(row,"root",dir);
        for(const i of row.images?.keys()??[]) update(row.images,i,root);
        for(const variant of row.variants??[]) update(variant,1,root+"/maps");
      }
    }
    return changed ? bom+JSON.stringify(catalog) : source;
  }
  if(/(?:^|\/)map-atlas-scene-index\.json$/i.test(path)) {
    return bom+record(text,value=>value.trimStart().startsWith("{") ? records(value,change) : change(value));
  }
  if(/\.json$/i.test(path)) return bom+record(text,change);
  if(/\.(?:db|ndjson|jsonl)$/i.test(path)) return bom+records(text,change);
  return bom+text.replace(/[^\r\n]+/g,change);
}
