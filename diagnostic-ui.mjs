import {diagnose} from "./diagnostics.mjs";

function element(parent,tag,text) {
  const item=document.createElement(tag);
  if(text) item.textContent=text;
  parent.append(item);
  return item;
}

const messages={
  fa_fallback:"Компендиум FA недоступен, использован встроенный каталог",
  fa_layer_missing:"В мире отсутствует слой FA",fa_layer_path:"Можно исправить путь слоя FA",
  background_only:"Нет однозначной основы, доступен импорт фона",base_unchecked:"Для выбора основы нужна глубокая проверка",
  decode_unverified:"Не удалось открыть файл и проверить доступ",empty_file:"Файл пуст",unexpected_html:"Сервер вернул HTML",
  mask_unverified:"Не удалось проверить маску аудио",mask_no_matches:"Нет совпадений для маски аудио",
  read_failed:"Ошибка чтения данных",http_401:"Требуется авторизация",
  missing_media:"Не найден файл", ambiguous_media:"Несколько похожих файлов", decode_failed:"Файл не открывается",
  foundry_validation:"Ошибка проверки данных Foundry", foundry_invalid:"Некорректная сцена Foundry",
  needs_other_scene:"Нужно импортировать связанную сцену",missing_target:"Отсутствует объект автоматизации",
  incomplete_leveldb:"Возможно, неполная копия компендиума",directory_unavailable:"Недоступна папка",
  snowy_directory:"Недоступна папка Snowy",world_links_outdated:"Проверьте связи FA",
  world_background_changed:"Фон в мире изменён",world_path_outdated:"Путь к фону устарел",
  large_texture:"Карта больше 16 384 пикселей",borrowed_settings:"Настройки от другого варианта",
  media_timeout:"Истекло время проверки файла",external_media:"Нелокальный путь пропущен",
  http_404:"Файл не найден",http_403:"Нет доступа к файлу",no_background:"Нет фона",
  duplicate_import:"Неоднозначная связь со сценой мира",id_mismatch:"ID не совпадает с каталогом",
  size_mismatch:"Размер не совпадает с базовой сценой",invalid_json:"Ошибка JSON"
};

