import {videoFile} from "./data.mjs";
import {preferred,importVista} from "./vista.mjs";
import {enableViewer} from "./viewer.mjs";

export async function showVista({dialog,main,heading,status,row,showAll,node,button,route,active,
  read,probe,lock,releaseVideos,matchPoint,refreshCanvas}) {
  const {vista,points,overview}=row;
  const local=points.filter(p=>p.targets.length);
  const visible=showAll ? points : local;
  const body=node("div","",main);
  body.className="cp-vista";
  const controls=node("div","",body);
  controls.className="cp-vista-controls";
  const stats=node("span","Точек в коллекции · "+local.length+" из "+points.length,controls);
  const linked=new Set(row.jobs.filter(j=>j.via).map(j=>j.slug));
  if(linked.size) node("span","Связанных карт · "+linked.size,controls);
  const link=node("a","Czepeku ↗",controls);
  link.href="https://www.czepeku.com/fantasy/vistas/"+vista.slug;
  link.target="_blank";
  link.rel="noopener noreferrer";
  const board=node("div","",body);
  board.className="cp-vista-board";
  const backdrop=node("div","",board);
  const hint=node("p","",body);
  const choose=node("div","",body);
  choose.className="cp-vista-choose";
  const directory=node("div","",choose);
  directory.className="cp-vista-list";
  const detail=node("div","",choose);
  detail.className="cp-vista-detail";
  const report=node("div","",main);
  const markers=new Map();
  let cover,controller;
  status.textContent="";
  const start=button("Полный импорт",heading,run);
  start.className="cp-primary";
  start.hidden=row.missing;
  start.title="Создать папку Vista и добавить все доступные варианты панорамы, карт и сцен";
  const stop=button("Остановить",heading,()=>{controller.abort();stop.disabled=true;});
  stop.hidden=true;

  async function run() {
    if(!active() || controller || !game.user.isGM || row.missing) return;
    controller=new AbortController();
    lock(true);
    body.inert=true;
    stop.hidden=stop.disabled=false;
    start.hidden=true;
    report.replaceChildren();
    try {
      const result=await importVista(row,{world:game,Folder:CONFIG.Folder.documentClass,Scene:CONFIG.Scene.documentClass,
        read,probe,cover,progress:text=>status.textContent=text,signal:controller.signal});
      const {created,existing,unavailable,errors}=result;
      const message=(controller.signal.aborted ? "Остановлено" : "Готово")+" · добавлено "+created+
        " · уже в мире "+existing+(unavailable ? " · недоступно "+unavailable : "")+
        (errors.length ? " · ошибок "+errors.length : "");
      status.textContent=message;
      if(errors.length) {
        const details=node("details","",report);
        node("summary","Пропущенные наборы и сцены · "+errors.length,details);
        for(const text of errors) node("p",text,details);
      }
      ui.notifications.info(message);
      if(created) refreshCanvas();
    } catch(e) { status.textContent="Не удалось завершить импорт Vista · "+e.message; }
    finally {
      controller=null;
      lock(false);
      body.inert=false;
      start.hidden=false;
      stop.hidden=true;
    }
  }

  // Previews retain just labels and paths, never the full scene documents.
  async function choices(jobs,current) {
    const entries=[];
    for(const job of jobs) {
      if(!current()) return [];
      try {
        for(const {path,name} of await read(job.pack)) entries.push({job,path,name});
      } catch { /* An unreadable pack should not hide the rest of the location. */ }
    }
    return entries;
  }
  function preview(box,entry,failed) {
    releaseVideos(box);
    box.replaceChildren();
    const video=videoFile.test(entry.path);
    const media=node(video ? "video" : "img","",box);
    media.className="cp-preview";
    if(video) { media.controls=true; media.muted=true; media.loop=true; }
    else media.alt=entry.job.title+" · "+entry.name;
    const viewer=enableViewer(dialog,box,media,video);
    media.onerror=()=>{
      if(!active() || !media.isConnected || !media.hasAttribute("src")) return;
      viewer.close();
      box.replaceChildren();
      failed();
    };
    media.src=route(entry.path);
  }
  function selector(parent,label,entries,selected,change,point) {
    const select=node("select","",parent);
    select.setAttribute("aria-label",label);
    for(const e of entries) {
      const prefix=e.job.via?.includes(point?.map) ? e.job.title : e.job.section;
      node("option",(prefix==="Vista" ? "" : prefix+" · ")+e.name,select);
    }
    select.selectedIndex=entries.indexOf(selected);
    select.onchange=()=>change(entries[select.selectedIndex]);
    return select;
  }
  async function visit(point) {
    if(!active() || controller) return;
    for(const [p,{item,pin}] of markers) {
      item.setAttribute("aria-pressed",String(p===point));
      pin.setAttribute("aria-pressed",String(p===point));
    }
    const {item}=markers.get(point);
    directory.scrollTop=item.offsetTop-(directory.clientHeight-item.offsetHeight)/2;
    releaseVideos(detail);
    detail.replaceChildren();
    node("strong",point.title,detail);
    if(!point.targets.length) {
      node("p","Нет локально · "+point.variant,detail);
      return;
    }
    const loading=node("p","Чтение вариантов…",detail);
    const current=()=>active() && detail.contains(loading);
    const entries=await choices(point.targets,current);
    if(!current()) return;
    if(!entries.length) { loading.textContent="Нет доступных файлов. Проверь распаковку набора."; return; }
    loading.remove();
    const direct=entries.filter(e=>!e.job.via?.includes(point.map));
    const first=preferred(direct.length ? direct : entries,point.variant);
    const show=e=>preview(frame,e,()=>node("p","Файл недоступен. Выбери другой вариант.",frame));
    selector(detail,"Карта или сцена",entries,first,show,point);
    const frame=node("div","",detail);
    show(first);
  }
  for(const p of visible) {
    const label=p.title+(!p.generic && points.some(other=>other!==p && other.map===p.map) ? " · "+p.variant : "");
    const item=button("",directory,()=>visit(p));
    node("span",String(p.number).padStart(2,"0"),item);
    const info=node("div",label,item);
    node("small",[...new Set(p.targets.map(j=>j.section))].join("  /  ") || "Нет локально",info);
    const pin=button(String(p.number),board,()=>visit(p));
    pin.className="cp-vista-pin";
    pin.style.left=p.x+"%";
    pin.style.top=p.y+"%";
    pin.title=label;
    pin.setAttribute("aria-label",p.number+" · "+label);
    item.classList.toggle("cp-absent",!p.targets.length);
    pin.classList.toggle("cp-absent",!p.targets.length);
    markers.set(p,{item,pin});
  }
  if(visible.length) visit(visible.find(matchPoint) ?? visible[0]);
  else {
    choose.hidden=true;
    node("p","Метки появятся, когда добавишь связанные наборы в Czepeku/Maps или Czepeku/Scenes.",body);
  }

  function schematic() {
    board.classList.add("cp-schematic");
    hint.hidden=false;
    hint.textContent="Схема точек · Для панорамы добавь свои файлы в Data/Atlas/Maps/Czepeku/Vista/"+row.title+
      "/ или подключи соответствующий набор Scenes.";
  }
  if(!overview.length) { schematic(); return; }
  hint.hidden=true;
  const covers=await choices(overview,active);
  if(!active()) return;
  if(!covers.length) { schematic(); return; }
  function display(entry) {
    cover=entry;
    board.classList.remove("cp-schematic");
    hint.hidden=true;
    preview(backdrop,entry,schematic);
  }
  cover=preferred(covers,"Original Day");
  const select=selector(controls,"Вариант панорамы",covers,cover,display);
  stats.after(select);
  display(cover);
}
