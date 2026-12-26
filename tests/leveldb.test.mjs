// Minimal immutable table with a literal Snappy block and a separate WAL.
import assert from 'node:assert/strict'
import {readLevelScenes} from '../leveldb.mjs'
import {relocate} from '../catalog.mjs'
import {reconcileMedia} from '../media-paths.mjs'
import {sceneData,variants} from '../data.mjs'
import {Buffer as B} from 'node:buffer'
const concat=(...v)=>B.concat(v.map(x=>typeof x==='number'?B.from([x]):B.from(x)))
const le=(v,n=4)=>{let b=B.alloc(n);b.writeUIntLE(v,0,n);return b}
function variable(n){return n<128?concat(n):concat(128+n%128,variable(n>>7))}
const slice=b=>concat(variable(b.length),b)
function crc(b){
 let x=-1
 for(let v of b){x^=v;for(let i=8;i;i--) x=x&1?(x>>>1)^0x82f63b78:x>>>1}
 x=~x;return le((((x>>>15)|(x<<17))+0xa282ead8)>>>0)
}
const log=b=>concat(crc(concat(1,b)),le(b.length,2),1,b)
const key='!scenes!A'
const batch=(...items)=>log(concat(le(3),le(0),le(items.length),...items.map(([k,o])=>o?concat(1,slice(k),slice(JSON.stringify(o))):concat(0,slice(k)))))
const block=(k,v)=>concat(0,variable(k.length),variable(v.length),k,v,le(0),le(1))
const row=block(concat(key,1,1,B.alloc(6)),'{"name":"old"}')
assert(row.length<60)
const compressed=concat(row.length,(row.length-1)*4,row)
const table=concat(compressed,1,crc(concat(compressed,1)))
const index=block('z',concat(0,compressed.length))
const sst=concat(table,index,0,crc(concat(index,0)),0,0,table.length,index.length,B.alloc(36),B.from('57fb808b247547db','hex'))
let db={'CURRENT':B.from('MANIFEST-000001\n'),'MANIFEST-000001':log(concat(2,3,7,0,2,variable(sst.length),0,0)),'000002.ldb':sst}
const read=async n=>{if(!db[n])throw Error(n);return db[n]}
const warnings=[]
const test=()=>readLevelScenes(read,Object.keys(db),true,m=>warnings.push(m))
assert.equal((await test())[0].name,'old')
assert.match(warnings[0],/000003.log/)
db['000003.log']=batch([key,{name:'new',walls:['B']}],['!scenes.walls!A.B',{door:1}])
assert.deepEqual(await test(),[{_id:'A',name:'new',walls:[{_id:'B',door:1}]}])
// A converted module can keep the author's binary database byte-for-byte.
// Exercise the same read -> relocate -> resolve -> import path as Atlas.
const pack={root:'Atlas/Maps/Czepeku/Maps/Mine',title:'Mine'}
const original='modules/czepeku-test'
db['000003.log']=batch([key,{name:'Day',levels:['L'],tiles:['T'],walls:['W']}],
  ['!scenes.levels!A.L',{background:{src:original+'/maps/Day.jpg'},foreground:{src:'/'+original+'/maps/Roof.png'}}],
  ['!scenes.tiles!A.T',{texture:{src:original+'/maps/Smoke.mp4'}}],
  ['!scenes.walls!A.W',{door:1}])
const snapshot=B.from(db['000003.log'])
const files=['Day.webp','Roof.webp','Smoke.webm'].map(name=>pack.root+'/maps/'+name)
const source=relocate(await test(),original,pack.root)
const resolved=await reconcileMedia(source,files,pack.root,async dir=>{
  assert.equal(dir,pack.root+'/maps')
  return {files}
})
const day=variants(resolved.scenes,resolved.files,pack.title).find(v=>v.path===files[0] && v.exact)
assert.ok(day)
const imported=sceneData(day,pack,{width:800,height:600})
assert.equal(imported.levels[0].background.src,files[0])
assert.equal(imported.levels[0].foreground.src,files[1])
assert.equal(imported.tiles[0].texture.src,files[2])
assert.equal(imported.walls[0].door,1)
assert.deepEqual(db['000003.log'],snapshot)
assert.equal((await test())[0].levels[0].background.src,original+'/maps/Day.jpg')

db['000003.log']=batch([key,null]);assert.deepEqual(await test(),[])
db['000003.log'][0]^=1;await assert.rejects(test,/контрольная сумма/)
assert.equal(warnings.length,1)
