// Minimal immutable table with a literal Snappy block and a separate WAL.
import assert from 'node:assert/strict'
import {readLevelScenes} from '../leveldb.mjs'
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
db['000003.log']=batch([key,null]);assert.deepEqual(await test(),[])
db['000003.log'][0]^=1;await assert.rejects(test,/контрольная сумма/)
assert.equal(warnings.length,1)
