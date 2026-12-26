import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {tagLibrary,labels,matches,tagCounts,czeQuery} from "../czepeku.mjs";
import {faReader,faCatalog,faLayers,faLayerRepairs,inspectFaLayers,faDownloadPath,nativeImport} from "../fa-library.mjs";
import {faAsset,prepareFaScene} from "../fa.mjs";
import {variants} from "../data.mjs";
import {diagnose} from "../diagnostics.mjs";

const read=file=>JSON.parse(readFileSync(new URL("../"+file,import.meta.url)));
const index=read("scene-data/czepeku-tags.json");

test("Czepeku: metadata only, localized tags and unique numbered module matches in both sections",()=>{
  for(const category of ["Maps","Scenes"]) {
    const rows=index[category];
    const local=rows.map(({slug},i)=>({root:"modules/test/"+i,title:"Мой набор",manifest:{id:"czepeku-"+i+"-"+slug}}));
    const library=tagLibrary(index,category,local);
    assert.ok(rows.length>200);
    assert.equal(library.packs.length,rows.length);
    for(const [i,p] of local.entries()) {
      assert.equal(p.reference,rows[i]);
      assert.match(p.reference.slug,/^[a-z0-9-]+$/i);
      assert.ok(p.facets.length>0);
      for(const f of p.facets) for(const t of f.tags) assert.ok(labels[t],t);
    }
    assert.doesNotMatch(JSON.stringify(rows),/https?:|\.webp|\.jpg/i);
  }
});

test("Czepeku: selected tags must coexist on a single local variant, including synonyms",()=>{
  const pack={title:"Forest Pass",root:"p",images:["p/ForestPass_Winter.jpg","p/ForestPass_Picnic_Night.jpg"]};
  const {packs,details}=tagLibrary(index,"Maps",[pack]);
  assert.equal(packs.length,index.Maps.length);
  assert.equal(packs.filter(p=>!p.missing).length,1);
  assert.equal(pack.facets.length,2);
  assert.ok(matches(pack.facets[0],["forest","snow"],czeQuery(pack,"Pass роща зима")));
  assert.ok(matches(pack.facets[1],["night","camp"],"grove"));
  assert.equal(tagCounts([pack],["forest"]).get("forest"),1);
  assert.equal(tagCounts([pack],["snow"]).has("night"),false);
  assert.equal(tagCounts([pack],[]).has("fog"),false);
  const local=details(pack,[{path:"p/GL_ForestPass_Picnic_Night.webp",name:"Night"}]);
  assert.ok(matches(local[0],["camp","forest","night"]));
});

test("Czepeku: authored Kraken paths and renamed local files without a catalog",()=>{
  const pack={title:"67 - Beached Kraken",root:"p"};
  const library=tagLibrary(index,"Maps",[pack]);
  const options=variants(read("scene-data/czepeku-67-beached-kraken-1.0.2.json"),[],pack.title);
  assert.equal(pack.reference.slug,"beached-kraken");
  assert.ok(library.details(pack,options).some(f=>matches(f,["beach","blood"])));
  const other={title:"Winter Grove",root:"x",images:["x/Fog.webp"]};
  tagLibrary(null,"Maps",[other]);
  assert.ok(matches(other.facets[0],["snow","fog"]));
});

const path="fa_battlemaps/Maps/demo/";
const raw={_id:"FA01",name:"Wood",initialLevel:"L",width:100,height:100,
  levels:[{_id:"L",background:{src:path+"bg.webp"},foreground:{src:path+"FG%20.webp"}}],
  tiles:[{_id:"T",texture:{src:path+"Tree.webp"},alpha:1,elevation:20,occlusion:{alpha:0,modes:[1]}}]};
const row={id:raw._id,name:raw.name,preview:path+"bg.webp"};
const compendium={
  async getIndex(){return [raw,{_id:"FA02",name:"Other"}];},
  async getDocument(){return {toObject:()=>structuredClone(raw)};}
};
const game={modules:new Map([["fa-battlemaps",{active:true}]]),packs:new Map([["fa-battlemaps.maps",compendium]]),
  settings:{get:()=>"/Custom/FA/"}};
