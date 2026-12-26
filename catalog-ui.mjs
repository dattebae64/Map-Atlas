import {catalogName,catalogPath,buildCatalog,openCatalog,saveCatalog} from "./catalog-file.mjs";
import {faRoot} from "./fa.mjs";
import {mapsRoot} from "./library-paths.mjs";

export function catalogDialog({dialog,node,button,current,picker,json,list,text,read,done}) {
  const box=node("dialog","",dialog);
  box.className="cp-check cp-catalog";
  box.setAttribute("aria-label","Каталог карт");
  node("h3","Каталог карт",box);
  const summary=node("p","",box);
  function describe(snapshot) {
    if(!snapshot) { summary.textContent="Сейчас Atlas сканирует папки при открытии."; return; }
    const {packs,variants,unreadable}=snapshot.stats;
    summary.textContent=new Date(snapshot.created).toLocaleString("ru-RU")+" · наборов "+packs+
      " · вариантов "+variants+(snapshot.localFA ? " · локальных карт FA "+snapshot.localFA.size : "")+(unreadable ? " · только по названию "+unreadable : "");
  }
  describe(current);
  node("p","Сохрани список наборов и вариантов для быстрого запуска и поиска. В следующий раз Atlas прочитает Data/"+catalogPath+". После изменения коллекции пересобери каталог.",box);
  node("p","В файле будут названия и пути Czepeku и дополнительных годов Snowy, а также ID найденных локальных карт FA. Эти сведения видны всем, у кого есть доступ к файлу на сервере.",box);
  const status=node("p","",box);
  status.setAttribute("role","status");
  const actions=node("div","",box);
  actions.className="cp-variants";
  const build=button(current ? "Пересобрать каталог" : "Создать каталог",actions,run);
  build.className="cp-primary";
  const bypass=button("Сканировать без каталога",actions,()=>{next=null;box.close();});
  bypass.hidden=!current;
  const download=button("Скачать JSON",actions,()=>{
    const link=document.createElement("a");
    link.href=URL.createObjectURL(file);
    link.download=catalogName;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  });
  const stop=button("Остановить",actions,()=>{controller.abort();stop.disabled=true;});
  const close=button("Закрыть",actions,()=>box.close());
  let controller,next,file;
  stop.hidden=download.hidden=true;
  box.oncancel=e=>{if(controller) e.preventDefault();};
  box.onclose=()=>{box.remove();done(next);};
  box.showModal();

  async function run() {
    if(controller || !game.user.isGM) return;
    controller=new AbortController();
    close.disabled=build.disabled=bypass.disabled=download.hidden=true;
    stop.disabled=stop.hidden=false;
    const signal=controller.signal;
    try {
      const faRows=await json(faRoot+"/index.json");
      const data=await buildCatalog({list,text,read,signal,faRows,progress:message=>status.textContent=message});
      const snapshot=openCatalog(data);
      if(!snapshot.stats.packs && !snapshot.localFA?.size) throw Error("Нет локальных наборов для сохранения.");
      if(current && snapshot.stats.unreadable>current.stats.unreadable)
        throw Error("Часть компендиумов недоступна. Проверь подключение папки с ПК и права доступа.");
      file=new File([JSON.stringify(data)],catalogName,{type:"application/json"});
      describe(snapshot);
      stop.hidden=true;
      status.textContent="Сохранение каталога…";
      try {
        await saveCatalog(file,picker,json);
        status.textContent="Каталог сохранён · "+Math.ceil(file.size/1024)+" КБ. При следующем открытии он загрузится автоматически.";
      } catch {
        status.textContent="Запись на сервер не подтверждена. Скачай JSON и положи его в Data/"+mapsRoot+"/ под именем "+catalogName+". До закрытия Atlas каталог доступен в памяти.";
      }
      next=snapshot;
      download.hidden=false;
      build.hidden=true;
      close.textContent="Готово";
      close.focus();
    } catch(e) {
      status.textContent=(signal.aborted ? "Сканирование остановлено." : e.message)+" Файл не изменён.";
    } finally {
      controller=null;
      stop.hidden=true;
      close.disabled=build.disabled=bypass.disabled=false;
    }
  }
}
