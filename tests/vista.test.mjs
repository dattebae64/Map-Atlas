import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ID,variants,matchImport} from "../data.mjs";
import {tagLibrary,matches} from "../czepeku.mjs";
import {indexDirectory} from "../folder.mjs";
import {vistaLibrary,vistaOptions,importVista,preferred,resolveMarkers} from "../vista.mjs";

const read=file=>JSON.parse(readFileSync(new URL("../scene-data/czepeku-"+file+".json",import.meta.url)));
const index=read("tags"),vistas=read("vistas");
const imagePack=(section,title,...names)=>{
  const root="Atlas/Maps/Czepeku/"+section+"/"+title;
  return {root,title,category:section,images:names.map(n=>root+"/"+n+".webp")};
};
function library(Maps=[],Scenes=[],Vista=[]) {
  return vistaLibrary(vistas,index,{
    Maps:tagLibrary(index,"Maps",Maps).packs,Scenes:tagLibrary(index,"Scenes",Scenes).packs,Vista
  }).packs;
}
const pirate=rows=>rows.find(r=>r.vista.slug==="pirate-islands");

test("Vista metadata resolves all author positions, map variants and related scenes offline",()=>{
  assert.equal(new Set(vistas.map(v=>v.slug)).size,12);
  const points=vistas.flatMap(v=>v.locations);
  assert.equal(points.length,139);
  assert.equal(new Set(points.map(p=>p.map)).size,122);
  assert.equal(new Set(points.map(p=>p.scene).filter(Boolean)).size,83);
  for(const v of vistas) {
    assert.ok(index.Scenes.find(r=>r.slug===v.slug)?.variants["Original Day"]);
    for(const l of v.locations) {
      assert.ok(l.x>=0 && l.x<=100 && l.y>=0 && l.y<=100);
      assert.ok(index.Maps.find(r=>r.slug===l.map)?.variants[l.variant]);
      if(l.scene) assert.ok(index.Scenes.some(r=>r.slug===l.scene));
    }
  }
  assert.doesNotMatch(JSON.stringify(vistas),/https?:|\.webp|\.jpg/i);
  const installed=k=>index[k].map((r,i)=>({root:"demo/"+i,title:"Test",manifest:{id:"czepeku-"+i+"-"+r.slug}}));
  const rows=library(installed("Maps"),installed("Scenes"));
  for(const r of rows) {
    assert.equal(r.overview.length,1);
    assert.ok(r.points.every(p=>p.targets.length===(p.scene ? 2 : 1)));
    assert.equal(r.jobs.length,new Set(r.jobs.map(j=>j.section+j.slug)).size);
  }
});

test("Vista groups partial collections by known title and resolves non-identical scene slugs",async()=>{
  assert.ok(library().every(r=>r.missing && !r.jobs.length));
  const sea=imagePack("Maps","Open Ocean","OpenOcean_Kraken_Day");
  const scene=imagePack("Scenes","port-pirate-tavern","Day");
  const vista=imagePack("Vista","Pirate%20Islands/4K","Night");
  const row=pirate(library([sea],[scene],[vista]));
  assert.equal(row.jobs.length,3);
  assert.equal(row.points.filter(p=>p.targets.length).length,7);
  assert.ok(row.points.filter(p=>p.map==="open-ocean").every(p=>p.targets[0]===row.jobs[1]));
  assert.equal(row.points.find(p=>p.map==="pirate-port-tavern").targets[0].section,"Scenes");
  await resolveMarkers([row]);
  assert.deepEqual(row.points.filter(p=>p.targets.length).map(p=>p.number),[5,9]);
  assert.ok(row.facets.some(f=>!f.missing && matches(f,["day"],"open ocean")));
  const files=await indexDirectory([{webkitRelativePath:"Maps/Czepeku/Vista/Starter_Village_Original_Day.jpg"}]);
  const loose={root:"Atlas/Maps/Czepeku/Vista",title:"Vista",images:[...files.keys()]};
  const owned=library([],[],[loose]).filter(r=>!r.missing);
  assert.deepEqual(owned.map(r=>r.vista.slug),["starter-village"]);
  assert.equal(owned[0].overview.length,1);
  assert.ok(pirate(library([],[imagePack("Scenes","Pirate Islands","Original Day")])).overview.length);
});

test("Vista filters missing compendium backgrounds and picks the author variant from the filename",async()=>{
  const pack={root:"Atlas/Maps/Czepeku/Maps/Pack"};
  const files=["Original_Day","Kraken_Day_Gridless","Missing"].map(n=>pack.root+"/OpenOcean_"+n+".jpg");
  const read=async()=>({options:files.map(path=>({path,name:"Day"}))});
  let calls=0;
  const options=await vistaOptions(pack,read,async()=>{calls++;return {files:files.slice(0,2)};});
  assert.equal(calls,1);
  assert.equal(options.length,2);
  assert.equal(preferred(options,"Kraken Day").path,files[1]);
  assert.equal(preferred(options,"Unavailable"),options[0]);
});

