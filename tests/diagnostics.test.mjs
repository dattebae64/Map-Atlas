import test from "node:test";
import assert from "node:assert/strict";
import {diagnose} from "../diagnostics.mjs";
import {mediaReferences,mediaProbe,label} from "../diagnostic-media.mjs";
import {bounded} from "../diagnostic-media.mjs";

const scene={_id:"a",name:"Day",width:100,height:100,initialLevel:"A",levels:[{_id:"A",background:{src:"modules/test/a.webp"}}]};
const ctx=()=>({
  packs:[],scanErrors:[],info:{author:"Snowy"},world:[],progress(){},
  signal:new AbortController().signal,probe:async()=>({}),snowy:async s=>s
});
const snow={title:"One",root:"modules/test",snowyModule:"one",catalog:"test",variants:[{id:"a",name:"Day"},{id:"b",name:"Night"}]};

test("report covers every Snowy variant, isolates errors and never calls create",async()=>{
  let constructed=0,writes=0;
  class Scene {
    constructor(){constructed++;}
    static create(){writes++;}
  }
  const r=await diagnose({...ctx(),packs:[snow],Scene,json:async path=>{
    if(path.endsWith("a.json")) throw Error("secret-private-data");
    return {...scene,_id:"b"};
  }});
  assert.equal(constructed,1);
  assert.equal(writes,0);
  assert.equal(r.summary.errors,1);
  assert.equal(r.summary.ok,1);
  assert.equal(r.summary.scenes,2);
  assert.ok(!JSON.stringify(r).includes("secret-private-data"));
});

test("Czepeku: failed pack, media errors and successful siblings",async()=>{
  const packs=["bad","ok"].map(title=>({title,root:"modules/example"}));
  const result=await diagnose({...ctx(),packs,readPack:async p=>{
    if(p.title==="bad") throw new SyntaxError("private");
    return {options:["day","night"].map(name=>({scene,name,exact:true,path:"modules/test/"+name+".webp"})),warnings:[]};
  },probe:async path=>path.endsWith("day.webp")?{error:"http_404"}:{}});
  assert.equal(result.summary.packErrors,1);
  assert.equal(result.complete,false);
  assert.equal(result.summary.errors,1);
  assert.equal(result.summary.ok,1);
  assert.equal(result.scenes[0].issues[0].file,"day.webp");
});

test("FA: validate preview, linked assets and index without changing source",async()=>{
  const raw={...scene,tiles:[{_id:"t",texture:{src:"fa_battlemaps/Maps/t.webp"}}]};
  const paths=[];
  const r=await diagnose({...ctx(),packs:[{fa:true,id:"a",name:"one",title:"one",root:"s",preview:"fa_battlemaps/Maps/p.webp",tiles:2}],
    json:async()=>raw,probe:p=>{paths.push(p);return {};}});
  assert.ok(paths.includes("modules/map-atlas/FA/fa_battlemaps/Maps/p.webp"));
  assert.ok(paths.includes("modules/map-atlas/FA/fa_battlemaps/Maps/t.webp"));
  assert.equal(raw._id,"a");
  assert.equal(r.scenes[0].issues[0].code,"index_mismatch");
});

test("cancellation during next variant keeps only completed results",async()=>{
  const c=new AbortController();
  const r=await diagnose({...ctx(),packs:[snow],signal:c.signal,json:async path=>{
    if(path.endsWith("a.json")) return scene;
    c.abort();
    return new Promise(()=>{});
  }});
  assert.equal(r.cancelled,true);
  assert.equal(r.complete,false);
  assert.equal(r.summary.scenes,1);
  assert.equal(r.summary.finishedPacks,0);
  await assert.rejects(bounded(()=>new Promise(()=>{}),new AbortController().signal,10),{name:"TimeoutError"});
});

test("no URLs, cookies, file system paths or scripts in exported issues",async()=>{
  assert.equal(label("C:\\Users\\person\\test.jpg?sig=private"),"test.jpg");
  const probe=mediaProbe({...ctx(),browse:()=>assert.fail(),route:()=>assert.fail()});
  for(const path of ["https://example.com/a.png","modules/../test.png","modules/%2E%2E/file.png","file:///private.jpg"]) {
    assert.equal((await probe(path)).warning,"external_media");
  }
  assert.equal(mediaReferences({script:{code:"modules/a/file.png"},name:"foo.png",secret:"key.jpg"}).size,0);
  const r=await diagnose({...ctx(),packs:[{scene,title:"T",root:"p"}],Scene:class{
    constructor(){throw Error("cookie=private");}
  }});
  assert.equal(r.summary.errors,1);
  assert.ok(!JSON.stringify(r).includes("cookie"));
});

test("empty catalog cannot produce a clean run",async()=>{
  const result=await diagnose({...ctx(),scanErrors:[{code:"catalog_unavailable"}]});
  assert.equal(result.complete,false);
  assert.equal(result.summary.scenes,0);
});
