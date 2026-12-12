import {ID} from "./data.mjs";

const fields = {Tile:"tiles", Wall:"walls", Region:"regions", AmbientLight:"lights", AmbientSound:"sounds", Token:"tokens"};
const uuid = /^Scene\.([a-zA-Z0-9]{16})\.(\w+)\.([a-zA-Z0-9]{16})(?:\.RegionBehavior\.([a-zA-Z0-9]{16}))?$/;
const byId = (rows,id) => rows?.get?.(id) ?? rows?.find?.(row=>row._id===id);
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);

// Only use a unique Atlas import. Never infer ownership from a name or world ID.
export function faTargets(scenes) {
  const targets=new Map();
  for(const scene of scenes) {
    const flag=scene.flags?.[ID];
    if(flag?.author!=="FA") continue;
    targets.set(flag.sourceId,targets.has(flag.sourceId) ? null : scene);
  }
  return targets;
}

function resolve(value,targets) {
  const match=uuid.exec(value);
  if(!match) return value;
  const [,source,type,id,behavior]=match;
  const target=targets.get(source);
  const object=byId(target?.[fields[type]],id);
  if(!target?._id || !object || (behavior && !byId(object.behaviors,behavior))) return null;
  return value.replace("Scene."+source+".","Scene."+target._id+".");
}

// Work on an import copy. For manual repair, only change values still identical
// to the corresponding author field, including the complete script body.
export function linkFaScene(data,targets,original=structuredClone(data)) {
  const flag=data.flags[ID];
  targets=new Map(targets).set(flag.sourceId,data);
  const issues=new Set(), pending=[], tiles=[], walls=[], regions=[];
  function link(value) {
    if(typeof value!=="string") return value;
    const result=resolve(value,targets);
    if(result===null) {
      issues.add(value);
      // A dangling local link must not act on a different world scene.
      if(value.startsWith("Scene."+flag.sourceId+".")) return value.replace("Scene."+flag.sourceId+".","Scene."+data._id+".");
    }
    return result ?? value;
  }
  function entity(holder,template,location) {
    if(!holder?.id || holder.id!==template?.id) return;
    const match=uuid.exec(holder.id);
    if(location && match && match[1]!==flag.sourceId && !targets.get(match[1])) {
      pending.push({...location,paths:[holder.id]});
    } else holder.id=link(holder.id);
  }
  const monk="monks-active-tiles";
  for(const field of ["tiles","walls"]) {
    for(const obj of data[field]??[]) {
      const flags=obj.flags?.[monk];
      if(!flags) continue;
      const source=byId(original[field],obj._id)?.flags?.[monk];
      if(!source) continue;
      const before=JSON.stringify(flags);
      entity(flags.entity,source.entity);
      for(const [i,action] of (flags.actions??[]).entries()) {
        const ref=source.actions?.[i];
        if(!ref || !action.data || ref.action!==action.action || ref.id!==action.id) continue;
        for(const key of ["entity","location"]) entity(action.data[key],ref.data?.[key],
          {tile:obj._id,index:i,action:action.id,field:key});
        if(action.action==="runcode" && action.data.code && action.data.code===ref.data?.code) {
          action.data.code=action.data.code.replace(/(\bfromUuid(?:Sync)?\(")(Scene\.\w{16}\.Region\.\w{16}\.RegionBehavior\.\w{16})("\))/g,
            (_,start,id,end)=>start+link(id)+end);
        }
      }
      if(before!==JSON.stringify(flags)) {
        const patch={_id:obj._id};
        if(field==="tiles") patch["flags."+monk+".actions"]=flags.actions;
        else patch["flags."+monk+".entity.id"]=flags.entity.id;
        (field==="tiles" ? tiles : walls).push(patch);
      }
    }
  }
  for(const region of data.regions??[]) {
    const source=byId(original.regions,region._id);
    for(const b of region.behaviors??[]) {
      const ref=byId(source?.behaviors,b._id);
      if(!ref || ref.type!==b.type) continue;
      const patch={_id:b._id};
      if(b.type===monk+".triggerTile" && b.system.uuid===ref.system.uuid) {
        const next=link(b.system.uuid);
        if(next!==b.system.uuid) patch["system.uuid"]=b.system.uuid=next;
      }
      if(b.type==="teleportToken" && Array.isArray(b.system.destinations) && same(b.system.destinations,ref.system.destinations)) {
        const paths=b.system.destinations.map(v=>resolve(v,targets));
        if(paths.includes(null)) {
          // Keep the entire choice unavailable until all destinations exist.
          pending.push({region:region._id,behavior:b._id,paths:[...b.system.destinations],disabled:!!b.disabled});
          if(!b.disabled) patch.disabled=b.disabled=true;
        } else if(!same(paths,b.system.destinations)) patch["system.destinations"]=b.system.destinations=paths;
      }
      if(Object.keys(patch).length>1) regions.push({id:region._id,patch});
    }
  }
  flag.pending=pending;
  return {tiles,walls,regions,pending,issues:[...issues]};
}

export async function repairFaScene(doc,raw,targets) {
  const data=doc.toObject();
  const prior=data.flags[ID].pending??[];
  if(prior.length) throw Error("Сначала импортируй связанные сцены и повтори проверку.");
  const result=linkFaScene(data,targets,raw);
  for(const [type,changes] of [["Tile",result.tiles],["Wall",result.walls]]) {
    if(changes.length) await doc.updateEmbeddedDocuments(type,changes);
  }
  for(const {id,patch} of result.regions) {
    await byId(doc.regions,id).updateEmbeddedDocuments("RegionBehavior",[patch]);
  }
  if(!same(prior,result.pending)) await doc.update({["flags."+ID+".pending"]:result.pending});
  return result;
}

export async function resumeFaLinks(doc,targets) {
  const pending=doc.flags?.[ID]?.pending;
  if(!pending?.length) return;
  const remaining=[];
  for(const item of pending) {
    const paths=item.paths.map(v=>resolve(v,targets));
    if(paths.includes(null)) { remaining.push(item); continue; }
    if(item.tile) {
      const tile=byId(doc.tiles,item.tile);
      const actions=structuredClone(tile?.flags?.["monks-active-tiles"]?.actions);
      const action=actions?.[item.index];
      const field=action?.data?.[item.field];
      if(action && action.id===item.action && field?.id===item.paths[0]) {
        field.id=paths[0];
        await tile.update({"flags.monks-active-tiles.actions":actions});
      }
      continue;
    }
    const region=byId(doc.regions,item.region);
    const behavior=byId(region?.behaviors,item.behavior);
    // A user edit takes precedence over an outstanding automatic repair.
    if(behavior?.type!=="teleportToken" || !behavior.disabled ||
       !same(Array.from(behavior.system.destinations),item.paths)) continue;
    await region.updateEmbeddedDocuments("RegionBehavior",[
      {_id:item.behavior,"system.destinations":paths,disabled:item.disabled}
    ]);
  }
  if(remaining.length!==pending.length) await doc.update({["flags."+ID+".pending"]:remaining});
}
