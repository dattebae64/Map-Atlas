import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {locationLinks} from "../czepeku.mjs";
import {faReader,faLocalIds,faCatalog,moduleBadge} from "../fa-library.mjs";
import {faAsset} from "../fa.mjs";
import {buildCatalog,openCatalog} from "../catalog-file.mjs";
import {mediaReferences} from "../diagnostic-media.mjs";

const read=file=>JSON.parse(readFileSync(new URL("../"+file,import.meta.url)));
const index=read("scene-data/czepeku-tags.json"),edges=read("scene-data/czepeku-links.json");
const linked=locationLinks(index,edges);
test("Each Czepeku link resolves in both directions, including distinct Maps and Scenes with the same slug",()=>{
  assert.equal(edges.length,271);
  assert.equal(new Set(edges.map(e=>e.join("|"))).size,edges.length);
  for(const [a,b] of edges) {
    assert.notEqual(a,b);
    for(const [from,to] of [[a,b],[b,a]]) assert.ok(linked(...from.split("/")).some(r=>r.section+"/"+r.slug===to));
  }
  assert.deepEqual(linked("Maps","blacksmith-interior").map(r=>r.title),["Blacksmith Secret Grotto","Village Blacksmith"]);
  assert.deepEqual(linked("Maps","village-blacksmith").map(r=>r.slug),["blacksmith-interior","blacksmith-secret-grotto","village-blacksmith"]);
  assert.equal(linked("Scenes","village-blacksmith")[0].section,"Maps");
  assert.deepEqual(linked("Maps","unrelated"),[]);
});

function tree(files,visited=[]) {
  return async dir=>{
    visited.push(dir);
    const children=files.filter(path=>path.startsWith(dir+"/"));
    const slash=p=>p.indexOf("/",dir.length+1);
    return {files:children.filter(p=>slash(p)<0),dirs:[...new Set(children.filter(p=>slash(p)>0).map(p=>p.slice(0,slash(p))))]};
  };
}

const rows=read("FA/index.json");
const row=rows.find(p=>p.name==="Forest Town [35x35]");
const local=faAsset(row.preview);
const alt=local.replace(/\.webp$/,".png");
const moduleOnly=rows.find(p=>p.id!==row.id);
function mock() {
  const calls=[];
  const game={modules:new Map([["fa-battlemaps",{active:true}]]),
    packs:new Map([["fa-battlemaps.maps",{
      getIndex:async()=>[row,moduleOnly].map(p=>({_id:p.id,name:"Module "+p.name})),
      async getDocument(id){calls.push(id);return {toObject:()=>read("FA/catalog/"+id+".json")};}
    }]])};
  return {game,calls};
}

test("Local converted FA map wins over the installed module and uses only Atlas resources",async()=>{
  const {game,calls}=mock();
  const raw=read("FA/catalog/"+row.id+".json");
  const files=[...mediaReferences(raw).keys()].filter(s=>/^(fa_battlemaps|modules\/fa-battlemaps)\//.test(s))
    .map(s=>s===row.preview ? alt : faAsset(s));
  const visited=[],browse=tree(files,visited);
  const {packs}=await faCatalog(game,rows,{browse});
  const pack=packs.find(p=>p.id===row.id);
  assert.ok(pack.local && !moduleBadge(pack));
  assert.equal(pack.title,row.name);
  assert.deepEqual(packs.filter(moduleBadge).map(p=>p.id),[moduleOnly.id]);
  assert.ok(visited.length<10);
  const reader=faReader({browse,json:async p=>read(p.replace("modules/map-atlas/","")),downloadPath:"Other/FA"});
  const result=await reader(pack);
  assert.equal(result.preview,alt);
  assert.ok(result.local && !result.live);
  assert.deepEqual(calls,[]);
  assert.ok(visited.every(p=>p.startsWith("Atlas/Maps/FA/")));
  assert.ok([...result.verified].every(p=>p.startsWith("Atlas/Maps/FA/")));
  assert.ok(result.verified.size>1);
  assert.equal(result.missing.size,0);
  assert.ok(![...mediaReferences(result.data).keys()].some(p=>p.startsWith("modules/fa-battlemaps/") || p.startsWith("fa_battlemaps/")));
  await reader(packs.find(p=>p.id===moduleOnly.id));
  assert.deepEqual(calls,[moduleOnly.id]);
});

test("Installed FA maps are determined by their own file, not shared assets or ambiguous names",async()=>{
  const ambiguous=[alt,local.replace(/\.webp$/,".jpg"),"Atlas/Maps/FA/fa-battlemaps/images/Transparent.webp"];
  assert.equal((await faLocalIds(rows,tree(ambiguous))).size,0);
  const ids=await faLocalIds(rows,tree(rows.map(r=>faAsset(r.preview.replaceAll("//","/")))));
  assert.equal(ids.size,rows.length);
  assert.equal((await faLocalIds(rows,tree([]))).size,0);
});

test("Catalog stores FA IDs only, is compatible with older files and rechecks on selection",async()=>{
  const {game,calls}=mock();
  const saved=await buildCatalog({list:tree([alt]),signal:new AbortController().signal,faRows:rows});
  assert.deepEqual(saved.faLocalIds,[row.id]);
  assert.ok(!JSON.stringify(saved).includes("fa_battlemaps/"));
  const {localFA}=openCatalog(saved);
  const visited=[];
  const {packs}=await faCatalog(game,rows,{localIds:localFA,browse:tree([],visited)});
  assert.equal(visited.length,0);
  const pack=packs.find(p=>p.id===row.id);
  assert.ok(!moduleBadge(pack));
  const fromModule=await faReader({browse:tree([])})(pack);
  assert.ok(fromModule.live && !fromModule.local);
  assert.deepEqual(calls,[row.id]);
  const fromAtlas=await faReader({browse:tree([alt]),json:async()=>read("FA/catalog/"+row.id+".json")})({...pack,local:false});
  assert.ok(!fromAtlas.live && fromAtlas.local);
  assert.equal(fromAtlas.preview,alt);
  assert.deepEqual(calls,[row.id]);
  assert.throws(()=>openCatalog({...saved,faLocalIds:["../invalid"]}));
  delete saved.faLocalIds;
  assert.equal(openCatalog(saved).localFA,undefined);
});

test("All 291 locally installed FA templates open without loading a compendium document",async()=>{
  let reads=0;
  const compendium={getIndex:async()=>rows.map(r=>({_id:r.id,name:r.name})),getDocument:async()=>{
    reads++;
    throw Error("offline");
  }};
  const game={modules:new Map([["fa-battlemaps",{active:true}]]),packs:new Map([["fa-battlemaps.maps",compendium]])};
  const {packs}=await faCatalog(game,rows,{localIds:new Set(rows.map(r=>r.id))});
  for(const pack of packs) {
    const raw=read("FA/catalog/"+pack.id+".json");
    const paths=new Set([...mediaReferences(raw).keys(),pack.preview]);
    const files=[...paths].filter(p=>/^(?:fa_battlemaps|modules\/fa-battlemaps)\//.test(p))
      .map(p=>faAsset(p.replaceAll("//","/")));
    const visited=[];
    const reader=faReader({browse:tree(files,visited),json:async()=>raw});
    const result=await reader(pack);
    assert.ok(result.local && !result.live && !result.fallback,pack.title);
    assert.ok(result.verified.has(result.preview),pack.title);
    assert.ok(visited.every(p=>p.startsWith("Atlas/Maps/FA/")),pack.title);
    assert.equal(result.missing.size,0,pack.title);
  }
  assert.equal(reads,0);
});
