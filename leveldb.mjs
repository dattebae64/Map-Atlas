// Read an immutable LevelDB pack. CURRENT and MANIFEST select the live tables;
// sequence numbers resolve overwrites and tombstones across those tables and WALs.
const utf8 = new TextDecoder();
function requireData(ok, message) {
  if (!ok) throw Error("LevelDB: " + message);
}
class Reader {
  constructor(bytes) { this.bytes = bytes; this.pos = 0; }
  get left() { return this.bytes.length - this.pos; }
  take(n) {
    requireData(Number.isSafeInteger(n) && n >= 0 && n <= this.left, "обрезанная запись");
    this.pos += n;
    return this.bytes.subarray(this.pos-n,this.pos);
  }
  byte() { return this.take(1)[0]; }
  integer(n) {
    return this.take(n).reduceRight((v,b) => v*256+b,0);
  }
  variable() {
    let result = 0;
    for (let shift=1; shift <= 2**49; shift*=128) {
      const b = this.byte();
      result += (b & 127)*shift;
      if (b < 128 && Number.isSafeInteger(result)) return result;
    }
    throw Error("LevelDB: слишком большое число");
  }
  slice() { return this.take(this.variable()); }
}
function join(parts) {
  const bytes = new Uint8Array(parts.reduce((size,p)=>size+p.length,0));
  let offset=0;
  for (const p of parts) { bytes.set(p,offset); offset+=p.length; }
  return bytes;
}
const crcTable = Uint32Array.from({length:256},(_,i)=>{
  let c=i;
  for(let bit=0;bit<8;bit++) c=(c>>>1)^((c&1)?0x82f63b78:0);
  return c;
});
function checksum(expected,parts) {
  let crc=0xffffffff;
  for(const part of parts) for(const byte of part) crc=crcTable[(crc^byte)&255]^(crc>>>8);
  crc=~crc;
  const masked=(((crc>>>15)|(crc<<17))+0xa282ead8)>>>0;
  requireData(masked===expected,"не совпадает контрольная сумма");
}
function* logRecords(bytes) {
  let fragments=null;
  for(let start=0;start<bytes.length;start+=32768) {
    const r=new Reader(bytes.subarray(start,start+32768));
    while(r.left>=7) {
      const crc=r.integer(4), length=r.integer(2), type=r.byte();
      if (!type && !length && !crc) break;
      const data=r.take(length);
      checksum(crc,[[type],data]);
      if(type===1 && !fragments) yield data;
      else if(type===2 && !fragments) fragments=[data];
      else if(type===3 && fragments) fragments.push(data);
      else if(type===4 && fragments) { fragments.push(data); yield join(fragments); fragments=null; }
      else throw Error("LevelDB: повреждён журнал");
    }
  }
  requireData(!fragments,"неполная запись журнала");
}
function manifest(bytes) {
  const tables=new Map();
  let log=0, previous=0;
  for(const record of logRecords(bytes)) {
    const r=new Reader(record);
    while(r.left) {
      switch(r.variable()) {
        case 1: r.slice(); break; // comparator
        case 2: log=r.variable(); break;
        case 3: case 4: r.variable(); break; // next file / last sequence
        case 5: r.variable(); r.slice(); break; // compaction cursor
        case 6: r.variable(); tables.delete(r.variable()); break;
        case 7: {
          r.variable();
          const id=r.variable();
          tables.set(id,r.variable());
          r.slice(); r.slice(); break;
        }
        case 9: previous=r.variable(); break;
        default: throw Error("LevelDB: неизвестная версия MANIFEST");
      }
    }
  }
  return {tables,log,previous};
}
function unsnappy(bytes) {
  const r=new Reader(bytes), size=r.variable();
  requireData(size<=128*1024*1024,"слишком большой блок");
  const out=new Uint8Array(size);
  let pos=0;
  while(r.left) {
    const tag=r.byte(), type=tag&3, value=tag>>>2;
    if(!type) {
      const n=1+(value<60 ? value : r.integer(value-59));
      requireData(pos+n<=size,"неверная длина литерала");
      out.set(r.take(n),pos); pos+=n;
    } else {
      const n=type===1 ? 4+(value&7) : 1+value;
      const offset=type===1 ? ((tag&224)<<3)+r.byte() : r.integer(type===2 ? 2 : 4);
      requireData(offset>0 && offset<=pos && pos+n<=size,"неверная ссылка Snappy");
      for(let i=0;i<n;i++,pos++) out[pos]=out[pos-offset];
    }
  }
  requireData(pos===size,"неполный блок Snappy");
  return out;
}
function tableBlock(bytes,handle) {
  const offset=handle.variable(), size=handle.variable();
  requireData(offset+size+5<=bytes.length,"блок вне таблицы");
  const data=bytes.subarray(offset,offset+size);
  const trailer=new Reader(bytes.subarray(offset+size));
  const type=trailer.byte();
  checksum(trailer.integer(4),[data,[type]]);
  if(type===0) return data;
  if(type===1) return unsnappy(data);
  throw Error("LevelDB: неподдерживаемое сжатие "+type);
}
function* entries(bytes) {
  const restarts=new Reader(bytes.subarray(-4)).integer(4);
  const end=bytes.length-4*(1+restarts);
  requireData(end>=0,"неверный индекс блока");
  const r=new Reader(bytes.subarray(0,end));
  let key=new Uint8Array();
  while(r.left) {
    const shared=r.variable(), suffix=r.variable(), size=r.variable();
    requireData(shared<=key.length,"неверный префикс ключа");
    key=join([key.subarray(0,shared),r.take(suffix)]);
    yield [key,r.take(size)];
  }
}
function readTable(bytes,save) {
  const footer=new Reader(bytes.subarray(-48));
  requireData(Array.from(bytes.subarray(-8)).join() === "87,251,128,139,36,117,71,219","неизвестный формат таблицы");
  footer.variable(); footer.variable(); // skip meta-index handle
  for(const [,handle] of entries(tableBlock(bytes,footer))) {
    for(const [key,value] of entries(tableBlock(bytes,new Reader(handle)))) {
      requireData(key.length>=8,"повреждён ключ");
      const trailer=new Reader(key.subarray(-8));
      const type=trailer.byte(), sequence=trailer.integer(7);
      save(key.subarray(0,-8),sequence,type,value);
    }
  }
}
function readJournal(bytes,save) {
  for(const record of logRecords(bytes)) {
    const r=new Reader(record);
    const sequence=r.integer(8), count=r.integer(4);
    for(let i=0;i<count;i++) {
      const type=r.byte(), key=r.slice();
      save(key,sequence+i,type,type ? r.slice() : null);
    }
    requireData(!r.left,"лишние данные журнала");
  }
}
function documents(rows) {
  function expand(collection,ids) {
    const key="!"+collection.join(".")+"!"+ids.join(".");
    const record=rows.get(key);
    requireData(record?.data,"отсутствует вложенный документ "+key);
    const obj=JSON.parse(utf8.decode(record.data));
    obj._id ??= ids.at(-1);
    for(const [field,values] of Object.entries(obj)) {
      if(!Array.isArray(values) || !values.some(v=>typeof v==="string")) continue;
      const nested=[...collection,field];
      const prefix="!"+nested.join(".")+"!"+ids.join(".")+".";
      if(!values.some(v=>rows.has(prefix+v)) && !(collection.length===1 && embedded.has(field))) continue;
      obj[field]=values.map(v=>typeof v==="string" ? expand(nested,[...ids,v]) : v);
    }
    return obj;
  }
  const embedded=new Set(["walls","lights","tiles","tokens","sounds","notes","drawings","templates","regions","levels","behaviors","effects"]);
  const scenes=[];
  for(const [key,row] of rows) if(row.data && key.startsWith("!scenes!") && !key.slice(8).includes(".")) {
    scenes.push(expand(["scenes"],[key.slice(8)]));
  }
  return scenes;
}
export async function readLevelScenes(read, listedNames=[], completeListing=false, warn=console.warn) {
  const name=utf8.decode(await read("CURRENT")).trim();
  requireData(/^MANIFEST-\d+$/.test(name),"некорректный файл CURRENT");
  const {tables,log,previous}=manifest(await read(name));
  const rows=new Map();
  function save(rawKey,sequence,type,value) {
    requireData(type===0 || type===1,"неизвестный тип записи");
    const key=utf8.decode(rawKey);
    if(!key.startsWith("!scenes")) return;
    if((rows.get(key)?.sequence ?? -1)<=sequence) rows.set(key,{sequence,data:type ? value : null});
  }
  const number=id=>String(id).padStart(6,"0");
  for(const [id,size] of tables) {
    const stem=number(id);
    let data;
    try {data=await read(stem+".ldb");}
    catch(e) {try {data=await read(stem+".sst");} catch {throw e;}}
    requireData(data.length===size,"таблица "+stem+" имеет неверный размер");
    readTable(data,save);
  }
  // A local directory snapshot is complete. A server listing may hide journal files.
  const logs=new Set(completeListing ? [] : [previous,log].filter(Boolean));
  for(const file of listedNames) if(/^\d+\.log$/.test(file) && (parseInt(file,10)>=log || parseInt(file,10)===previous)) logs.add(parseInt(file,10));
  if(completeListing) for(const id of new Set([previous,log])) {
    if(id && !logs.has(id)) warn("LevelDB: нет журнала "+number(id)+".log. Снимок может быть неполным.");
  }
  for(const id of logs) readJournal(await read(number(id)+".log"),save);
  return documents(rows);
}