function setup() {
  const world={user:{isGM:true},folders:[],scenes:[]};
  const Folder={async create(data) {
    const doc={...data,id:"F"+world.folders.length};
    world.folders.push(doc);
    return doc;
  }};
  const Scene={async create(data,config) {
    assert.ok(config.keepEmbeddedIds);
    const doc={...data,id:"S"+world.scenes.length};
    world.scenes.push(doc);
    return doc;
  }};
  const probe=async path=>{
    if(path.endsWith("Unavailable.webp")) throw Error("missing");
    return {size:{width:160,height:90},thumb:"preview"};
  };
  const read=async p=>variants(p.images.map((img,i)=>({img,_id:"s"+i,width:160,height:90,
    levels:[{_id:"level",background:{src:img}}],walls:[{_id:"W"}]})),p.images,p.title);
  return {world,Folder,Scene,read,probe,progress(){},signal:new AbortController().signal};
}
test("One primary panorama, subfolders, authored data, no repeated markers imported twice or overwritten",async()=>{
  const opts=setup(),{world}=opts;
  const sea=imagePack("Maps","Open Ocean","Kraken_Day","Shipwreck","Unavailable");
  const tavern=imagePack("Scenes","port-pirate-tavern","Dawn");
  const pano=imagePack("Scenes","Pirate Islands","Original_Night","Original_Day");
  const row=pirate(library([sea],[tavern,pano]));
  opts.cover={job:row.overview[0],path:pano.images[0]};
  assert.deepEqual(await importVista(row,opts),{created:5,existing:0,unavailable:1,errors:[]});
  assert.equal(world.folders.length,6);
  assert.equal(world.scenes.filter(s=>s.flags[ID].vista.primary).length,1);
  const [main]=world.scenes;
  assert.equal(main.folder,world.folders[0].id);
  assert.equal(main.flags[ID].path,pano.images[0]);
  assert.ok(world.scenes.every(s=>!s.active && !s.navigation && s.walls[0]._id==="W"));
  const v=await opts.read(sea);
  assert.equal(matchImport(world.scenes,v[0],v,sea,sea.root),undefined);
  main.name="Edited";
  sea.images.push(sea.root+"/New.webp");
  assert.deepEqual(await importVista(row,opts),{created:1,existing:5,unavailable:1,errors:[]});
  assert.equal(main.name,"Edited");
  assert.equal(world.folders.length,6);
});

test("Skip unavailable files, stop and resume a partial Vista, add overview later, require GM",async()=>{
  const opts=setup(),{world}=opts;
  const sea=imagePack("Maps","Open Ocean","Unavailable");
  const row=pirate(library([sea]));
  await importVista(row,opts);
  assert.equal(world.folders.length,0);
  sea.images.push(sea.root+"/Kraken.webp",sea.root+"/Shipwreck.webp");
  const abort=new AbortController();
  const stopped=await importVista(row,{...opts,signal:abort.signal,progress(){if(world.scenes.length)abort.abort();}});
  assert.equal(stopped.created,1);
  assert.equal(world.folders.length,3);
  assert.ok(!world.scenes[0].flags[ID].vista.primary);
  const update=pirate(library([sea],[imagePack("Scenes","Pirate Islands","Original_Day")]));
  assert.equal((await importVista(update,opts)).created,2);
  assert.equal(world.folders.length,3);
  assert.ok(world.scenes.find(s=>s.flags[ID].vista.primary));
  world.user.isGM=false;
  await assert.rejects(importVista(update,opts),/ведущему/);
});

test("Across all Vistas each supplied group imports exactly once per region, including shared sets",async()=>{
  const opts=setup();
  const installed=k=>index[k].map(r=>imagePack(k,r.slug,...Object.keys(r.variants)));
  const rows=library(installed("Maps"),installed("Scenes"));
  await resolveMarkers(rows,opts.read);
  let total=0;
  for(const row of rows) {
    assert.ok(row.points.every(p=>p.targets.length));
    const expected=row.jobs.reduce((n,j)=>n+j.pack.images.length,0);
    const result=await importVista(row,opts);
    assert.deepEqual(result.errors,[]);
    assert.equal(result.created,expected);
    assert.equal((await importVista(row,opts)).existing,expected);
    total+=expected;
  }
  assert.equal(opts.world.scenes.length,total);
  assert.equal(opts.world.scenes.filter(s=>s.flags[ID].vista.primary).length,12);
  assert.equal(opts.world.folders.filter(f=>!f.folder).length,12);
});
