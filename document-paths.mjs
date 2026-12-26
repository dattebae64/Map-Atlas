const collections=["scenes","actors","items","journal","playlists","tables","cards","macros","combats"];
const forbidden=new Set(["_id","_stats","ownership","__proto__","constructor","prototype"]);

// Return sparse object patches. Ordinary arrays (including action lists) keep
// their full contents. Embedded documents are updated separately by stable ID.
function changes(value,state,whole=false) {
  if(typeof value==="string") {
    const next=state.replace(value);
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

export function documentPlan(doc,replace) {
  const data={...doc.toObject()};
  const state={fields:0,replace};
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

export async function scanDocuments(world,replace) {
  if(!world.user.isGM) throw Error("Только для ведущего.");
  const found=[],failed=[];
  let fields=0,visited=0;
  for(const key of collections) {
    for(const doc of world[key]?.contents??world[key]??[]) {
      if(doc.pack) continue;
      if(++visited%40===0) await new Promise(resolve=>setTimeout(resolve,0));
      try {
        const plan=documentPlan(doc,replace);
        if(!plan.fields) continue;
        fields+=plan.fields;
        found.push({doc,fields:plan.fields,signature:JSON.stringify(plan)});
      } catch { failed.push(doc.name??doc.id); }
    }
  }
  return {found,failed,fields,replace};
}

let running=false;
export async function updateDocuments(world,preview,progress=()=>{}) {
  if(running) throw Error("Исправление уже выполняется.");
  if(!world.user.isGM) throw Error("Только для ведущего.");
  running=true;
  const result={updated:0,skipped:0,failed:[]};
  try {
    for(const [i,{doc,signature}] of preview.found.entries()) {
      progress(i+1,preview.found.length);
      if(!world.user.isGM) throw Error("Нет прав ведущего.");
      try {
        const plan=documentPlan(doc,preview.replace);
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
