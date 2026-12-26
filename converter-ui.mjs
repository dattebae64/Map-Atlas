import {backupName,convertFolder,inspectFolder,worldChanges} from "./converter-files.mjs";
import {dataPath} from "./converter-paths.mjs";

function sizeLabel(bytes) {
  const units=["Б","КиБ","МиБ","ГиБ","ТиБ"];
  let i=0;
  while(bytes>=1024 && i<units.length-1) {bytes/=1024;i++;}
  return Number(bytes.toFixed(2)).toLocaleString("ru-RU")+" "+units[i];
}

function suggestPath(name,atlas) {
  if(name==="Maps" && atlas) return "Atlas/Maps";
  if(["FA","Czepeku","Snowy"].includes(name)) return "Atlas/Maps/"+name;
  return name;
}

export function makeConverter({world,route="",atlas=false,resize=()=>{}}={}) {
  const panel=document.createElement("section");
  panel.className="vtt-converter";
  panel.innerHTML=[
    '<div class="vc-title"><strong>Конвертер</strong><span>WebP + WebM</span></div>',
    '<p>Выбери папку набора целиком или общую папку коллекции. Для модуля Czepeku в неё должны входить module.json, packs и карты.</p>',
    '<div class="vc-grid">',
    '<label><input type="checkbox" name="images" checked><span>Изображения <b>→ WebP</b><small>JPG, PNG, BMP, AVIF</small></span></label>',
    '<label><input type="checkbox" name="videos" checked><span>Видео <b>→ WebM</b><small>MP4, M4V, MOV, MKV, OGV</small></span></label>',
    '</div>',
    '<label class="vc-quality">Качество <input type="range" min="1" max="100" step="1" value="80" name="quality"><output>80</output></label>',
    '<label class="vc-path">Путь папки от Data <input type="text" name="base" placeholder="Atlas/Maps" spellcheck="false"></label>',
    '<div class="vc-options">',
    '<label><input type="checkbox" name="backup" checked>Сохранить резервные копии медиа</label>',
    '<label><input type="checkbox" name="smaller">Заменять только при уменьшении размера</label>',
    world ? '<label><input type="checkbox" name="world">Также обновить ссылки в текущем мире</label>' : "",
    '</div>',
    '<p class="vc-hint">Конвертер заменит оригиналы и обновит пути в JSON, текстовых DB, HTML и CSS внутри выбранной папки. Копии изменённых текстов и changes.json сохраняются в '+backupName+'. Бинарные базы пропускаются.</p>',
    '<div class="vc-actions"><button type="button" class="vc-pick">Выбрать папку</button>',
    '<button type="button" class="vc-start" disabled>Конвертировать</button><button type="button" class="vc-stop" hidden>Остановить</button></div>',
    '<progress hidden></progress><div role="status"></div><pre hidden></pre>',
    world ? '<div class="vc-report"><button type="button">Применить changes.json к миру</button><input type="file" accept=".json" hidden></div>' : "",
  ].join("");
  const get=selector=>panel.querySelector(selector);
  const input=name=>get('[name="'+name+'"]');
  const pick=get(".vc-pick"),start=get(".vc-start"),stop=get(".vc-stop");
  const status=get('[role="status"]'),bar=get("progress"),log=get("pre");
  const base=input("base"),quality=input("quality");
  base.value=atlas?"Atlas/Maps":"";
  const available=!!globalThis.showDirectoryPicker && globalThis.isSecureContext;
  let plan,controller,lines=0;
  function show(msg) {status.textContent=msg;}
  function warn(line) {
    log.hidden=false;
    if(++lines<=100) log.append(document.createTextNode(line+"\n"));
    if(lines===101) log.append(document.createTextNode("Показаны первые 100 строк."));
  }
  function clear() {log.hidden=true;log.replaceChildren();lines=0;show("");}
  function preventClose(e) {e.preventDefault();e.returnValue="";}
  function busy(value,allowCancel=true) {
    panel.working=value;
    for(const el of panel.querySelectorAll("input,button")) el.disabled=value;
    pick.disabled=value || !available;
    stop.disabled=false;
    stop.hidden=!value || !allowCancel;
    start.hidden=value;
    start.disabled=!plan?.jobs.length;
    bar.hidden=!value;
    bar.removeAttribute("value");
    if(value) {
      controller=new AbortController();
      window.addEventListener("beforeunload",preventClose);
    } else {
      window.removeEventListener("beforeunload",preventClose);
      controller=null;
    }
    resize();
  }
  function progress(label,i,n,name,committing=false) {
    if(committing) stop.hidden=true;
    if(n) {bar.max=n;bar.value=i;} else bar.removeAttribute("value");
    show(label+(n?" · "+Math.min(n,Math.floor(i)+1)+" / "+n:"")+(name?" · "+name:""));
  }
  function failure(e) {
    show(e.name==="AbortError" ? "Операция отменена. Оригиналы на месте." : "Ошибка — "+e.message);
  }
  quality.oninput=()=>{get("output").value=quality.value;};
  for(const name of ["images","videos"]) input(name).onchange=()=>{
    plan=null;
    clear();
    start.disabled=true;
    show("Выбери папку для новой проверки.");
  };
  stop.onclick=()=>{controller?.abort();stop.disabled=true;show("Останавливаю…");};
  pick.onclick=async()=>{
    if(!input("images").checked && !input("videos").checked) return show("Выбери изображения или видео.");
    plan=null;
    clear();
    busy(true);
    try {
      const dir=await showDirectoryPicker({mode:"readwrite"});
      if(!base.value || base.value.replaceAll("\\","/").split("/").at(-1)!==dir.name)
        base.value=suggestPath(dir.name,atlas || !world);
      plan=await inspectFolder(dir,{images:input("images").checked,videos:input("videos").checked,
        signal:controller.signal,progress:name=>show("Проверяю папку · "+name)});
      show(dir.name+" · К конвертации "+plan.jobs.length+" ("+sizeLabel(plan.bytes)+") · Текстовых файлов "+plan.texts.length+
        " · Пропущено "+plan.skipped.length+". Проверь путь от Data перед заменой.");
      if(!plan.packages.length && dir.name.toLowerCase()==="maps")
        warn("Если это папка с изображениями модуля, выбери папку уровнем выше, где лежат module.json и packs.");
      if(plan.binary.length) warn("Бинарных баз пропущено — "+plan.binary.length+". Atlas ищет новое расширение при открытии сцены. Вне Atlas старые ссылки могут перестать работать.");
      for(const row of plan.skipped) warn(row);
      for(const row of plan.jobs.slice(0,8)) warn(row.path+" → "+row.target);
      if(plan.jobs.length>8) warn("… и ещё "+(plan.jobs.length-8));
    } catch(e) {failure(e);}
    finally {busy(false);}
  };
  start.onclick=async()=>{
    if(!plan?.jobs.length || panel.working) return;
    let path;
    try {path=dataPath(base.value);} catch(e) {return failure(e);}
    const backup=input("backup").checked,active=input("world")?.checked ? world : null;
    const message=[
      "Заменить до "+plan.jobs.length+" файлов в папке «"+plan.root.name+"» и обновить ссылки в её файлах? Путь от Data — "+path+".",
      backup?"Для копий медиа понадобится до "+sizeLabel(plan.bytes)+" плюс место под новые файлы.":"Копии медиа отключены. Оригиналы будут удалены безвозвратно.",
      plan.binary.length?"Бинарные базы не изменятся. За пределами Atlas проверь ссылки в компендиумах.":"",
      active?"Будет изменён текущий мир. Убедись, что есть его резервная копия.":"Изменятся только файлы в выбранной папке. Уже импортированные сцены сохранят прежние пути.",
      "Не изменяй папку и не закрывай окно во время работы."
    ].filter(Boolean).join("\n\n");
    if(!confirm(message)) return;
    clear();
    for(const skipped of plan.skipped) warn(skipped);
    busy(true);
    try {
      const r=await convertFolder(plan,{base:path,quality:quality.valueAsNumber,backup,smaller:input("smaller").checked,
        world:active,route,signal:controller.signal,progress,warn});
      show("Заменено "+r.removed+" из "+(plan.jobs.length+plan.skipped.length)+" · "+sizeLabel(r.before)+" → "+sizeLabel(r.after)+
        " · Файлов с обновлёнными ссылками "+r.rewritten+(active?" · Документов мира "+r.documents:"")+
        " · Пропущено "+(r.errors.length+plan.skipped.length));
      if(r.created) {
        for(const file of r.referenceFiles.slice(0,8)) warn("Обновлены ссылки — "+file);
        if(plan.binary.length) show(status.textContent+". Бинарных баз без изменений — "+plan.binary.length+". Atlas подберёт доступные файлы при чтении сцен");
        show(status.textContent+". Отчёт — "+r.backup+"/changes.json");
        if(atlas) show(status.textContent+". Открой Atlas заново. Если папка подключена с ПК, переподключи её и пересобери каталог.");
      }
    } catch(e) {failure(e);}
    finally {plan=null;busy(false);}
  };
  if(world) {
    const file=get(".vc-report input");
    get(".vc-report button").onclick=()=>file.click();
    file.onchange=async()=>{
      if(!file.files.length) return;
      clear();
      busy(true,false);
      show("Проверяю ссылки в документах мира…");
      try {
        const report=JSON.parse(await file.files[0].text());
        const count=await worldChanges(world,report,route,
          preview=>confirm("Обновить ссылки для Data/"+report.base+" в текущем мире? Документов "+preview.found.length+
            ", полей "+preview.fields+". Проверь, что новые файлы уже на сервере и копия мира сохранена."),
          (i,n)=>progress("Обновление мира",i-1,n));
        show("Обновлено документов мира · "+count);
      } catch(e) {failure(e);}
      finally {file.value="";busy(false);}
    };
  }
  busy(false);
  if(!available) show("Для записи в папку открой Foundry в Chrome или Edge через HTTPS или localhost. Можно открыть отдельный HTML-конвертер на компьютере с файлами.");
  return panel;
}
