import {mapsRoot} from "./library-paths.mjs";
import {labels,matches,tagCounts,czeQuery} from "./czepeku.mjs";

export function tagControls({dialog,aside,node,button,changed}) {
  const panel=node("div","",aside);
  panel.className="cp-filters";
  panel.hidden=true;
  const scope=node("select","",panel);
  scope.setAttribute("aria-label","Коллекция Czepeku");
  for(const name of ["Мои наборы","Весь каталог","Нет локально"]) node("option",name,scope);
  const open=button("Теги",panel,show);
  const chips=node("div","",panel);
  chips.className="cp-tags";
  let library,section;
  const tags=[];
  const inScope=p=>scope.selectedIndex===1 || !!p.missing===(scope.selectedIndex===2);
  const scoped=()=>library.packs.filter(inScope).map(p=>p.vista && !scope.selectedIndex ?
    {...p,facets:p.facets.filter(f=>!f.missing)} : p);
  scope.onchange=()=>{tags.length=0;update();};
  function chip(parent,tag,action) {
    const b=button(labels[tag]??tag,parent,action);
    b.title=tag;
    b.setAttribute("aria-pressed",String(tags.includes(tag)));
    return b;
  }
  function draw() {
    chips.replaceChildren();
    for(const tag of tags) {
      const b=chip(chips,tag,()=>toggle(tag));
      b.textContent+=" ×";
      b.title="Снять тег · "+tag;
    }
    chips.hidden=!tags.length;
  }
  function update() {
    draw();
    changed();
  }
  function toggle(tag) {
    const i=tags.indexOf(tag);
    if(i===-1) tags.push(tag);
    else tags.splice(i,1);
    update();
  }
  function show() {
    const popup=node("dialog","",dialog);
    popup.className="cp-check cp-tag-picker";
    popup.setAttribute("aria-label","Теги Czepeku");
    node("h3","Теги Czepeku",popup);
    node("p","Числа показывают, в скольких наборах есть вариант со всеми выбранными тегами.",popup);
    const input=node("input","",popup);
    input.placeholder="Название тега · лес, forest, grove…";
    input.setAttribute("aria-label","Найти тег");
    const options=node("div","",popup);
    options.className="cp-tags cp-tag-options";
    const actions=node("div","",popup);
    actions.className="cp-variants";
    button("Сбросить теги",actions,()=>{tags.length=0;input.value="";update();render();});
    const done=button("Готово",actions,()=>popup.close());
    done.className="cp-primary";
    function render() {
      const counts=tagCounts(scoped(),tags);
      const query=input.value.toLowerCase().trim().replaceAll("ё","е");
      const keys=[...new Set([...tags,...counts.keys()])].filter(t=>library.search.get(t)?.includes(query))
        .sort((a,b)=>labels[a].localeCompare(labels[b],"ru"));
      options.replaceChildren();
      for(const tag of keys) {
        const b=chip(options,tag,()=>{
          toggle(tag);
          render();
          options.querySelector('[data-tag="'+tag+'"]')?.focus({preventScroll:true});
        });
        b.dataset.tag=tag;
        node("small",String(counts.get(tag)??0),b);
      }
      if(!keys.length) node("p","Нет совпадений. Попробуй другое слово или сними тег.",options);
      done.textContent=tags.length ? "Готово · "+tags.length : "Готово";
    }
    popup.onclose=()=>popup.remove();
    input.oninput=render;
    render();
    popup.showModal();
  }
  function init(next,category) {
    library=next;
    panel.hidden=!library;
    if(!library || category!==section) {
      tags.length=0;
      scope.selectedIndex=category!=="Vista" && library && library.packs.every(p=>p.missing) ? 1 : 0;
    }
    section=category;
    draw();
  }
  function reveal(pack) {
    if(!inScope(pack)) scope.selectedIndex=1;
    tags.length=0;
    draw();
  }
  function home(main) {
    const packs=scoped();
    const local=library.packs.filter(p=>!p.missing).length;
    const box=node("div","",main);
    box.className="cp-library";
    node("h3","Czepeku · "+section,box);
    node("p","В коллекции "+local+" · Нет локально "+(library.packs.length-local),box);
    const counts=tagCounts(packs,tags);
    const top=[...counts].filter(([t])=>!tags.includes(t)).sort((a,b)=>b[1]-a[1]).slice(0,20);
    if(top.length) {
      node("h4",tags.length ? "Уточнить подборку" : "Популярные теги",box);
      const items=node("div","",box);
      items.className="cp-tags";
      for(const [t,n] of top) node("small",String(n),chip(items,t,()=>toggle(t)));
      button("Все теги",box,show);
    }
    if(section==="Vista") {
      node("p","Vista объединяет панораму, боевые карты и сцены одной местности. Достаточно одного набора в Czepeku/Maps, Scenes или Vista. Папка для панорам — Data/"+mapsRoot+"/Czepeku/Vista/<название>/.",box);
      node("p","Выбери «Весь каталог», чтобы посмотреть все панорамы и точки на схеме.",box);
      return;
    }
    node("p","Выбери набор слева. Новые файлы добавляй в Data/"+mapsRoot+"/Czepeku/"+section+"/ и нажимай «Обновить».",box);
  }
  function renderTags(parent,list) {
    parent.replaceChildren();
    parent.className="cp-tags";
    for(const t of list) chip(parent,t,()=>toggle(t));
    parent.hidden=!list.length;
  }
  function catalogPage(main,pack,query) {
    node("p","Нет локально · Для предпросмотра и импорта добавь свой набор в Data/"+mapsRoot+"/Czepeku/"+section+"/ и нажми «Обновить».",main);
    const link=node("a","Открыть на сайте Czepeku ↗",main);
    link.href="https://www.czepeku.com/fantasy/"+section.toLowerCase()+"/"+encodeURIComponent(pack.reference.slug);
    link.target="_blank";
    link.rel="noopener noreferrer";
    const rows=pack.facets.filter(v=>matches(v,tags,czeQuery(pack,query)));
    node("h4","Подходящие варианты · "+rows.length+" из "+pack.facets.length,main);
    const variants=node("div","",main);
    variants.className="cp-catalog-rows";
    for(const v of rows) {
      node("strong",v.name,variants);
      renderTags(node("div","",variants),v.tags);
    }
  }
  return {tags,init,reveal,inScope,get showAll(){return scope.selectedIndex!==0;},home,catalogPage,renderTags,get library(){return library;}};
}
