import test from "node:test";
import assert from "node:assert/strict";
import {authors} from "../catalog.mjs";
import {libraryPath,ensureMapFolders,samePack} from "../library-paths.mjs";
import {faAsset,faRoot} from "../fa.mjs";
import {faDownloadPath} from "../fa-library.mjs";
import {indexDirectory} from "../folder.mjs";
import {matchImport} from "../data.mjs";
import {mediaProbe} from "../diagnostic-media.mjs";
import {fixReferences,pathPlan,scanWorld,fixWorld} from "../fix-paths.mjs";

const old="modules/map-atlas/",root="Atlas/Maps/";
const map="Czepeku/Maps/Forest%20Pass",file=map+"/night.webp";
const tree="FA/fa_battlemaps/Maps/Forest/Tree.webp";
const sound="FA/fa-battlemaps/images/music.ogg";
const year="Snowy/snowystar-year-1-content/maps";

test("bundled map settings stay in the module, all three collections live in User Data",async()=>{
  assert.deepEqual(authors.map(a=>a.root),["Czepeku","FA","Snowy"].map(a=>root+a));
  assert.equal(faRoot,"modules/map-atlas/FA");
  assert.equal(faAsset(tree.slice(3)),root+tree);
  assert.equal(faAsset("modules/fa-battlemaps/images/music.ogg"),root+sound);
  assert.equal(faDownloadPath({settings:{get:()=>old+"FA/fa_battlemaps"}}),"fa_battlemaps");
  assert.equal(faDownloadPath({settings:{get:()=>"Custom/FA"}}),"Custom/FA");
  assert.ok(samePack(old+year,root+year));
  const variant={path:root+file,exact:true,scene:{_id:"a"}};
  const scene={flags:{"map-atlas":{pack:old+map,path:old+file,sourceId:"a"}}};
  assert.equal(matchImport([scene],variant,[variant],{root:root+map}).scene,scene);
  const local=await indexDirectory([
    {webkitRelativePath:"Maps/"+file},
    {webkitRelativePath:"Maps/"+map+"/module.json",text:async()=>JSON.stringify({packs:[{type:"Scene",path:"packs/x.db"}]})},
    {webkitRelativePath:"Maps/"+map+"/packs/x.db"},
    {webkitRelativePath:"Maps/"+year+"/snow.png"},
    {webkitRelativePath:"Maps/"+tree},
    {webkitRelativePath:"Maps/"+sound},
    {webkitRelativePath:"Maps/FA/fa_battlemaps/module.json"},
    {webkitRelativePath:"Maps/secrets.json"}
  ]);
  assert.deepEqual([...local.keys()],[file,map+"/module.json",map+"/packs/x.db",year+"/snow.png",tree,sound].map(p=>root+p));
  assert.equal(local.get(root+tree),null);
  assert.equal(local.get(root+sound),null);
  await assert.rejects(indexDirectory([{webkitRelativePath:"map-atlas/"+file}]),/Data\/Atlas\/Maps/);
});

test("folder initialization creates parents first, leaves existing folders alone and is repeatable",async()=>{
  const existing=new Set(["Atlas","Atlas/Maps","Atlas/Maps/Czepeku","Atlas/Maps/Czepeku/Maps","other"]);
  const created=[];
  const picker={
    async browse(src,parent) {
      assert.equal(src,"data");
      const dirs=[...existing].filter(p=>p.split("/").slice(0,-1).join("/")===parent);
      return {dirs};
    },
    async createDirectory(src,path) {
      assert.equal(src,"data");
      assert.ok(path.startsWith("Atlas/Maps/"));
      assert.ok(existing.has(path.split("/").slice(0,-1).join("/")));
      assert.ok(!existing.has(path));
      created.push(path);
      existing.add(path);
    }
  };
  await ensureMapFolders(picker);
  const count=created.length;
  assert.ok(existing.has(root+"Czepeku/Scenes"));
  assert.ok(existing.has(root+"FA/fa_battlemaps/Maps"));
  assert.ok(existing.has(root+year));
  await ensureMapFolders(picker);
  assert.equal(created.length,count);
});

test("diagnostics browse the external collection but reject traversal and unrelated paths",async()=>{
  const probe=mediaProbe({route:p=>"/"+p,signal:new AbortController().signal,browse:async()=>({files:[root+file]})});
  const previous=globalThis.location;
  globalThis.location=new URL("https://example.invalid/");
  try {
    assert.deepEqual(await probe(root+file),{});
    assert.equal(fixReferences("https://example.invalid/vtt/"+old+file,"/vtt/"),"https://example.invalid/vtt/"+root+file);
    for(const path of ["Atlas/private.webp",root+"%2e%2e/private.webp",root+"a%2fb.webp"])
      assert.equal((await probe(path)).warning,"external_media");
  } finally {globalThis.location=previous;}
});

