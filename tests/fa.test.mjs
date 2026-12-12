import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepareFaScene} from "../fa.mjs";
import {faTargets,linkFaScene,resumeFaLinks,repairFaScene} from "../fa-links.mjs";

const source=id=>JSON.parse(readFileSync(new URL("../FA/catalog/"+id+".json",import.meta.url)));
const docs=JSON.parse(readFileSync(new URL("../FA/index.json",import.meta.url)));
const flag=doc=>doc.flags["map-atlas"];
function mockWorld(data) {
  data.update=async patch=>{flag(data).pending=patch["flags.map-atlas.pending"];};
  for(const region of data.regions) {
    region.updateEmbeddedDocuments=async (type,[patch])=>{
      assert.equal(type,"RegionBehavior");
      const b=region.behaviors.find(x=>x._id===patch._id);
      b.disabled=patch.disabled;
      b.system.destinations=patch["system.destinations"];
    };
  }
  for(const tile of data.tiles) {
    tile.update=async patch=>{tile.flags["monks-active-tiles"].actions=patch["flags.monks-active-tiles.actions"];};
  }
  return data;
}

for(const order of [docs,[...docs].reverse()]) {
  test("FA: import all, starting at "+order[0].name,async()=>{
    const world=[];
    let queued=0;
    for(const {id} of order) {
      const raw=source(id);
      const data=prepareFaScene(raw,id);
      data._id=String(world.length).padStart(16,"0");
      const result=linkFaScene(data,faTargets(world),raw);
      queued+=result.pending.length;
      world.push(mockWorld(data));
      const targets=faTargets(world);
      for(const doc of world) if(flag(doc).pending.length) await resumeFaLinks(doc,targets);
    }
    assert.ok(queued>0);
    const targets=faTargets(world);
    let unresolved=0, linked=0, teleports=0;
    for(const doc of world) {
      assert.deepEqual(flag(doc).pending,[]);
      const raw=source(flag(doc).sourceId);
      const refs=s=>JSON.stringify([s.tiles,s.walls,s.regions]).match(/Scene\.\w{16}\.\w+\.\w{16}/g)??[];
      const before=refs(raw), after=refs(doc);
      assert.equal(after.length,before.length);
      for(const [i,v] of before.entries()) {
        const id=v.split(".")[1];
        assert.equal(after[i],v.replace(id,targets.get(id)._id));
        if(!targets.get(id).tiles.some(t=>t._id===v.split(".")[3]) && v.includes(".Tile.")) {
          assert.match(raw.name,/Gloomy Swamp|Coal Mines/);
          unresolved++;
        } else {
          linked++;
        }
      }
      for(const region of doc.regions) for(const b of region.behaviors) {
        if(b.type!=="teleportToken") continue;
        const orig=raw.regions.find(r=>r._id===region._id).behaviors.find(x=>x._id===b._id);
        assert.equal(b.disabled,orig.disabled);
        teleports+=b.system.destinations.length;
      }
    }
    assert.deepEqual({linked,unresolved,teleports},{linked:252,unresolved:5,teleports:42});
  });
}

test("FA: preserve manually changed links during repair",async()=>{
  const id="PyWd2oeUPX6mAQ8w",raw=source(id);
  const data=prepareFaScene(raw,id);
  data._id="myNewScene000000";
  const behavior=data.regions[0].behaviors[0];
  const doc={...data,toObject:()=>structuredClone(data)};
  const targets=faTargets([doc]);
  const changes=[];
  doc.regions=doc.regions.map(r=>({...r,updateEmbeddedDocuments:async (_,p)=>changes.push(...p)}));
  doc.updateEmbeddedDocuments=async()=>{};
  await repairFaScene(doc,raw,targets);
  assert.ok(changes.some(c=>c["system.uuid"]==="Scene."+data._id+".Tile.JP79orWERLwMYE02"));
  changes.length=0;
  behavior.system.uuid="Scene.myOtherScene0000.Tile.JP79orWERLwMYE02";
  await repairFaScene(doc,raw,targets);
  assert.ok(!changes.some(c=>c._id===behavior._id));
  assert.equal(faTargets([doc,doc]).get(id),null);
});
