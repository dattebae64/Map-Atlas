import {decodeName} from "./media-paths.mjs";

// The English keys are public Czepeku tags. Day is also inferred from filenames.
export const labels={
  abandoned:"Заброшенное",airship:"Дирижабль",alarm:"Тревога",altar:"Алтарь",arena:"Арена",ash:"Пепел",
  astral:"Астрал",aurora:"Северное сияние",autumn:"Осень",barricade:"Баррикада",beach:"Пляж",
  bioluminescent:"Биолюминесценция",black:"Чёрный",blood:"Кровь",blue:"Синий",blueprint:"Чертёж",
  bones:"Кости",brain:"Мозг",breached:"Пролом",bridge:"Мост",broken:"Сломанное",building:"Здание",
  camp:"Лагерь",canyon:"Каньон",cargo:"Груз",casino:"Казино",cavern:"Пещера",celestial:"Небесное",
  cellar:"Подвал",chasm:"Пропасть",clearing:"Поляна",cliff:"Утёс",clouds:"Облака",complex:"Комплекс",
  construction:"Стройка",coral:"Кораллы",corpse:"Труп",court:"Суд",courtyard:"Двор",crab:"Краб",
  crater:"Кратер",creature:"Существо",crypt:"Склеп",crystal:"Кристалл",dam:"Плотина",darkness:"Тьма",
  day:"День",desert:"Пустыня",destruction:"Разрушение",docks:"Причалы",dreamscape:"Мир снов",
  drought:"Засуха",drow:"Дроу","duck-vs-crab":"Утка и краб",dungeon:"Подземелье",dwarven:"Дварфы",
  egg:"Яйцо",eldritch:"Потустороннее",elevated:"Высота",elven:"Эльфы",empty:"Пустое",entrance:"Вход",
  erasing:"Стирание",excavation:"Раскопки",explosion:"Взрыв",eyes:"Глаза",farm:"Ферма",festivity:"Праздник",
  fey:"Феи",fire:"Огонь",fireflies:"Светлячки",fish:"Рыбы",flood:"Потоп",fog:"Туман",forest:"Лес",
  forge:"Кузница",fortification:"Крепость",frozen:"Лёд",fungi:"Грибы",garden:"Сад",goblin:"Гоблины",
  gold:"Золото",graveyard:"Кладбище",gray:"Серый",green:"Зелёный",hill:"Холм",hospital:"Больница",
  illumination:"Освещение",infernal:"Адское",infested:"Заражение","interior-exterior":"Внутри и снаружи",
  island:"Остров",jungle:"Джунгли",junk:"Хлам",laboratory:"Лаборатория",lair:"Логово",lava:"Лава",
  library:"Библиотека",lighthouse:"Маяк",lightning:"Молния",machinery:"Механизмы",magic:"Магия",
  market:"Рынок",maw:"Пасть",maze:"Лабиринт",meadow:"Луг",mecha:"Мех",meteorite:"Метеорит",
  military:"Военное",mill:"Мельница",mine:"Шахта",moon:"Луна",mountain:"Горы",museum:"Музей",
  natural:"Природа",neon:"Неон",nest:"Гнездо",night:"Ночь",nightclub:"Ночной клуб",oasis:"Оазис",
  ocean:"Океан",office:"Кабинет",oil:"Нефть",orange:"Оранжевый",organ:"Орган",oversized:"Гигантское",
  palace:"Дворец",people:"Люди",pink:"Розовый",pirate:"Пираты",planet:"Планета",plant:"Растения",
  platform:"Платформа",pollution:"Загрязнение",pool:"Бассейн",portal:"Портал",potion:"Зелье",prison:"Тюрьма",
  purple:"Фиолетовый",quarters:"Покои",railway:"Железная дорога",rain:"Дождь",rainbow:"Радуга",
  red:"Красный",river:"Река",road:"Дорога",robot:"Робот",rock:"Скала",rooftop:"Крыша",room:"Комната",
  ruin:"Руины",runes:"Руны",sand:"Песок",sandstorm:"Песчаная буря",school:"Школа",sewer:"Канализация",
  shadow:"Тень",shield:"Щит",ship:"Корабль",shop:"Магазин",shore:"Берег",shrine:"Святилище",
  sickness:"Болезнь",skull:"Череп",sky:"Небо",slime:"Слизь",smoke:"Дым",snow:"Снег",space:"Космос",
  spectral:"Призраки",spirits:"Духи",spring:"Весна","standing-stone":"Менгир",statue:"Статуя",
  steam:"Пар",sunrise:"Рассвет",sunset:"Закат",swamp:"Болото",tavern:"Таверна",technology:"Технологии",
  temple:"Храм",theater:"Театр",throne:"Трон",toxic:"Яд",tracks:"Следы",train:"Поезд",treasure:"Сокровища",
  tree:"Дерево",underwater:"Под водой",urban:"Город",vault:"Хранилище",vehicle:"Транспорт",village:"Деревня",
  volcano:"Вулкан",vortex:"Вихрь",wasteland:"Пустошь",water:"Вода",waterfall:"Водопад",weapon:"Оружие",
  webs:"Паутина",white:"Белый",workshop:"Мастерская",wreck:"Крушение"
};
const synonyms={snow:"зима зимний winter",forest:"роща лесной",ship:"судно",ocean:"море",
  urban:"городской",docks:"порт доки",fortification:"замок башня форт",palace:"замок",
  tavern:"трактир гостиница",ruin:"развалины",mountain:"гора",night:"ночной",tree:"деревья"};
