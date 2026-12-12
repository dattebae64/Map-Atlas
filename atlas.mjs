import {diagnosticDialog} from "./diagnostic-ui.mjs";
import {label} from "./diagnostic-media.mjs";
import {faTargets,linkFaScene,repairFaScene,resumeFaLinks} from "./fa-links.mjs";
import {snowyMedia} from "./snowy-media.mjs";
import {reconcileMedia} from "./media-paths.mjs";
import {enableViewer} from "./viewer.mjs";
import {ID, bg, originalLevel, matchImport, titleOf, mediaFile, videoFile, unpack, variants, baseChoices, withBase, sceneData, repairImport} from "./data.mjs";

import {indexDirectory,forgetFolder,rememberFolder,rememberedFolder} from "./folder.mjs";
import {readLevelScenes} from "./leveldb.mjs";

import {faRoot,faAsset,prepareFaScene} from "./fa.mjs";
import {authors,discoverLibrary,relocate,snowySections,snowyYears} from "./catalog.mjs";

const browse = path => foundry.applications.apps.FilePicker.browse("data", path);
const route = path => foundry.utils.getRoute(path);
async function responseFor(path,signal) {
  const response = await fetch(route(path), {cache:"no-store",signal});
  if (!response.ok) throw Object.assign(Error(path + " (HTTP " + response.status + ")"),{status:response.status});
  return response;
}
function node(tag, text, parent) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  parent?.append(el);
  return el;
}
function button(label, parent, action) {
  const b = node("button",label,parent);
  b.type = "button";
  b.onclick = action;
  return b;
}
async function videoFrame(video,path) {
  const failure=()=>Error("Не удалось прочитать кадр видео: "+path);
  if(video.error) throw failure();
  if(video.readyState>=2 && video.videoWidth) return video;
  await new Promise((resolve,reject)=>{
    function finish(error) {
      clearTimeout(timer);
      video.removeEventListener("loadeddata",ready);
      video.removeEventListener("error",failed);
      if(error) reject(error); else resolve();
    }
    const ready=()=>finish();
    const failed=()=>finish(failure());
    const timer=setTimeout(failed,30000);
    video.addEventListener("loadeddata",ready);
    video.addEventListener("error",failed);
  });
  return video;
}
function mediaSize(media) {
  return {width:media.videoWidth || media.naturalWidth,height:media.videoHeight || media.naturalHeight};
}
function mapThumbnail(image) {
  const canvas = document.createElement("canvas");
  canvas.width = 360;
  canvas.height = 120;
  const size=mediaSize(image);
  const scale = Math.max(canvas.width/size.width,canvas.height/size.height);
  const width = size.width*scale, height = size.height*scale;
  canvas.getContext("2d").drawImage(image,(canvas.width-width)/2,(canvas.height-height)/2,width,height);
  return canvas.toDataURL("image/webp",0.85);
}
let importing=false;
function releaseVideos(parent) {
  for(const video of parent.querySelectorAll("video")) {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
}
function tabKeys(group) {
  group.addEventListener("keydown",event=>{
    const tabs=[...group.children], i=tabs.indexOf(event.target);
    if(i<0 || importing) return;
    const next={ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
    if(next===undefined) return;
    event.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  });
}
function openAtlas() {
  if (!game.user.isGM || document.querySelector("#cp-atlas")) return;
  if(importing) return ui.notifications.warn("Идёт импорт. Дождись завершения.");
  const dialog = node("dialog","",document.body);
  dialog.id = "cp-atlas";
  const head = node("header","",dialog);
  node("h2","Map Atlas",head);
  const refresh = button("Обновить",head,()=>scan(null,true));
  const localButton = button("Папки Foundry",head,openFoundryFolder);
  const connectFolder=button("Подключить папку с ПК",head,()=>picker.click());
  const forget=button("Забыть папку",head,async()=>{
    if(importing || !confirm("Удалить сохранённую копию данных Atlas из браузера? Исходные файлы останутся на диске.")) return;
    try {
      await forgetFolder();
      localFiles=undefined;
      catalogs.clear();
      await scan(null,true);
    } catch(e) {status.textContent="Не удалось очистить хранилище: "+e.message;}
  });
  forget.hidden=true;
  connectFolder.title="Выбери Data/modules/map-atlas на компьютере хоста";
  button("Закрыть",head,()=>{if(!importing) dialog.close();});
  const picker = node("input","",head);
  picker.type = "file";
  picker.webkitdirectory = true;
  picker.hidden = true;
  picker.onchange = () => {if (picker.files.length) scan(Array.from(picker.files)); picker.value = "";};
  localButton.title = "Открыть папку Map Atlas в файловом менеджере Foundry";
  let author=authors[0];
  const bar=node("div","",dialog);
  bar.className="cp-bar";
  const tabs=node("div","",bar);
  tabs.className="atlas-authors";
  tabs.setAttribute("role","tablist");
  tabs.setAttribute("aria-label","Авторы");
  tabKeys(tabs);
  function selectTab(tab) {
    for(const item of tab.parentElement.children) {
      item.setAttribute("aria-selected",String(item===tab));
      item.tabIndex=item===tab ? 0 : -1;
    }
  }
  function addTab(group,name,selected,action) {
    const tab=button(name,group,()=>{
      if(importing || tab.getAttribute("aria-selected")==="true") return;
      selectTab(tab);
      search.value="";
      action();
      return scan();
    });
    tab.setAttribute("role","tab");
    tab.setAttribute("aria-controls","cp-atlas-panel");
    tab.setAttribute("aria-selected",String(selected));
    tab.tabIndex=selected ? 0 : -1;
  }
  for(const entry of authors) {
    addTab(tabs,entry.name,author===entry,()=>{
      lastCategory.set(author.name,category);
      author=entry;
      category=lastCategory.get(author.name) ?? "Maps";
    });
  }
  let category="Maps";
  let snowRoots=new Map();
  const lastCategory=new Map();
  const sections=node("div","",bar);
  sections.className="atlas-authors atlas-sections";
  sections.setAttribute("role","tablist");
  tabKeys(sections);
  sections.setAttribute("aria-label","Разделы автора");
  function drawSections(names) {
    sections.replaceChildren();
    for(const name of names) addTab(sections,name,name===category,()=>{category=name;});
  }
  const content = node("section","",dialog);
  content.id="cp-atlas-panel";
  content.setAttribute("role","tabpanel");
  const aside = node("aside","",content);
  const search = node("input","",aside);
  search.type = "search";
  search.placeholder = "Поиск карт и вариантов";
  search.setAttribute("aria-label","Поиск карт и вариантов");
  const count=node("div","",aside);
  count.className="cp-count";
  count.setAttribute("aria-live","polite");
  const list = node("nav","",aside);
  const main = node("main","",content);
  const status = node("footer","",dialog);
  status.setAttribute("role","status");
  let packs = [], selected, localFiles, epoch = 0;
  let scanErrors=[];
  const check=button("Диагностика вкладки",bar,()=>{
    if(importing || !game.user.isGM || dialog.querySelector(".cp-check")) return;
    stopSearch();
    filterList();
    const modules={};
    for(const id of ["monks-active-tiles","tagger"]) {
      const mod=game.modules.get(id);
      modules[id]=mod?.active ? mod.version : null;
    }
    diagnosticDialog(dialog,{
      onClose:()=>{if(dialog.open && search.value.trim()) startSearch();},
      packs:[...packs],scanErrors,
      info:{atlas:game.modules.get(ID).version,foundry:game.version,system:game.system?.id,
        author:author.name,section:author.name==="FA" ? null : category,modules},
      world:game.scenes.contents ?? game.scenes,Scene:CONFIG.Scene.documentClass,
      browse,route,json:async(path,signal)=>(await responseFor(path,signal)).json(),
      snowy:snowyMedia(libraryList),readPack:pack=>readVariants(pack,false,true)
    });
  });
  let ignoreNextClose=false;
  dialog.addEventListener("close",()=>{
    if(ignoreNextClose) { ignoreNextClose=false; return; }
    stopSearch(); epoch++; releaseVideos(dialog); dialog.remove();
  });
  dialog.addEventListener("cancel",event=>{if(importing) event.preventDefault();});
  dialog.showModal();
  const localTrees=new WeakMap();
  const catalogs=new Map();
  const recent=new Map();
  const variantNames=new WeakMap();
  let pendingReads=new WeakMap();
  function readOnce(pack) {
    if(!pendingReads.has(pack)) {
      const cache=pendingReads;
      cache.set(pack,readVariants(pack).finally(()=>cache.delete(pack)));
    }
    return pendingReads.get(pack);
  }
  let searchTimer, searchGeneration=0, indexing=false, skipped=0;
  function stopSearch() {
    clearTimeout(searchTimer);
    searchGeneration++;
    indexing=false;
    skipped=0;
  }
  function startSearch() {
    stopSearch();
    const query=search.value.trim();
    const pending=query ? packs.filter(pack=>!pack.fa && !pack.snowyModule && !pack.scene && !variantNames.has(pack)) : [];
    if(pending.length) {
      indexing=true;
      const generation=searchGeneration;
      searchTimer=setTimeout(async()=>{
        let lastDraw=performance.now();
        for(const pack of pending) {
          if(generation!==searchGeneration) return;
          if(variantNames.has(pack)) continue;
          try {
            const {options}=await readOnce(pack);
            if(generation!==searchGeneration) return;
            variantNames.set(pack,options.map(v=>v.name.toLowerCase()));
          } catch {
            if(generation!==searchGeneration) return;
            skipped++;
          }
          if(performance.now()-lastDraw>100) {filterList(); lastDraw=performance.now();}
        }
        if(generation===searchGeneration) {indexing=false; filterList();}
      },200);
    }
    filterList();
  }
  search.oninput = startSearch;
  async function openFoundryFolder() {
    const root="modules/"+ID;
    let selection;
    function resume() {
      if(!dialog.isConnected || dialog.open) return;
      dialog.showModal();
      if(selection) applyFolder(selection);
    }
    async function applyFolder(path) {
      const snowyFolder=author.name==="Snowy" && [...snowRoots].find(([,dir])=>path===dir || path.startsWith(dir+"/"));
      const categoryRoot=snowyFolder?.[0] || Array.from(sections.children,tab=>tab.textContent).find(c=>path===author.root+"/"+c || path.startsWith(author.root+"/"+c+"/"));
      if(!categoryRoot && path!==root && path!==author.root) {
        status.textContent="Выбери папку внутри "+root+"/"+author.name+".";
        return;
      }
      if(categoryRoot) category=categoryRoot;
      const selectedTab=[...sections.children].find(tab=>tab.textContent===category);
      if(selectedTab) selectTab(selectedTab);
      search.value="";
      await scan();
      const pack=packs.find(p=>path===p.root || path.startsWith(p.root+"/"));
      if(pack) await load(pack);
    }
    try {
      const Picker=foundry.applications.apps.FilePicker.implementation ?? foundry.applications.apps.FilePicker;
      const browser=new Picker({type:"folder",current:root+"/",activeSource:"data",callback:(path)=>{
        if(browser.activeSource==="data") selection=path.replace(/^\/+|\/+$/g,"");
        else status.textContent="Выбери папку в User Data.";
      }});
      browser.activeSource="data";
      browser.addEventListener("close",resume,{once:true});
      ignoreNextClose=true;
      dialog.close();
      await browser.browse(root);
      await browser.render({force:true});
    } catch(e) {
      resume();
      status.textContent="Не удалось открыть папку Map Atlas: "+e.message;
    }
  }
  let resolveSnowyMedia=snowyMedia(libraryList);
  const pendingNames=items=>{
    const ids=new Set(items.flatMap(item=>item.paths.map(path=>path.split(".")[1])));
    return [...ids].map(id=>packs.find(p=>p.id===id)?.title ?? id).join(", ");
  };
  async function scan(files,force=false) {
    if(importing) return;
    stopSearch();
    releaseVideos(main);
    const ticket = ++epoch;
    check.disabled=true;
    scanErrors=[];
    forget.disabled=refresh.disabled = connectFolder.disabled = localButton.disabled = true;
    const fa=author.name==="FA";
    sections.hidden=connectFolder.hidden=localButton.hidden=fa;
    const refocus=sections.contains(document.activeElement);
    sections.inert=true;
    main.replaceChildren(); list.replaceChildren();
    status.textContent = "Поиск в "+author.name+"/"+category+"…";
    packs=[]; selected=null; count.textContent="Загрузка…";
    if(force || Array.isArray(files)) {
      resolveSnowyMedia=snowyMedia(libraryList);
      recent.clear();
      deniedPacks.clear();
      pendingReads=new WeakMap();
      catalogs.clear();
    }

    let warning = "";
    const sectionErrors=[];
    try {
      if(!fa) {
        if (Array.isArray(files)) {
          localFiles = await indexDirectory(files);
          try { await rememberFolder(localFiles); }
          catch(e) { warning = " · Папка запомнена только до перезагрузки страницы"; console.warn(ID,e); }
        } else localFiles = await rememberedFolder();
      }
      if(ticket!==epoch) return;
      if(author.name==="Snowy") {
        const groups=await snowySections(author,libraryList,fileText,sectionErrors);
        if(ticket!==epoch) return;
        snowRoots=groups;
        const years=[...groups.keys()].sort((a,b)=>/^\d{4}$/.test(a) && /^\d{4}$/.test(b) ? b.localeCompare(a) : a.localeCompare(b,"ru",{numeric:true}));
        if(!years.includes(category)) category=years[0] ?? "";
        drawSections(years);
        if(!category) {
          count.textContent="Карт · 0";
          node("p","Распакуй годовые модули в map-atlas/Snowy/ и нажми «Обновить».",main);
          status.textContent="";
          return;
        }
      } else drawSections(fa ? [] : ["Maps","Scenes"]);
      const key=fa ? "FA" : author.root+"/"+category;

      let entry=catalogs.get(key);
      if(!entry) {
        if(fa) {
          const data=await (await responseFor(faRoot+"/index.json")).json();
          entry={packs:data.map(row=>({...row,title:row.name,root:faRoot+"/catalog/"+row.id+".json",fa:true})),errors:[]};
        } else if(author.name==="Snowy" && [...snowyYears.values()].includes(category)) {
          const [id]=[...snowyYears].find(([,year])=>year===category);
          const catalog="modules/"+ID+"/scene-data/Snowy/"+id;
          const groups=await (await responseFor(catalog+"/groups.json")).json();
          const root=snowRoots.get(category);
          const rows=groups.map(group=>{
            const pack={...group,root,sourceId:group.variants[0].id,snowyModule:id,catalog};
            variantNames.set(pack,group.variants.map(v=>v.name.toLowerCase()));
            return pack;
          });
          rows.sort((a,b)=>a.title.localeCompare(b.title));
          entry={packs:rows,errors:[]};
        } else {
          entry=await discoverLibrary(author,category,libraryList,fileText,author.name==="Snowy" ? snowRoots.get(category) : undefined);
          if(author.name==="Snowy") {
            const rows=[];
            for(const pack of entry.packs) {
              if(!pack.manifest) { rows.push(pack); continue; }
              let result;
              try {result=await readVariants(pack,true);}
              catch(e) {entry.errors.push(pack.root+" — "+e.message); continue;}
              const {scenes,originalRoot}=result;
              for(const scene of scenes) rows.push({root:pack.root,sourceId:scene._id,title:scene.name,scene,originalRoot,warnings:result.warnings});
            }
            entry.packs=rows;
          }
          for(const pack of entry.packs) if(pack.manifest) pack.title=titleOf(pack.manifest);
          entry.packs.sort((a,b)=>a.title.localeCompare(b.title));
        }
        if(ticket!==epoch) return;
        if(!entry.errors.length) catalogs.set(key,entry);
      }
      if(ticket!==epoch) return;
      packs=entry.packs;
      const errors=[...sectionErrors,...entry.errors];
      scanErrors=errors.map(error=>({code:"folder_unavailable",folder:label(error.split(" — ")[0])}));
      drawList();
      status.textContent=(errors.length ? "Пропущено папок: "+errors.length+" · "+errors[0] : "")+warning;
      node("p",packs.length ? "Выбери карту в списке." : fa ? "Каталог FA пуст." : "Добавь набор в map-atlas/"+author.name+"/"+category+" и нажми «Обновить».",main);
      if(Array.isArray(files) && !errors.length) status.textContent="Папка подключена"+warning;
    } catch(e) {
      if(ticket!==epoch) return;
      scanErrors=[{code:"catalog_unavailable",status:e.status}];
      count.textContent="Каталог недоступен"; packs = []; status.textContent = "Ошибка сканирования: "+e.message+(fa ? "" : " · На компьютере хоста можно выбрать папку map-atlas вручную.");
    } finally {
      if(ticket===epoch) {
        forget.hidden=fa || !localFiles;
        connectFolder.textContent=localFiles ? "Переподключить папку" : "Подключить папку с ПК";
        check.disabled=false;
        forget.disabled=false;
        sections.inert=false;
        if(refocus && !sections.hidden) sections.querySelector('[aria-selected="true"]')?.focus();
        refresh.disabled = connectFolder.disabled = localButton.disabled = false;
      }
    }
  }
  async function libraryList(path) {
    let tree=localFiles && localTrees.get(localFiles);
    if(localFiles && !tree) {
      tree=new Map();
      for(const key of localFiles.keys()) {
        let child="modules/"+key, isFile=true;
        let slash=child.lastIndexOf("/");
        while(slash>0) {
          const parent=child.slice(0,slash);
          if(!tree.has(parent)) tree.set(parent,{files:new Set(),dirs:new Set()});
          const entries=isFile ? tree.get(parent).files : tree.get(parent).dirs;
          if(entries.has(child)) break;
          entries.add(child);
          child=parent; isFile=false; slash=parent.lastIndexOf("/");
        }
      }
      localTrees.set(localFiles,tree);
    }
    const cached=tree?.get(path);
    try {
      const remote=await browse(path);
      if(!cached || remote.files.length || remote.dirs.length) return {files:remote.files,dirs:remote.dirs};
      return {files:[...cached.files],dirs:[...cached.dirs]};
    } catch(e) {
      if(!cached) throw e;
      return {files:[...cached.files],dirs:[...cached.dirs]};
    }
  }
  const deniedPacks=new Set();
  async function readPackFile(path) {
    const key=path.slice(0,path.lastIndexOf("/"));
    const message="Foundry закрыл доступ к файлам компендиума. Нажми «Подключить папку с ПК» и выбери папку map-atlas.";
    if(deniedPacks.has(key)) throw Object.assign(Error(message),{status:403});
    try{return await responseFor(path);}catch(e){
      if(e.status!==403) throw e;
      deniedPacks.add(key);throw Object.assign(Error(message),{status:403});
    }
  }
  function hasLocalPack(path) { return localFiles?.has(path.replace(/^modules\//,"")+"/module.json"); }
  async function fileText(path) {
    const file=localFiles?.get(path.replace(/^modules\//,""));
    return file ? file.text() : (await (/\.db$/i.test(path)?readPackFile(path):responseFor(path))).text();
  }
  async function fileBytes(path) {
    const file=localFiles?.get(path.replace(/^modules\//,""));
    const source=file ?? await readPackFile(path);
    return new Uint8Array(await source.arrayBuffer());
  }
  function syncSelection() {
    check.disabled=importing;
    for (const b of list.children) {
      b.setAttribute("aria-pressed",String(b.dataset.root === (selected?.sourceId ? selected.root+"#"+selected.sourceId : selected?.root)));
      b.disabled = importing;
    }
  }
  function drawList() {
    list.replaceChildren();
    for (const pack of packs) {
      const row=button(pack.title,list,()=>load(pack));
      row.dataset.root=pack.sourceId ? pack.root+"#"+pack.sourceId : pack.root;
      row.dataset.search=pack.title.toLowerCase();
      row.title=pack.title;
    }
    syncSelection();
    startSearch();
  }
  function filterList() {
    const query=search.value.trim().toLowerCase();
    let shown=0;
    for(const [i,row] of Array.from(list.children).entries()) {
      row.hidden=!row.dataset.search.includes(query) && !variantNames.get(packs[i])?.some(name=>name.includes(query));
      if(!row.hidden) shown++;
    }
    const label=author.name!=="Czepeku" || category==="Maps" ? "Карт" : "Сцен";
    count.textContent=label+" · "+(query ? shown+" из " : "")+packs.length+(indexing ? " · Поиск по вариантам…" : skipped ? " · Не проверено наборов: "+skipped : "");
  }
  function showFa(pack,ticket,heading) {
    const box=node("div","",main);
    const preview=node("img","",box);
    preview.className="cp-preview"; preview.alt=pack.title;
    const closeViewer=enableViewer(dialog,box,preview,false);
    const hint=node("p","",main);
    preview.onerror=()=>{
      if(ticket!==epoch) return;
      closeViewer();
      box.hidden=true;
      hint.textContent="Изображение недоступно: "+faAsset(pack.preview)+". Добавь исходную библиотеку FA или импортируй настройки сцены отдельно.";
      if(!existing()) action.title="Импортировать настройки сцены без изображения";
    };
    node("p","Уровни: "+pack.levels+" · Тайлы: "+pack.tiles+" · Стены: "+pack.walls+" · Свет: "+pack.lights,main);
    const missing=["monks-active-tiles","tagger"].filter(id=>!game.modules.get(id)?.active);
    if(missing.length) node("p","Для авторских автоматизаций включи: "+missing.join(", "),main);
    const existing=()=>game.scenes.find(s=>s.flags?.[ID]?.author==="FA" && s.flags[ID].sourceId===pack.id);
    const world=()=>game.scenes.contents ?? game.scenes;
    const action=button("Импорт",heading,()=>apply(false));
    const repair=button("Проверить связи",heading,()=>apply(true));
    async function apply(repairing) {
      if(importing || !!existing()!==repairing) return;
      importing=true;
      refresh.disabled=action.disabled=repair.disabled=true;
      syncSelection();
      let created;
      try {
        const raw=await (await responseFor(pack.root)).json();
        const data=prepareFaScene(raw,pack.id);
        const targets=faTargets(world());
        let result;
        if(repairing) {
          const doc=targets.get(pack.id);
          if(!doc) throw Error("Нет единственной сцены FA с этим идентификатором.");
          await resumeFaLinks(doc,targets);
          result=await repairFaScene(doc,raw,targets);
        } else {
          const scripts=data.tiles?.reduce((n,t)=>n+(t.flags?.["monks-active-tiles"]?.actions??[]).filter(a=>a.action==="runcode").length,0)??0;
          const behaviors=data.regions?.flatMap(r=>r.behaviors??[]).filter(b=>b.type==="executeScript").length??0;
          const notes=[];
          if(scripts+behaviors) notes.push("Встроенные скрипты: "+(scripts+behaviors)+". Они могут выполняться при активации.");
          if(data.tokens?.some(t=>t.actorLink)) notes.push("Есть привязки к актёрам исходного мира. Проверь их вручную.");
          if(behaviors && JSON.stringify(data.regions).includes("worlds/")) notes.push("Скрипт использует ресурсы исходного мира.");
          if(notes.length && !confirm(notes.join("\n")+"\nИмпортировать сцену с авторскими настройками?")) return;
          if(preview.complete && preview.naturalWidth) data.thumb=mapThumbnail(preview);
          if(existing()) throw Error("Сцена уже импортирована.");
          data._id=foundry.utils.randomID();
          result=linkFaScene(data,targets,raw);
          created=await CONFIG.Scene.documentClass.create(data,{keepId:true,keepEmbeddedIds:true});
          if(!created) throw Error("Foundry отменил создание сцены.");
          if(created._id!==data._id) throw Error("Foundry изменил ID. Проверь связи сцены.");
          const updated=faTargets(world());
          for(const doc of updated.values()) {
            if(doc?.flags?.[ID]?.pending?.some(item=>item.paths.some(path=>path.startsWith("Scene."+pack.id+".")))) {
              await resumeFaLinks(doc,updated);
            }
          }
        }
        let message=(repairing ? "Связи проверены: " : "Импортирована: ")+pack.title;
        if(result.pending.length) message+=" · Нужны связанные сцены: "+pendingNames(result.pending);
        if(result.issues.length) message+=" · Не найдены объекты: "+result.issues.join(", ");
        status.textContent=message;
        if(result.issues.length || result.pending.length) ui.notifications.warn(message);
        else ui.notifications.info(message);
      } catch(e) {
        status.textContent=(created ? "Сцена создана, но не все связи проверены: " : "Ошибка FA: ")+e.message;
        console.error(ID,e);
      } finally {
        importing=false;
        refresh.disabled=repair.disabled=false;
        syncSelection();
        updateButton();
      }
    }
    action.className="cp-primary";
    function updateButton() {
      action.disabled=!!existing();
      repair.hidden=!action.disabled;
      const pending=existing()?.flags?.[ID]?.pending;
      if(pending?.length) hint.textContent="Ожидаются связанные сцены: "+pendingNames(pending);
      if(action.disabled) action.title="Уже в сценах мира";
    }
    updateButton();
    preview.src=route(faAsset(pack.preview));
    status.textContent="";
  }
  async function readVariants(pack,annual=false,diagnostic=false) {
    const warnings=[];
    const warn=message=>warnings.push(message);
    let scenes = [];
    let index;
    if(pack.indexed && !hasLocalPack(pack.root)) {
      index=await (await responseFor(pack.root+"/map-atlas-scene-index.json")).json();
      if(index.format!==1 || !index.packs) throw Error("Обнови индекс сцен с помощью Build-Scene-Index.cmd.");
    }
    for (const p of (pack.manifest?.packs ?? []).filter(p=>(p.type ?? p.entity)==="Scene")) {
      const path = p.path.replace(/^\.?\//,"");
      const record=index?.packs[path.replace(/\/$/,"")];
      if(record) {
        if(typeof record.text==="string") scenes.push(...unpack(record.text));
        else {
          const files=record.files;
          const read=name=>{
            if(!Object.hasOwn(files,name)) throw Error("В индексе отсутствует "+name+". Обнови индекс сцен.");
            return Uint8Array.from(atob(files[name]),ch=>ch.charCodeAt(0));
          };
          scenes.push(...await readLevelScenes(read,Object.keys(files),true,warn));
        }
        continue;
      }
      // The original 1.0.2 archive ships a LevelDB which some hosts cannot serve.
      if(pack.manifest.id==="czepeku-67-beached-kraken" && pack.manifest.version==="1.0.2" && path==="packs/maps.db" &&
          !localFiles?.has(pack.root.replace(/^modules\//,"")+"/packs/maps/CURRENT")) {
        const exported=await responseFor("modules/"+ID+"/scene-data/czepeku-67-beached-kraken-1.0.2.json");
        scenes.push(...await exported.json());
        continue;
      }
      const declared=pack.root+"/"+path;
      const legacy=/\.db$/i.test(path);
      const dir=legacy ? declared.slice(0,-3) : declared.replace(/\/$/,"");
      const localKey=dir.replace(/^modules\//,"");
      if(hasLocalPack(pack.root)) {
        const legacyFile=legacy && localFiles.get(declared.replace(/^modules\//,""));
        if(legacyFile && !localFiles.has(localKey+"/CURRENT")) {
          scenes.push(...unpack(await legacyFile.text()));
        } else {
          const prefix=localKey+"/";
          const names=Array.from(localFiles.keys()).filter(key=>key.startsWith(prefix)).map(key=>key.slice(prefix.length));
          const read=async name=>{
            const file=localFiles.get(prefix+name);
            if(!file) throw Error("В подключённой папке отсутствует "+path+"/"+name+". Проверь распаковку набора и подключи папку с ПК заново.");
            return new Uint8Array(await file.arrayBuffer());
          };
          scenes.push(...await readLevelScenes(read,names,true,warn));
        }
        continue;
      }
      if(legacy && !localFiles?.has(localKey+"/CURRENT")) {
        let useDirectory=false;
        if(!localFiles?.has(declared.replace(/^modules\//,""))) {
          try {
            const parent=await browse(dir.slice(0,dir.lastIndexOf("/")));
            if(parent.dirs.includes(dir)) {
              useDirectory=!parent.files.includes(declared) || (await browse(dir)).files.includes(dir+"/CURRENT");
            }
          } catch { /* Some hosts disable directory listings. */ }
        }
        if(!useDirectory) {
          try { scenes.push(...unpack(await fileText(declared))); continue; }
          catch(e) { if(![403,404].includes(e.status)) throw e; }
        }
      }
      let names=[];
      if (localFiles?.has(localKey+"/CURRENT")) {
        names=[...localFiles.keys()].filter(k=>k.startsWith(localKey+"/")).map(k=>k.split("/").pop());
      } else {
        try { names=(await browse(dir)).files.map(k=>k.split("/").pop()); }
        catch { /* CURRENT and MANIFEST identify the required files. */ }
      }
      scenes.push(...await readLevelScenes(name=>fileBytes(dir+"/"+name),names));
    }
    const originalRoot = pack.manifest ? "modules/"+(pack.manifest.id ?? pack.manifest.name) : pack.root;
    if(pack.category && pack.manifest) scenes=relocate(scenes,originalRoot,pack.root);
    let files = [];
    if(pack.images) {
      files=pack.images;
      scenes=files.map(path=>({name:pack.title, background:{src:path}, grid:{type:0}, tokenVision:false,
        environment:{globalLight:{enabled:true}}}));
    } else if(!annual) try {
      const dirs=(await libraryList(pack.root)).dirs.filter(p=>/\/maps$/i.test(p));
      for(const dir of dirs) files.push(...(await libraryList(dir)).files.filter(k=>mediaFile.test(k)));
    } catch(e) {console.warn(ID,pack.root,e);}
    const media=await reconcileMedia(scenes,files,pack.root,libraryList);
    warnings.push(...media.warnings);
    ({scenes,files}=media);
    if(annual) return {scenes,originalRoot,warnings};
    const options = variants(scenes,files,pack.title).filter(v=>v.scene);
    if(diagnostic) {
      for(const scene of scenes) if(!bg(scene)) options.push({scene,name:scene.name,exact:true});
    }
    if (!options.length) throw Error("В наборе нет сцен с фоном.");
    if(pack.images) for (const option of options) option.imageOnly=true;
    return {options,originalRoot,warnings};
  }
  function showSnowy(pack,heading,content=main) {
    const scene=pack.scene;
    if(pack.warnings?.length) node("p",pack.warnings.join(" · "),content);
    const background=bg(scene) || null;
    let media;
    const path=background || scene.thumb || scene.tiles?.[0]?.texture?.src;
    if(path) {
      const frame=node("div","",content);
      const video=videoFile.test(path);
      media=node(video ? "video" : "img","",frame);
      media.className="cp-preview"; media.alt=pack.title;
      if(video) { media.controls=true; media.muted=true; media.playsInline=true; }
      enableViewer(dialog,frame,media,video);
      media.src=route(path);
    }
    node("p","Стены: "+(scene.walls?.length ?? 0)+" · Источники света: "+(scene.lights?.length ?? 0),content);
    if(Math.max(scene.width,scene.height)>16384) node("p","Большая карта. Проверь поддержку текстур свыше 16 384 пикселей.",content);
    const matches=()=>game.scenes.filter(s=>s.flags?.[ID]?.pack===pack.root && s.flags[ID].sourceId===pack.sourceId);
    const existing=()=>matches()[0];
    const action=button("Импорт",heading,async()=>{
      if(importing) return;
      importing=true;
      action.disabled=refresh.disabled=localButton.disabled=connectFolder.disabled=true;
      syncSelection();
      try {
        if(background) {
          if(videoFile.test(background)) await videoFrame(media,background);
          else try {await media.decode();}
          catch {throw Error("Фон недоступен: "+background+". Проверь папку ресурсов Snowy.");}
        }
        const data=sceneData({scene,path:background,exact:true,name:scene.name},pack,{});
        data.name=scene.name;
        data.flags[ID].sourceId=pack.sourceId;
        if(matches().length>1) throw Error("Несколько сцен мира соответствуют этому варианту. Исправление отменено.");
        const previous=existing();
        let doc;
        if(previous) {
          const current=previous.toObject();
          const flag=current.flags[ID];
          if(!background) throw Error("Нет исходного фона для исправления.");
          const level=originalLevel(current,flag,background);
          const update={["flags."+ID+".path"]:background,["flags."+ID+".levelId"]:level._id};
          if(level.background.src!==background) {
            level.background.src=background;
            update.levels=current.levels;
          }
          doc=await previous.update(update);
        } else doc=await CONFIG.Scene.documentClass.create(data,{keepEmbeddedIds:true});
        if(!doc) throw Error("Foundry отменил создание сцены.");
        status.textContent=(previous ? "Исправлены пути: " : "Импортирована: ")+doc.name;
        ui.notifications.info(status.textContent);
      } catch(e) {status.textContent="Ошибка импорта: "+e.message;}
      finally {
        importing=false;
        refresh.disabled=localButton.disabled=connectFolder.disabled=false;
        action.disabled=false; action.textContent=existing() ? "Исправить пути" : "Импорт"; syncSelection();
      }
    });
    action.className="cp-primary"; action.textContent=existing() ? "Исправить пути" : "Импорт";
    status.textContent="";
    return action;
  }
  async function load(pack) {
    if(importing) return;
    releaseVideos(main);
    selected = pack;
    const ticket = ++epoch;
    syncSelection(); main.replaceChildren();
    main.scrollTop=0;
    const heading=node("div","",main);
    heading.className="cp-map-heading";
    node("h3",pack.title,heading);
    status.textContent = "Чтение сцен…";
    if(pack.snowyModule) {
      const content=node("div","",main);
      const controls=node("div","",main);
      controls.className="cp-variants";
      let selection=0, action;
      const labels=pack.variants.map(v=>v.label);
      const buttons=pack.variants.map(v=>button(labels.indexOf(v.label)===labels.lastIndexOf(v.label) ? v.label : v.label+" · "+v.id.slice(0,5),controls,()=>choose(v)));
      async function choose(variant) {
        if(importing) return;
        const request=++selection;
        action?.remove();
        action=null;
        releaseVideos(content);
        content.replaceChildren();
        for(const [i,b] of buttons.entries()) b.setAttribute("aria-pressed",String(pack.variants[i]===variant));
        status.textContent="Чтение сцены…";
        try {
          const raw=await (await responseFor(pack.catalog+"/"+variant.id+".json")).json();
          if(raw._id!==variant.id) throw Error("ID сцены Snowy отличается от записи каталога.");
          if(ticket!==epoch || request!==selection) return;
          const scene=await resolveSnowyMedia(raw,pack);
          if(ticket!==epoch || request!==selection) return;
          action=showSnowy({...pack,sourceId:variant.id,scene},heading,content);
        } catch(e) {
          if(ticket===epoch && request===selection) status.textContent=e.message;
        }
      }
      const query=search.value.trim().toLowerCase();
      await choose(pack.variants.find(v=>v.name.toLowerCase().includes(query)) ?? pack.variants[0]);
      return;
    }
    if(pack.scene) {
      showSnowy(pack,heading);
      return;
    }
    if(pack.fa) { showFa(pack,ticket,heading); return; }
    try {
      let item=recent.get(pack);
      if(!item) item=await readOnce(pack);
      if(ticket!==epoch) return;
      recent.delete(pack); recent.set(pack,item);
      if(recent.size>3) recent.delete(recent.keys().next().value);
      const {options,originalRoot,warnings}=item;
      if(warnings.length) node("p","Предупреждение: "+warnings.join(" · "),main);
      const mediaBox = node("div","",main);
      let preview;
      const info = node("p","",main);
      const controls = node("div","",main);
      controls.className = "cp-variants";
      const importedScene = v => matchImport(game.scenes.contents ?? game.scenes,v,options,pack,originalRoot);
      const baseLabel=node("label","Основа для импорта ",main);
      const baseSelect=node("select","",baseLabel);
      let current, candidates=[];
      function describe() {
        const base=candidates[baseSelect.selectedIndex-1];
        const source=base ?? current.scene;
        info.textContent=current.name+" · Стены: "+(source.walls?.length ?? 0)+" · Источники света: "+(source.lights?.length ?? 0);
        if(base) info.textContent+=" · Проверьте соответствие планировки перед импортом.";
        else if(current.bases) info.textContent+=" · Только фон, без переноса настроек.";
      }
      baseSelect.onchange=describe;
      const importButton = button("Импорт",heading,applyVariant);
      const repairButton = button("Исправить фон и миниатюру",main,applyVariant);
      async function applyVariant() {
        if (importing || !current) return;
        const v = current;
        const selected=withBase(v,candidates[baseSelect.selectedIndex-1]);
        baseSelect.disabled=true;
        importing = true; repairButton.disabled = importButton.disabled = refresh.disabled = connectFolder.disabled = localButton.disabled = true;
        controls.inert = true; syncSelection();
        try {
          let probe;
          if(videoFile.test(v.path)) probe=await videoFrame(preview,v.path);
          else if(preview.complete && preview.naturalWidth) probe=preview;
          else {
            probe = new Image();
            probe.src = route(v.path);
            await probe.decode();
          }
          const thumb = mapThumbnail(probe);
          const existing = importedScene(v);
          if (existing) {
            if(existing.conflict) throw Error("Неоднозначная связь со сценой мира.");
            await repairImport(existing,v,thumb,mediaSize(probe),pack,relocate);
            status.textContent = "Фон и миниатюра проверены: "+existing.name;
            ui.notifications.info(status.textContent);
            return;
          }
          const data = sceneData(selected,pack,mediaSize(probe));
          data.thumb = thumb;
          const doc = await CONFIG.Scene.documentClass.create(data,{keepEmbeddedIds:true});
          if (!doc) throw Error("Foundry отменил создание сцены.");
          ui.notifications.info("Сцена импортирована: "+doc.name);
          status.textContent = "Импортирована: "+doc.name;
        } catch(e) {status.textContent = "Ошибка импорта: "+e.message; console.error(ID,e);}
        finally { importing = false; baseSelect.disabled = refresh.disabled = connectFolder.disabled = localButton.disabled = false; controls.inert = false; syncSelection(); choose(v,true); }
      }
      importButton.className="cp-primary";
      function choose(v,keepStatus=false) {
        if(current!==v) {
          if(current && videoFile.test(current.path)) {
            preview.pause(); preview.removeAttribute("src"); preview.load();
          }
          mediaBox.replaceChildren();
          const video=videoFile.test(v.path);
          const frame=node("div","",mediaBox);
          preview=node(video ? "video" : "img","",frame);
          preview.className="cp-preview";
          if(video) {
            preview.controls=true;
            preview.muted=true;
            preview.playsInline=true;
            preview.loop=true;
            preview.autoplay=true;
            preview.preload="auto";
            preview.setAttribute("aria-label",v.name);
          } else preview.alt=v.name;
          enableViewer(dialog,frame,preview,video);
          current=v;
          candidates=[];
          baseSelect.replaceChildren();
          baseLabel.hidden=true;
          if(v.bases && !importedScene(v)) {
            const media=preview;
            media.addEventListener(video?"loadedmetadata":"load",()=>{
              if(media!==preview) return;
              const choices=baseChoices(v,mediaSize(media));
              candidates=choices.candidates;
              node("option","Только фон",baseSelect);
              for(const scene of candidates) {
                const file=label(bg(scene));
                const text=scene.name && scene.name!==file ? scene.name+" · "+file : file;
                node("option",text,baseSelect);
              }
              baseSelect.selectedIndex=candidates.indexOf(choices.selected)+1;
              baseLabel.hidden=!candidates.length;
              importButton.disabled=importing || !!importedScene(v);
              describe();
            },{once:true});
          }
          preview.src=route(v.path);
        }
        describe();
        for (const [i,b] of [...controls.children].entries()) b.setAttribute("aria-pressed",String(v===options[i]));
        const existing = importedScene(v);
        baseLabel.hidden=!!existing || !candidates.length;
        importButton.disabled = !!existing || (!!v.bases && !baseSelect.options.length);
        importButton.title = existing ? "Уже в сценах мира" : "Импортировать вариант «"+v.name+"»";
        repairButton.hidden = !existing;
        repairButton.disabled = !existing || !!existing.conflict;
        if(existing?.conflict) info.textContent+=" · Найдено неоднозначное совпадение. Проверь варианты и сцены мира.";
        if (!keepStatus) status.textContent = "Вариантов: "+options.length;
      }
      for (const v of options) button(v.name,controls,()=>choose(v));
      variantNames.set(pack,options.map(v=>v.name.toLowerCase()));
      const query=search.value.trim().toLowerCase();
      choose(options.find(v=>query && v.name.toLowerCase().includes(query)) ?? options[0]);
    } catch(e) {
      if(ticket !== epoch) return;
      status.textContent = "Не удалось открыть набор: "+e.message;
      if(e.status===403) connectFolder.focus();
    }
  }
  scan();
}
Hooks.on("renderSceneDirectory",(_app,html)=>{
  if (!game.user.isGM || html.querySelector(".cp-open")) return;
  const target = html.querySelector(".directory-header") ?? html;
  const b = button("Atlas",null,openAtlas);
  b.className = "cp-open";
  target.prepend(b);
});
Hooks.once("ready",()=>{ game.modules.get(ID).api = {open:openAtlas}; });