function download(report) {
  const data=new Blob([JSON.stringify(report,null,2)],{type:"application/json"});
  const link=document.createElement("a");
  link.href=URL.createObjectURL(data);
  link.download=["map-atlas",report.author,report.section,report.scope,report.started.slice(0,19).replaceAll(":","-")].filter(Boolean).join("-")+".json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

export function diagnosticDialog(parent,context) {
  const dialog=element(parent,"dialog");
  dialog.className="cp-check";
  dialog.setAttribute("aria-label","Диагностика вкладки");
  const title=[context.info.author,context.info.section].filter(Boolean).join(" / ");
  element(dialog,"h3","Диагностика · "+title);
  element(dialog,"p","Вся вкладка, включая варианты вне поиска. Записей в каталоге: "+context.packs.length+". Сцены мира не изменяются. Скрипты и действия не запускаются.");
  const label=element(dialog,"label");
  const deep=element(label,"input");
  deep.type="checkbox";
  label.append(" Глубокая проверка медиа");
  element(dialog,"p","Быстрая проверка ищет файлы и проверяет данные. Глубокая дополнительно загружает изображения и начало аудио и видео. Для больших коллекций потребуется время и трафик.");
  const meter=element(dialog,"progress");
  meter.max=Math.max(context.packs.length,1);
  meter.value=0;
  meter.setAttribute("aria-label","Обработано записей каталога");
  const current=element(dialog,"p");
  current.setAttribute("role","status");
  const result=element(dialog,"div");
  result.className="cp-findings";
  const privacy=element(dialog,"p","JSON содержит названия сцен, ID источников, версии и имена проблемных файлов. Отчёт скачивается на ваш компьютер. Перед отправкой проверьте его содержимое.");
  privacy.className="cp-privacy";
  const actions=element(dialog,"div");
  actions.className="cp-variants";
  const run=element(actions,"button","Начать проверку");
  run.className="cp-primary";
  const retry=element(actions,"button","Повторить только ошибки");
  retry.hidden=true;
  let failures=new Map(),failedDeep=false;
  const save=element(actions,"button","Скачать JSON");
  save.hidden=true;
  const close=element(actions,"button","Закрыть");
  let controller;
  close.onclick=()=>{
    if(controller) {
      controller.abort();
      close.disabled=true;
      current.textContent="Остановка…";
    } else dialog.close();
  };
  dialog.addEventListener("cancel",e=>{if(controller) {e.preventDefault(); close.click();}});
  dialog.addEventListener("close",()=>{controller?.abort(); dialog.remove(); context.onClose();},{once:true});
  run.onclick=()=>start(false);
  retry.onclick=()=>start(true);
  async function start(onlyFailed) {
    if(controller) return;
    controller=new AbortController();
    run.disabled=deep.disabled=retry.disabled=true;
    const next=new Map();
    save.hidden=true;
    result.replaceChildren();
    close.textContent="Остановить";
    current.textContent="Проверка…";
    meter.max=Math.max(onlyFailed ? failures.size : context.packs.length,1);
    meter.value=0;
    if(onlyFailed) deep.checked=failedDeep;
    try {
      const report=await diagnose({...context,signal:controller.signal,deep:deep.checked,
        retry:onlyFailed ? failures : undefined,
        onFailure:(pack,key)=>{
          if(!next.has(pack)) next.set(pack,new Set());
          next.get(pack).add(key);
        },
        progress:(s,name)=>{
          meter.value=s.finishedPacks;
          current.textContent="Записей: "+s.finishedPacks+" / "+s.packs+" · Проверено сцен: "+s.scenes+" · "+name;
        }});
      const s=report.summary;
      meter.value=s.finishedPacks;
      if(report.complete || report.selectionComplete) {
        failures=next;
        failedDeep=deep.checked;
      }
      retry.hidden=!failures.size;
      const state=report.cancelled?"Остановлено":report.selectionComplete?"Повторная проверка ошибок завершена":
        !report.complete?"Неполная проверка":"Проверка завершена";
      if(report.unmatched) element(result,"p","Не найдены или не проверены варианты: "+report.unmatched+". Повторите полную проверку.");
      current.textContent=state+". Сцен: "+s.scenes+" · Без замечаний: "+s.ok+" · С предупреждениями: "+s.warnings+" · С ошибками: "+s.errors;
      if(report.scanErrors.length || s.packErrors) element(result,"p","Ошибки сканирования и чтения наборов: "+(report.scanErrors.length+s.packErrors));
      if(!s.scenes) element(result,"p","Сцены не проверены. Проверьте раздел, папки и доступ к файлам.");
      const problems=report.scenes.filter(row=>row.status!=="ok");
      problems.sort((a,b)=>a.status.localeCompare(b.status));
      for(const row of problems.slice(0,8)) {
        const first=row.issues.find(i=>i.severity==="error")??row.issues[0];
        element(result,"p",row.name+" — "+(messages[first.code]??first.code)+(first.file?" · "+first.file:"")+
          (row.backgroundOnly?" · Только фон":"")+(row.base?" · "+row.base.name:""));
      }
      if(problems.length>8) element(result,"p","Ещё записей с замечаниями в JSON: "+(problems.length-8));
      save.onclick=()=>download(report);
      save.hidden=false;
      save.focus();
    } catch {
      current.textContent="Не удалось сформировать отчёт. Обновите каталог и повторите проверку.";
    } finally {
      controller=null;
      close.textContent="Закрыть";
      run.textContent="Повторить всё";
      run.disabled=deep.disabled=retry.disabled=close.disabled=false;
    }
  };
  dialog.showModal();
}