const lower=s=>s.toLowerCase().replaceAll("ё","е");
const words=s=>lower(decodeName(s).replace(/([a-z])([A-Z])/g,"$1 $2")).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const key=s=>words(s).join("");
const groupKey=s=>key(decodeName(s)
  .replace(/^\s*cze[\s_-]*(?:(?:and|&|n)[\s_-]*)?peku/i,"")
  .replace(/^[\W_]*(?:(?:fantasy|vistas?|maps?|scenes?|battlemaps?|animated|foundry|vtt|pack|#?\d+)[\W_]+)*/i,"")
  .replace(/[\W_]+(?:vistas?|maps?|scenes?|animated|foundry|vtt)$/i,""));
const variantKey=s=>key(s.replace(/(?:[ _-](?:ungridded|gridless|animated|4k|hd))+$/i,""));
const times={night:"night",day:"day",winter:"snow",snow:"snow",rain:"rain",fog:"fog",autumn:"autumn",spring:"spring"};
const translated=new Map(Object.entries(labels).map(([tag,name])=>[lower(name),tag]));

export function tagLibrary(index,category,local) {
  const aliases=index?.aliases??{};
  const search=new Map();
  for(const [tag,name] of Object.entries(labels)) {
    const related=Object.keys(aliases).filter(k=>aliases[k].includes(tag));
    search.set(tag,lower([name,tag,synonyms[tag],...related].join(" ")));
  }
  function infer(title) {
    const tags=new Set();
    for(const word of words(title)) {
      if(Object.hasOwn(labels,word)) tags.add(word);
      else if(Object.hasOwn(times,word)) tags.add(times[word]);
      else if(Object.hasOwn(aliases,word)) for(const tag of aliases[word]) tags.add(tag);
      else if(translated.has(word)) tags.add(translated.get(word));
    }
    return [...tags];
  }
  function facet(name,tags) {
    const all=new Set(tags);
    for(const tag of inferTime(name)) all.add(tag);
    return {name,tags:[...all],text:lower([name,...[...all].map(t=>search.get(t)??t)].join(" "))};
  }
  const groups=index?.[category]??[];
  const byName=new Map(),owned=new Set();
  for(const row of groups) {
    for(const k of [key(row.title),key(row.slug)]) {
      if(byName.has(k) && byName.get(k)!==row) byName.set(k,null);
      else byName.set(k,row);
    }
  }
  function details(pack,options) {
    const row=pack.reference;
    const common=row && (row.tags.length || Object.values(row.variants).some(t=>t.length)) ? row.tags : infer(pack.title);
    const names=new Map(Object.keys(row?.variants??{}).map(name=>[variantKey(name),name]));
    const group=key(row?.title??pack.title);
    return options.map(v=>{
      const file=decodeName(v.path.split("/").at(-1)).replace(/\.[^.]+$/,"").replace(/^GL[_ -]/i,"");
      const candidates=[v.name,file,v.scene?.name??""].map(variantKey);
      let match;
      for(let k of candidates) {
        if(k.startsWith(group)) k=k.slice(group.length);
        match=names.get(k) ?? names.get(k.replace(/^\d+[ab]?/,""));
        if(match) break;
      }
      const extra=match ? row.variants[match] : infer(v.name);
      return facet(v.name,[...common,...extra,...(match ? inferTime(match) : [])]);
    });
  }
  function inferTime(name) {
    return words(name).filter(w=>Object.hasOwn(times,w)).map(w=>times[w]);
  }
  function catalogFacets(row) {
    const untagged=!row.tags.length && !Object.values(row.variants).some(t=>t.length);
    return Object.entries(row.variants).map(([name,tags])=>facet(name,
      untagged ? infer(row.title+" "+name) : [...row.tags,...tags]));
  }
  for(const pack of local) {
    const names=[pack.manifest?.id,pack.manifest?.name,pack.title,pack.root.split("/").at(-1)].filter(Boolean);
    const row=names.map(n=>byName.get(key(n))??byName.get(groupKey(n))).find(Boolean);
    if(row) owned.add(row);
    pack.reference=row;
    pack.facets=pack.hints?.length ? details(pack,pack.hints) : pack.images ? details(pack,pack.images.map(path=>({path,name:decodeName(path.split("/").at(-1))}))) :
      row ? catalogFacets(row) : [facet(pack.title,infer(pack.title))];
  }
  const missing=groups.filter(row=>!owned.has(row)).map(row=>({
    title:row.title,root:"czepeku:"+category+"/"+row.slug,reference:row,missing:true,facets:catalogFacets(row)
  }));
  return {packs:[...local,...missing].sort((a,b)=>a.title.localeCompare(b.title)),details,search};
}

export function matches(facet,tags,query="") {
  return tags.every(tag=>facet.tags.includes(tag)) && (!query || lower(query).split(/\s+/).every(w=>facet.text.includes(w)));
}

export function czeQuery(pack,query) {
  const title=lower([pack.title,pack.reference?.title].join(" "));
  return lower(query).split(/\s+/).filter(w=>!title.includes(w)).join(" ");
}

export function tagCounts(packs,selected) {
  const counts=new Map();
  for(const pack of packs) {
    const present=new Set();
    for(const v of pack.facets) if(matches(v,selected)) for(const tag of v.tags) present.add(tag);
    for(const tag of present) counts.set(tag,(counts.get(tag)??0)+1);
  }
  return counts;
}

// Map and scene slugs may coincide. Use the author's explicit links, keeping
// the two sections distinct and allowing navigation in both directions.
export function locationLinks(index,edges) {
  const rows=new Map(),links=new Map();
  for(const section of ["Maps","Scenes"]) {
    for(const {slug,title} of index[section]) rows.set(section+"/"+slug,{section,slug,title});
  }
  for(const [a,b] of edges) {
    if(!rows.has(a) || !rows.has(b) || a===b) continue;
    for(const [from,to] of [[a,b],[b,a]]) {
      if(!links.has(from)) links.set(from,new Set());
      links.get(from).add(rows.get(to));
    }
  }
  return (section,slug)=>[...(links.get(section+"/"+slug)??[])].sort((a,b)=>
    Number(b.section===section)-Number(a.section===section) || a.title.localeCompare(b.title));
}
