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

test("no background stays identifiable and a retry is scoped to the failed variant",async()=>{
  const pack={title:"Oni",root:"modules/test"};
  const options=[{scene,name:"Day",exact:true,path:"modules/test/day.webp"},
    {scene:{...scene,_id:"b",levels:[{_id:"A"}]},name:"Test",exact:true}];
  const retry=new Map();
  const context={...ctx(),packs:[pack],readPack:async()=>({options,warnings:[]})};
  const all=await diagnose({...context,onFailure:(p,key)=>retry.set(p,new Set([key]))});
  assert.equal(all.summary.errors,1);
  assert.equal(all.scenes[1].issues[0].code,"no_background");
  const part=await diagnose({...context,retry});
  assert.equal(part.summary.scenes,1);
  assert.equal(part.scenes[0].name,"Test");
  assert.equal(part.selectionComplete,true);
  assert.equal(part.complete,false);
  options.pop();
  const missing=await diagnose({...context,retry});
  assert.equal(missing.selectionComplete,false);
  assert.equal(missing.unmatched,1);
});

test("opaque validation error: identify collections on copies without leaking messages",async()=>{
  const source={...scene,lights:[{_id:"l"}],walls:[{_id:"w",c:[1,1,1,1]}]};
  class Scene {
    constructor(data,opts) {
      assert.equal(opts.temporary,true);
      if(data.lights.length) throw Error("private");
    }
  }
  const r=await diagnose({...ctx(),packs:[{scene:source,title:"T",root:"p"}],Scene});
  assert.deepEqual(r.scenes[0].issues[0].validWithout,["lights"]);
  assert.equal(source.lights.length,1);
  assert.equal(r.summary.errors,1);
  assert.ok(!JSON.stringify(r).includes("private"));
});

test("failed background points to a decoded sibling in another pack without redirecting",async()=>{
  const packs=["Slum","Woods"].map(title=>({title,root:"modules/"+title}));
  const r=await diagnose({...ctx(),deep:true,info:{author:"Czepeku"},packs,
    readPack:async p=>({warnings:[],options:[{scene,name:"Fireflies",exact:true,
      path:p.root+"/Fireflies."+(p===packs[0]?"jpg":"webp")}]}),
    probe:async path=>path.endsWith("jpg")?{error:"http_404",httpStatus:404}:{width:100,height:100}});
  assert.equal(r.summary.errors,1);
  assert.deepEqual(r.scenes[0].issues[0].alsoFound,{pack:"Woods",file:"Fireflies.webp"});
  assert.equal(r.scenes[0].issues[0].httpStatus,404);
});

test("audio masks check only matching files in the local directory",async t=>{
  const dir="modules/demo/Audio",calls=[];
  globalThis.location={href:"https://test/",origin:"https://test"};
  t.after(()=>delete globalThis.location);
  const probe=mediaProbe({...ctx(),browse:async()=>({files:["glassstep1.ogg","glassstep2.ogg","other.ogg","glassstep3.wav","glassstep/sub.ogg"].map(f=>dir+"/"+f)}),
    route:p=>{calls.push(p);return "/"+p;}});
  assert.equal((await probe(dir+"/glassstep*.ogg")).matches,2);
  assert.deepEqual(calls,[dir+"/glassstep1.ogg",dir+"/glassstep2.ogg"]);
  assert.equal((await probe(dir+"/missing*.ogg")).warning,"mask_no_matches");
  assert.equal((await probe(dir+"/*x*.ogg")).warning,"mask_unverified");
});

test("size mismatch reports a standalone background without copying geometry",async t=>{
  const {variants}=await import("../data.mjs");
  const source={...scene,walls:[{_id:"wall",c:[1,2,3,4]}]};
  const option=variants([source],["modules/test/cave.webp"],"Cave").find(v=>v.bases);
  globalThis.foundry={utils:{randomID:()=>"level"}};
  t.after(()=>delete globalThis.foundry);
  const context={...ctx(),packs:[{title:"Cave",root:"modules/test"}],
    readPack:async()=>({options:[option],warnings:[]})};
  const quick=await diagnose(context);
  assert.equal(quick.scenes[0].modelSkipped,"image_size_unknown");
  assert.equal(quick.scenes[0].issues[0].code,"base_unchecked");
  const deep=await diagnose({...context,deep:true,probe:async()=>({width:840,height:980})});
  const row=deep.scenes[0];
  assert.equal(row.status,"warnings");
  assert.equal(row.issues[0].code,"size_mismatch");
  assert.deepEqual(row.issues[0].baseSizes,["100×100"]);
  assert.deepEqual(row.size,[840,980]);
  assert.equal(row.backgroundOnly,true);
  assert.equal(row.counts.walls,0);
  assert.equal(source.walls.length,1);
});