const files=["Custom/FA/Maps/demo/bg.webp","Custom/FA/Maps/demo/FG.webp",faAsset(path+"Tree.png")];
const browse=async dir=>({files:files.filter(p=>p.startsWith(dir+"/"))});
const reader=faReader({browse,json:async()=>raw,downloadPath:faDownloadPath(game)});
test("FA: merges by ID, reads installed pack lazily, combines real paths per asset",async()=>{
  const {packs,errors}=await faCatalog(game,[row]);
  assert.deepEqual(errors,[]);
  assert.equal(packs.length,2);
  const result=await reader(packs.find(p=>p.id==="FA01"));
  assert.ok(result.live);
  assert.equal(result.preview,files[0]);
  assert.equal(result.data.levels[0].foreground.src,files[1]);
  assert.equal(result.data.tiles[0].texture.src,files[2]);
  assert.deepEqual(result.data.tiles[0].occlusion,raw.tiles[0].occlusion);
  assert.equal(raw.tiles[0].texture.src,path+"Tree.webp");
  assert.equal(faLayers(result.data).length,2);
  assert.equal(faDownloadPath({settings:{get:()=>"../other"}}),"fa_battlemaps");
  const imported={_stats:{compendiumSource:"Compendium.fa-battlemaps.maps.Scene.FA01"}};
  assert.equal(nativeImport([imported],"FA01"),imported);
  assert.equal(nativeImport([{_id:"FA01",name:raw.name}],"FA01"),undefined);
});

test("FA: old import repairs contain only verified layer paths and respect manual edits",async()=>{
  const {packs}=await faCatalog(game,[row]);
  const result=await reader(packs.find(p=>p.id===raw._id));
  const old=prepareFaScene(raw,raw._id);
  assert.deepEqual(faLayerRepairs(old,result),{
    levels:[{_id:"L","foreground.src":files[1]}],tiles:[{_id:"T","texture.src":files[2]}]
  });
  old.levels[0].foreground.src="worlds/private/edited.webp";
  old.tiles[0].texture.src="worlds/private/tree.png";
  assert.deepEqual(faLayerRepairs(old,result),{tiles:[],levels:[]});
  const noFiles=faReader({browse:async()=>({files:[faAsset(path+"Tree.jpg"),faAsset(path+"Tree.png")]}),json:async()=>raw});
  const ambiguous=await noFiles(packs.find(p=>p.id===raw._id));
  assert.equal(ambiguous.verified.size,0);
  assert.deepEqual(faLayerRepairs(prepareFaScene(raw,raw._id),ambiguous),{levels:[],tiles:[]});
});

test("FA: unavailable module and unreadable documents fall back to the bundled catalog",async()=>{
  const inactive=await faCatalog({modules:new Map()},[row]);
  const [pack]=inactive.packs;
  assert.equal(pack.compendium,undefined);
  assert.equal((await reader(pack)).data.tiles[0].texture.src,files[2]);
  const broken=await faCatalog({...game,packs:new Map()},[row]);
  assert.equal(broken.errors.length,1);
  assert.equal(broken.packs.length,1);
  const source=await reader({...pack,compendium:{getDocument:async()=>null}});
  assert.equal(source.fallback,true);
  assert.equal(source.data.levels[0].foreground.src,files[1]);
});

test("FA: diagnostics use the resolved paths and report obsolete world layers without writing",async()=>{
  const {packs}=await faCatalog(game,[row]);
  const old=prepareFaScene(raw,raw._id);
  old._id="myScene";
  const paths=[];
  const report=await diagnose({packs:packs.filter(p=>p.id===raw._id),scanErrors:[],info:{author:"FA"},readFa:reader,
    progress(){},world:[{...old,toObject:()=>structuredClone(old)}],signal:new AbortController().signal,
    probe:async p=>{paths.push(p);return {};}});
  assert.equal(report.summary.errors,0);
  assert.equal(report.scenes[0].faSource,"module");
  assert.ok(report.scenes[0].issues.some(i=>i.code==="fa_layer_path"));
  assert.equal(report.scenes[0].faLayers[1].file,"Tree.png");
  assert.deepEqual(new Set(paths),new Set(files));
  assert.ok(!JSON.stringify(report).includes("Custom/"));
});

test("FA: single-scene check distinguishes deleted foreground, transparent trees and unreadable files",async()=>{
  const edited=structuredClone(raw);
  delete edited.levels[0].foreground;
  edited.tiles[0].alpha=0;
  edited.tiles[0].texture.src="worlds/test/OasisTrees.webp";
  const report=await inspectFaLayers(raw,edited,async()=>({error:"http_404"}));
  assert.equal(report.absent,1);
  assert.equal(report.hidden,1);
  assert.equal(report.occlusion,1);
  assert.equal(report.failed.get("worlds/test/OasisTrees.webp"),"http_404");
});
