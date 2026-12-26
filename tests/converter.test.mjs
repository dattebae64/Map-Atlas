import test from "node:test";
import assert from "node:assert/strict";
import {mediaLinks,outputName,dataPath,rewriteFile} from "../converter-paths.mjs";
import {worldChanges} from "../converter-files.mjs";
import {reconcileMedia,converted} from "../media-paths.mjs";
import {discoverLibrary} from "../catalog.mjs";

const base="Atlas/Maps";
const pack="Czepeku/Maps/Pack";
const path=pack+"/maps/Лес Day.png";
const full=base+"/"+path;
const movie=pack+"/maps/Лес Day.mp4";
const alias="modules/test/maps/Лес Day.png";
const options={route:"/vtt/",packages:new Map([[base+"/"+pack,"test"]])};
const replace=mediaLinks(base,[path,movie,"FA/fa_battlemaps/Maps/A.jpg","FA/fa-battlemaps/images/B.bmp"],options);

test("conversion changes only known complete paths, preserving query, fragment and URI encoding",()=>{
  assert.equal(outputName("a.JPEG"),"a.webp");
  assert.equal(outputName("b.MOV"),"b.webm");
  for(const name of ["x.gif","x.webp","x.webm","x.wav","x.mp4.txt"]) assert.equal(outputName(name),null);
  assert.equal(dataPath("Data\\Atlas\\Maps\\"),base);
  for(const prefix of ["","/","/vtt/"]) {
    for(const src of [full,encodeURI(full)]) {
      const value=prefix+src+"?v=1#view";
      assert.equal(replace(value),value.replace(".png",".webp"));
    }
  }
  for(const value of ["https://cdn.invalid/"+full,"//server/"+full,"unrelated/"+full,alias,"Лес Day.png",
    full.replace("maps/","maps%2F"),full.replace("maps/","%2e%2e/"),full+".tmp","notes "+full,full.replace("Day","Night")])
    assert.equal(replace(value),value);
  assert.equal(replace(full.replaceAll("/","\\")),full.replaceAll("/","\\").replace(".png",".webp"));
  const html='<img src="'+full+'"><video src="/vtt/'+base+'/'+movie+'"></video>';
  assert.equal(replace(html),html.replace(".png",".webp").replace(".mp4",".webm"));
  assert.equal(replace("play('"+full+"')"),"play('"+full.replace(".png",".webp")+"')");
  for(const bad of ["../Maps","/","X:/atlas","Maps//bad","https://cdn"]) assert.throws(()=>dataPath(bad));
  for(const bad of ["../img.png","a.jpg/../../file.jpg","x.webp","/root.png","A\\B.png"]) assert.throws(()=>mediaLinks(base,[bad]));
});

test("relative package links, CSS, HTML, and FA aliases have a bounded scope",()=>{
  const dir=base+"/"+pack+"/packs";
  for(const value of [alias,"../maps/Лес Day.png","maps/Лес Day.png"]) {
    assert.equal(replace(value,dir),value.replace(".png",".webp"));
    assert.equal(replace(value,base+"/other"),value);
  }
  assert.equal(replace("fa_battlemaps/Maps/A.jpg",base+"/FA"),"fa_battlemaps/Maps/A.webp");
  assert.equal(replace("modules/fa-battlemaps/images/B.bmp",base+"/FA"),"modules/fa-battlemaps/images/B.webp");
  const css=".tile {background: url('../maps/Лес Day.png')}";
  assert.equal(rewriteFile(pack+"/styles/v.css",css,base,replace),css.replace(".png",".webp"));
  assert.equal(rewriteFile(pack+"/a.html",'<img src="'+alias+'">',base,replace),'<img src="'+alias.replace(".png",".webp")+'">');
});

test("preserves JSON keys, labels, large integers, UTF-8 BOM, CRLF and nested NeDB records",()=>{
  const text='\uFEFF{ "name": "'+full+'", "'+full+'": 1234567890123456789, "texture":{"src":"'+alias+'"} }\r\n';
  const expected=text.replace(alias,alias.replace(".png",".webp"));
  assert.equal(rewriteFile(pack+"/scene.json",text,base,replace),expected);
  const records=text.slice(1)+'{"_id":"a","img":"'+full+'"}\r\n';
  const expectedRecords=expected.slice(1)+'{"_id":"a","img":"'+full.replace(".png",".webp")+'"}\r\n';
  assert.equal(rewriteFile(pack+"/packs/x.db",records,base,replace),expectedRecords);
  const index=JSON.stringify({format:1,packs:{db:{text:records}}});
  assert.equal(JSON.parse(rewriteFile(pack+"/map-atlas-scene-index.json",index,base,replace)).packs.db.text,expectedRecords);
  assert.throws(()=>rewriteFile("bad.json",'{"img":"'+full+'"',base,replace));
});

test("catalog filename-only rows are scoped by their pack roots",()=>{
  const row={root:base+"/"+pack,variants:[["name","Лес%20Day.png","label"]]};
  const data={format:"map-atlas-catalog/1",sections:{Maps:[row,{root:row.root+"/maps",images:["Лес Day.mp4"]},
    {root:row.root+"2",images:["Лес Day.png"]}]},snowy:[]};
  const result=JSON.parse(rewriteFile("map-atlas-catalog.json",JSON.stringify(data),base,replace));
  assert.equal(result.sections.Maps[0].variants[0][1],"Лес%20Day.webp");
  assert.equal(result.sections.Maps[1].images[0],"Лес Day.webm");
  assert.equal(result.sections.Maps[2].images[0],"Лес Day.png");
});

test("repeatable conversion report updates only this world's matching scenes and embedded paths",async()=>{
  const scene={flags:{test:{media:full}},tiles:[{_id:"t",texture:{src:base+"/"+movie}}]};
  const world={user:{isGM:true},scenes:[{constructor:{metadata:{embedded:{Tile:"tiles"}}},toObject:()=>structuredClone(scene),
    async updateEmbeddedDocuments(type,updates) {assert.equal(type,"Tile");return scene.tiles=updates;},
    async update(patch) {return Object.assign(scene,patch);}}]};
  const report={format:"vtt-media-converter/1",base,files:[path,movie]};
  await assert.rejects(worldChanges(world,report,"",()=>false),/отменено/);
  assert.equal(await worldChanges(world,report),1);
  assert.equal(scene.flags.test.media,full.replace(".png",".webp"));
  assert.equal(scene.tiles[0].texture.src,base+"/"+movie.replace(".mp4",".webm"));
  assert.equal(await worldChanges(world,report),0);
  world.user.isGM=false;
  await assert.rejects(worldChanges(world,report),/ведущего/);
  await assert.rejects(worldChanges(world,{...report,format:"other"}));
});

test("read-only binary pack resolution separates video and image conversions and skips backups",async()=>{
  const old=base+"/layer";
  const list=async()=>({files:[old+".webm",old+".webp"]});
  const result=await reconcileMedia([{img:old+".jpg",texture:{src:old+".mp4"}}],[],base,list);
  assert.deepEqual(result.scenes,[{img:old+".webp",texture:{src:old+".webm"}}]);
  assert.ok(converted(old+".mov",old+".webm"));
  assert.ok(!converted(old+".png",old+".webm"));
  const seen=[];
  await discoverLibrary({root:base,name:"Czepeku"},"Maps",async dir=>{
    seen.push(dir);return {files:[],dirs:[dir+"/_vtt-converter-backup"]};
  });
  assert.equal(seen.length,1);
});
