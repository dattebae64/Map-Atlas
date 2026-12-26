import {ID} from "./data.mjs";
import {libraryPath,mapsRoot,oldRoot} from "./library-paths.mjs";

const collections=["scenes","actors","items","journal","playlists","tables","cards","macros","combats"];
const forbidden=new Set(["_id","_stats","ownership","__proto__","constructor","prototype"]);

// Match Data-relative paths and local paths in HTML, macros and automation
// parameters. Never rewrite a matching suffix of an external URL or another pack.
export function fixReferences(value,routePrefix="") {
  if(!value.includes(oldRoot+"/")) return value;
  const prefix=routePrefix.replace(/^\/+|\/+$/g,"");
  const origin=globalThis.location?.origin;
  return value.replace(/(^|["'`(=\s])([^\s"'`()<>]*?modules\/map-atlas\/[^\s"'`()<>]*)/g,(match,leader,path)=>{
    const host=origin && path.startsWith(origin+"/") ? origin : "";
    const local=path.slice(host.length);
    const base=prefix && local.startsWith("/"+prefix+"/") ? "/"+prefix+"/" : local.startsWith("/") ? "/" : "";
    const relative=local.slice(base.length);
    if(!relative.startsWith(oldRoot+"/") || /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)|%2f|%5c/i.test(relative)) return match;
    return leader+host+base+libraryPath(relative);
  });
}

// Return sparse object patches. Ordinary arrays (including action lists) keep
// their full contents. Embedded documents are updated separately by stable ID.
function changes(value,state,whole=false) {
  if(typeof value==="string") {
    const next=fixReferences(value,state.prefix);
    if(next===value) return;
    state.fields++;
    return next;
  }
  if(!value || typeof value!=="object") return;
  if(Array.isArray(value)) {
    let next;
    for(const [i,entry] of value.entries()) {
      const updated=changes(entry,state,true);
      if(updated===undefined) continue;
      next??=value.slice();
      next[i]=updated;
    }
    return next;
  }
  let next;
  for(const [key,entry] of Object.entries(value)) {
    if(forbidden.has(key)) continue;
    const updated=changes(entry,state,whole);
    if(updated===undefined) continue;
    next??=whole ? {...value} : {};
    next[key]=updated;
  }
  return next;
}

export function pathPlan(doc,prefix="") {
  const data={...doc.toObject()};
  const state={fields:0,prefix};
  const embedded=[];
  for(const [type,field] of Object.entries(doc.constructor.metadata?.embedded??{})) {
    if(!Array.isArray(data[field])) continue;
    const updates=[];
    for(const child of data[field]) {
      const delta=changes(child,state);
      if(delta) {
        if(!child._id) throw Error("Нет ID вложенного документа.");
        updates.push({_id:child._id,...delta});
      }
    }
    if(updates.length) embedded.push({type,updates});
    delete data[field];
  }
  const update=changes(data,state)??{};
  return {fields:state.fields,embedded,update};
}

export async function scanWorld(world,prefix="") {
  if(!world.user.isGM) throw Error("Только для ведущего.");
  const found=[],failed=[];
  let fields=0,visited=0;
  for(const key of collections) {
    for(const doc of world[key]?.contents??world[key]??[]) {
      if(doc.pack) continue;
      if(++visited%40===0) await new Promise(resolve=>setTimeout(resolve,0));
      try {
        const plan=pathPlan(doc,prefix);
        if(!plan.fields) continue;
        fields+=plan.fields;
        found.push({doc,fields:plan.fields,signature:JSON.stringify(plan)});
      } catch { failed.push(doc.name??doc.id); }
    }
  }
  return {found,failed,fields,prefix};
}

let running=false;
export async function fixWorld(world,preview,progress=()=>{}) {
  if(running) throw Error("Исправление уже выполняется.");
  if(!world.user.isGM) throw Error("Только для ведущего.");
  running=true;
  const result={updated:0,skipped:0,failed:[]};
  try {
    for(const [i,{doc,signature}] of preview.found.entries()) {
      progress(i+1,preview.found.length);
      if(!world.user.isGM) throw Error("Нет прав ведущего.");
      try {
        const plan=pathPlan(doc,preview.prefix);
        if(doc.pack || JSON.stringify(plan)!==signature) {result.skipped++;continue;}
        for(const {type,updates} of plan.embedded) {
          const saved=await doc.updateEmbeddedDocuments(type,updates);
          if(saved?.length!==updates.length) throw Error("Не все объекты обновлены.");
        }
        if(Object.keys(plan.update).length && !await doc.update(plan.update)) throw Error("Изменения отменены.");
        result.updated++;
      } catch { result.failed.push(doc.name??doc.id); }
    }
  } finally { running=false; }
  return result;
}

export function registerFixPaths() {
  class FixPaths extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS={
      id:"map-atlas-fix-paths",
      window:{title:"Map Atlas · Fix Paths"},
      position:{width:520,height:"auto"}
    };
    async _renderHTML() {
      const panel=document.createElement("div");
      const add=(tag,text)=>{
        const el=document.createElement(tag);
        el.textContent=text;
        panel.append(el);
        return el;
      };
      add("p","Ссылки на коллекции в текущем мире");
      add("code",oldRoot+"/ → "+mapsRoot+"/");
      add("p","Сохрани резервную копию мира. Замена затронет и ссылки в тексте и макросах. Файлы не проверяются и не переносятся. Можно восстановить их позже.");
      const message=add("p","");
      message.setAttribute("role","status");
      const list=add("ul","");
      list.style.cssText="max-height:30vh;overflow:auto;overflow-wrap:anywhere";
      const scan=add("button","Проверить мир");
      const apply=add("button","Заменить пути");
      scan.type=apply.type="button";
      apply.hidden=true;
      let preview;
      function failures(names) {
        if(names.length) message.textContent+=" · Ошибок "+names.length+" · "+names.slice(0,6).join(", ");
      }
      scan.onclick=async()=>{
        scan.disabled=true;
        apply.hidden=true;
        list.replaceChildren();
        message.textContent="Проверяю документы мира…";
        try {
          const root=new URL(foundry.utils.getRoute(oldRoot),location.href).pathname.slice(0,-oldRoot.length);
          preview=await scanWorld(game,root);
          message.textContent=preview.fields ? "Документов "+preview.found.length+" · Полей для замены "+preview.fields : "Старые пути не найдены.";
          failures(preview.failed);
          for(const {doc,fields} of preview.found) {
            const row=document.createElement("li");
            row.textContent=doc.documentName+" · "+doc.name+" ("+fields+")";
            list.append(row);
          }
          apply.hidden=!preview.fields;
        } catch(e) {message.textContent=e.message;}
        finally {scan.disabled=false;this.setPosition?.({height:"auto"});}
      };
      apply.onclick=async()=>{
        if(!preview?.fields || !confirm("Изменить ссылки в документах мира ("+preview.found.length+")? Убедись, что есть резервная копия.")) return;
        apply.hidden=true;
        scan.disabled=true;
        list.replaceChildren();
        try {
          const result=await fixWorld(game,preview,(i,n)=>{message.textContent="Обновляю "+i+" из "+n+"…";});
          message.textContent="Обновлено документов "+result.updated+" · Пропущено после изменений "+result.skipped;
          failures([...preview.failed,...result.failed]);
          if(preview.failed.length || result.failed.length || result.skipped) message.textContent+=" · Проверь мир ещё раз.";
          else message.textContent+=" · Для проверки можно повторить поиск.";
        } catch(e) {message.textContent=e.message;}
        finally {preview=null;scan.disabled=false;}
      };
      return panel;
    }
    _replaceHTML(result,content) {content.replaceChildren(result);}
  }
  game.settings.registerMenu(ID,"fix-paths",{
    name:"Fix Paths",label:"Fix Paths",icon:"fa-solid fa-folder-tree",restricted:true,type:FixPaths,
    hint:"Проверить и заменить старые ссылки на коллекции Map Atlas в текущем мире."
  });
}