test("Fix Paths: only known paths, including HTML, route prefixes and quoted actions",()=>{
  for(const path of [file,tree,sound,year+"/snow.jpg","Czepeku/Scenes/Beach/Dawn.webm"]) {
    assert.equal(libraryPath(old+path),root+path);
    assert.equal(fixReferences(old+path),root+path);
    assert.equal(fixReferences("/"+old+path),"/"+root+path);
    assert.equal(fixReferences('/vtt/'+old+path,'/vtt/'),'/vtt/'+root+path);
    assert.equal(fixReferences(root+path),root+path);
  }
  const html='<img src="'+old+file+'"><img src="/'+old+tree+'"><a href="https://elsewhere.invalid/'+old+tree+'">';
  assert.equal(fixReferences(html),html.replace(old+file,root+file).replace(old+tree,root+tree));
  assert.equal(fixReferences("play('"+old+sound+"')"),"play('"+root+sound+"')");
  for(const path of [old+"module.json",old+"FA/index.json",old+"FA/catalog/file.json",old+"scene-data/test.json",
    old+"Czepeku/../secret",old+"FA/fa_battlemaps-other/map.jpg","modules/other/"+file,"worlds/test/"+old+file,
    "https://example.org/"+old+file,"//cdn.test/"+old+file,"worlds/custom/edited.webp"])
    assert.equal(fixReferences(path),path);
});

class MockScene {
  static metadata={embedded:{Level:"levels",Tile:"tiles",Wall:"walls"}};
  constructor(){
    this.name="Imported scene";
    this.source={_id:"id",flags:{"map-atlas":{pack:old+map,path:old+file,sourceId:"a"}},
      levels:[{_id:"level",background:{src:old+file,color:"white"}}],
      tiles:[{_id:"t",texture:{src:old+tree},alpha:0.2,flags:{automation:{actions:[{path:old+sound,other:true},{path:"custom.ogg"}]}}},
        {_id:"x",texture:{src:"worlds/demo/edit.webp"}}],walls:[{_id:"w",light:20}]};
  }
  toObject(){return structuredClone(this.source);}
  async updateEmbeddedDocuments(type,updates) {
    for(const {_id,...update} of updates) {
      const row=this.source[MockScene.metadata.embedded[type]].find(r=>r._id===_id);
      for(const [key,value] of Object.entries(update)) Object.assign(row[key],value);
    }
    return updates;
  }
  async update(update){
    Object.assign(this.source.flags["map-atlas"],update.flags["map-atlas"]);
    return this;
  }
}

test("Fix Paths preview is read-only, writes sparse updates to world documents only, then finds nothing",async()=>{
  const doc=new MockScene(),initial=doc.toObject();
  const world={user:{isGM:true},scenes:{contents:[doc,Object.assign(new MockScene(),{pack:"other.maps"})]}};
  const preview=await scanWorld(world);
  assert.equal(preview.fields,5);
  assert.equal(preview.found.length,1);
  assert.deepEqual(doc.source,initial);
  const plan=pathPlan(doc);
  assert.deepEqual(plan.update,{flags:{"map-atlas":{pack:root+map,path:root+file}}});
  assert.deepEqual(plan.embedded[0],{type:"Level",updates:[{_id:"level",background:{src:root+file}}]});
  assert.equal(plan.embedded[1].updates.length,1);
  assert.deepEqual(await fixWorld(world,preview),{updated:1,skipped:0,failed:[]});
  assert.equal(doc.source.tiles[0].texture.src,root+tree);
  assert.equal(doc.source.tiles[0].alpha,0.2);
  assert.equal(doc.source.tiles[0].flags.automation.actions[0].other,true);
  assert.deepEqual(doc.source.tiles[1],initial.tiles[1]);
  assert.deepEqual(doc.source.walls,initial.walls);
  assert.equal(doc.source.levels[0].background.color,"white");
  assert.equal((await scanWorld(world)).fields,0);
});

test("Fix Paths: permissions, stale preview and one bad document cannot overwrite other edits",async()=>{
  const edited=new MockScene(),broken=new MockScene(),ok=new MockScene();
  const world={user:{isGM:false},scenes:[edited,broken,ok]};
  await assert.rejects(scanWorld(world));
  world.user.isGM=true;
  const preview=await scanWorld(world);
  world.user.isGM=false;
  await assert.rejects(fixWorld(world,preview));
  world.user.isGM=true;
  edited.source.tiles[0].texture.src="worlds/test/new.webp";
  broken.updateEmbeddedDocuments=async()=>{throw Error("denied");};
  const result=await fixWorld(world,preview);
  assert.deepEqual(result,{updated:1,skipped:1,failed:[broken.name]});
  assert.equal(edited.source.tiles[0].texture.src,"worlds/test/new.webp");
  assert.equal(ok.source.levels[0].background.src,root+file);
});
