import test from "node:test";
import assert from "node:assert/strict";
import {baseChoices,withBase,bg,matchImport,originalLevel,repairImport,sceneData,variants,unpack,normalizeWalls} from "../data.mjs";
import {authors,snowySections} from "../catalog.mjs";
import {snowyMedia} from "../snowy-media.mjs";
import {reconcileMedia,pathKey} from "../media-paths.mjs";
import {indexDirectory} from "../folder.mjs";

const root="Atlas/Maps/Czepeku/Maps/Pack";
const pack={root,title:"Pack"};
const path=root+"/maps/Day.webp",old=root+"/maps/Day.jpg";
const scene={name:"Day",_id:"a",background:{src:old}};
const choice={scene,path,exact:true,name:"Day"};
const flag={path:old,pack:root};
const doc={flags:{"map-atlas":flag}};
const list=files=>async()=>({files,dirs:[]});

test("paths: one variant for encoded and plain names, allow literal percent",async()=>{
  const src=root+"/maps/B C.jpg",files=[src.replace(" ","%20")];
  const r=await reconcileMedia([{...scene,background:{src}}],files,root,list(files));
  assert.equal(variants(r.scenes,r.files,"test").length,1);
  assert.equal(bg(r.scenes[0]),files[0]);
  assert.notEqual(pathKey("a%2Fb"),pathKey("a/b"));
  assert.equal(variants([],["100%.jpg"],"test")[0].name,"100%");
});

test("optional missing directory, unique and ambiguous conversion",async()=>{
  const r=await reconcileMedia([{...scene,thumb:root+"/missing/thumb.webp"}],[path],root,async dir=>{
    if(dir.endsWith("missing")) throw Error("missing");
    return {files:[path]};
  });
  assert.equal(r.warnings.length,1);
  assert.equal(bg(r.scenes[0]),path);
  const a=await reconcileMedia([scene],[],root,list([path,path.replace("webp","avif")]));
  assert.equal(bg(a.scenes[0]),old);
});

test("shared backgrounds keep authored variants and reject uncertain legacy match",()=>{
  const choices=variants([scene,{...scene,_id:"b"}],[],"Map");
  assert.equal(choices.length,2);
  assert.equal(matchImport([doc],choices[0],choices,pack,root).conflict,true);
  const saved={flags:{"map-atlas":{...flag,sourceId:"b"}}};
  assert.equal(matchImport([saved],choices[0],choices,pack,root),undefined);
  assert.equal(matchImport([saved],choices[1],choices,pack,root).scene,saved);
});

test("no extension fallback while both originals exist, block ambiguous/duplicate targets",()=>{
  const other={...choice,path:old};
  assert.equal(matchImport([doc],choice,[choice,other],pack,root),undefined);
  assert.equal(matchImport([doc],choice,[choice,{...choice,path:path.replace("webp","png")}],pack,root).conflict,true);
  assert.equal(matchImport([doc,doc],choice,[choice],pack,root).conflict,true);
});

test("use initial level and leave a different level or custom background intact",()=>{
  const a={_id:"a",background:{src:"custom.webp"}},b={_id:"b",background:{src:old}};
  const raw={...scene,initialLevel:"b",levels:[a,b]};
  assert.equal(bg(raw),old);
  const data=sceneData({...choice,scene:raw},pack,{});
  assert.equal(data.levels[0].background.src,"custom.webp");
  assert.equal(data.levels[1].background.src,path);
  assert.equal(data.flags["map-atlas"].levelId,"b");
  assert.throws(()=>originalLevel(raw,{...flag,levelId:"a"},path),/сохранены/);
  assert.throws(()=>originalLevel({levels:[b,b]},flag,path),/сохранены/);
});

test("repair refuses changed size and user-selected background before any update",async()=>{
  const data={width:100,height:100,levels:[{_id:"l",background:{src:old}}]};
  const match={flag,scene:{toObject:()=>data,update:()=>assert.fail()}};
  await assert.rejects(repairImport(match,choice,"thumb",{width:100,height:90},pack),/Размер/);
  data.levels[0].background.src="custom.avif";
  await assert.rejects(repairImport(match,choice,"thumb",{width:100,height:100},pack),/сохранены/);
  assert.throws(()=>sceneData({scene:{width:10,height:20},exact:false},pack,{width:5,height:20}),/Размер/);
});

test("Snowy keeps built-in years after invalid manifest, never borrows a different year",async()=>{
  const errors=[];
  const groups=await snowySections(authors[2],async p=>p===authors[2].root?{dirs:["bad"]}:{files:["bad/module.json"]},async()=>"{",errors);
  assert.equal(groups.size,3);
  assert.equal(errors.length,1);
  const resolve=snowyMedia(async dir=>dir===authors[2].root?{files:[dir+"/other/Day.webp"],dirs:[]}:{files:[],dirs:[]});
  await assert.rejects(resolve({src:"modules/year/Day.jpg"},{root:authors[2].root+"/year",snowyModule:"year"}),/Не найден/);
});

test("legacy deletions, walls, local connection never stores the media file itself",async()=>{
  assert.deepEqual(unpack('{"_id":"a"}\n{"_id":"a","$$deleted":true}'),[]);
  const walls=[{move:1,sense:2}];
  normalizeWalls(walls);
  assert.equal(walls[0].sight,20);
  const index=await indexDirectory([{webkitRelativePath:"Maps/Czepeku/Maps/a/test.webp"}]);
  assert.deepEqual([...index.values()],[null]);
  assert.ok(index.has("Atlas/Maps/Czepeku/Maps/a/test.webp"));
});

test("Snowy: retry a failed directory and use indexed media",async()=>{
  let found=false;
  const resolve=snowyMedia(async dir=>{
    if(!found) throw Error("access denied");
    return {files:[dir+"/Day.webp"],dirs:[]};
  });
  const scene={background:{src:"modules/year/maps/day.jpg"}};
  const row={root:authors[2].root+"/year",snowyModule:"year"};
  await assert.rejects(resolve(scene,row),/access denied/);
  found=true;
  assert.equal(bg(await resolve(scene,row)),row.root+"/maps/Day.webp");
});

test("mixed packs preserve roof and floor labels and reject arbitrary equal-size defaults",()=>{
  const make=(key,width=100)=>({...scene,name:key,width,height:100,background:{src:root+"/"+key+".webp"}});
  const warehouse=make("Warehouse_Original_Day");
  const brothel=make("Brothel_Original_Rain"),roof=make("Brothel_Original_Roof_Snow");
  const extra=(key,more=[])=>variants([warehouse,brothel,roof,...more],[root+"/"+key+".webp"],"City").find(v=>v.bases);
  const size={width:100,height:100};
  assert.equal(baseChoices(extra("Brothel_Original_Roof_Night"),size).selected,roof);
  assert.equal(baseChoices(extra("Brothel_Original_Snow"),size).selected,brothel);
  assert.equal(baseChoices(extra("Brothel_Original_Snow",[make("Brothel_Original_Night")]),size).selected,null);
  assert.equal(baseChoices(extra("GL_Rift_Planar_B4",[make("GL_Rift_Observatory")]),size).selected,null);
  assert.equal(baseChoices(extra("Warehouse_Night"),{width:50,height:100}).candidates.length,0);
  assert.throws(()=>sceneData(withBase(extra("Warehouse_Night"),warehouse),pack,{width:50,height:100}),/Размер/);
});
