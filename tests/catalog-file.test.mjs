import test from "node:test";
import assert from "node:assert/strict";
import {buildCatalog,openCatalog,loadCatalog,saveCatalog,catalogName,catalogPath} from "../catalog-file.mjs";

const root="Atlas/Maps",maps=root+"/Czepeku/Maps",forest=maps+"/Forest%20Pass",sea=maps+"/Open%20Ocean";
const year=root+"/Snowy/2024",annual=year+"/Annual";
const source={
  [maps]:{dirs:[forest,sea]},
  [forest]:{files:[forest+"/day.webp",forest+"/night.mp4",forest+"/private.txt"]},
  [sea]:{files:[sea+"/module.json",sea+"/map-atlas-scene-index.json"]},
  [root+"/Snowy"]:{dirs:[year]},
  [year]:{dirs:[annual],files:[year+"/Castle.jpg"]},
  [annual]:{files:[annual+"/module.json"]}
};
const sample=(options={})=>buildCatalog({
  signal:new AbortController().signal,
  list:async dir=>({dirs:[],files:[],...source[dir]}),
  text:async path=>{
    assert.ok(path.endsWith("/module.json"));
    return JSON.stringify({title:"Czepeku - Open Ocean",id:"ocean",private:"omit",
      packs:[{type:"Scene",path:"packs/maps.db"}]});
  },
  read:async(p,snow)=>snow ? {scenes:[{_id:"id",name:"Snow",walls:["omit"]}]} :
    {options:[{path:p.root+"/maps/Kraken.webp",name:"Kraken",scene:{name:"At sea",flags:{secret:"omit"}}}]},
  ...options
});

test("Catalog stores metadata only, restores loose media, module search hints and custom Snowy years",async()=>{
  const raw=JSON.stringify(await sample());
  assert.doesNotMatch(raw,/private|omit|\.db|walls|secret|flags/);
  const {library,years,stats}=openCatalog(JSON.parse(raw));
  assert.deepEqual(stats,{packs:4,variants:5,unreadable:0});
  assert.equal(years.get("2024"),year);
  assert.equal(library.get(year).find(p=>p.sourceId==="id").annualPack.root,annual);
  assert.deepEqual(library.get(year).find(p=>p.title==="Castle").images,[year+"/Castle.jpg"]);
  const [images,pack]=library.get(maps);
  assert.deepEqual(images.images,source[forest].files.slice(0,2));
  assert.equal(pack.hints[0].name,"Kraken");
  assert.ok(pack.indexed && pack.fromCatalog);
  assert.equal(pack.manifest.packs,undefined);
});

test("Invalid and out-of-scope catalog entries are rejected before use",async()=>{
  const data=await sample();
  const bad=mutate=>{const copy=structuredClone(data);mutate(copy);assert.throws(()=>openCatalog(copy));};
  bad(d=>d.format="newer");
  for(const path of ["https://example.test",maps+"/../name",maps+"/%2e%2e",maps+"/a%2fb","modules/user"])
    bad(d=>d.sections.Maps[0].root=path);
  for(const path of ["../file.jpg","../a.webp","data.json","%2fother.jpg"])
    bad(d=>d.sections.Maps.find(p=>p.images).images=[path]);
  bad(d=>d.snowy=[]);
});

test("Unlisted catalog, cancelled scan, denied files, and upload verification",async()=>{
  assert.equal(await loadCatalog({browse:async()=>({files:[]})},()=>assert.fail()),null);
  const control=new AbortController();
  await assert.rejects(sample({signal:control.signal,progress:()=>control.abort()}),{name:"AbortError"});
  await assert.rejects(sample({list:async()=>{throw Error("denied");}}),/denied/);
  const raw=await sample(),file=new File([JSON.stringify(raw)],catalogName);
  const picker={browse:async()=>({files:[catalogPath]}),upload:async(s,dir,f)=>{
    assert.deepEqual([s,dir,f.name],["data",root,catalogName]);
    return {path:catalogPath};
  }};
  await saveCatalog(file,picker,async()=>raw);
  await assert.rejects(saveCatalog(file,picker,async()=>({})),/подтвердить/);
  assert.equal((await loadCatalog(picker,async()=>raw)).stats.packs,4);
});

test("Synthetic 10,000 files in 500 packs need no media or scene reads",async t=>{
  let listed=0;
  const data=await sample({
    list:async dir=>{
      listed++;
      const dirs=dir===maps ? Array.from({length:500},(_,i)=>maps+"/Pack-"+i) : [];
      const files=dir.startsWith(maps+"/") ? Array.from({length:20},(_,i)=>dir+"/Forest_Pass_Original_Day_"+i+".webp") : [];
      return {dirs,files};
    },
    text:()=>assert.fail(),read:()=>assert.fail()
  });
  const json=JSON.stringify(data);
  assert.equal(openCatalog(JSON.parse(json)).stats.variants,10000);
  assert.equal(listed,504);
  t.diagnostic("Folder listings to build: "+listed+", JSON bytes: "+Buffer.byteLength(json));
});
