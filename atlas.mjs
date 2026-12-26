import {mapsRoot,samePack,ensureMapFolders} from "./library-paths.mjs";
import {loadCatalog} from "./catalog-file.mjs";
import {catalogDialog} from "./catalog-ui.mjs";
import {registerFixPaths} from "./fix-paths.mjs";
import {registerConverter} from "./converter-settings.mjs";
import {variantGallery} from "./gallery.mjs";
import {tagLibrary,matches,czeQuery,locationLinks} from "./czepeku.mjs";
import {vistaLibrary,vistaOptions,resolveMarkers} from "./vista.mjs";
import {showVista} from "./vista-ui.mjs";
import {vistaNavigation} from "./vista-canvas.mjs";
import {tagControls} from "./cze-ui.mjs";
import {diagnosticDialog} from "./diagnostic-ui.mjs";
import {label,mediaProbe} from "./diagnostic-media.mjs";
import {faTargets,linkFaScene,repairFaScene,resumeFaLinks} from "./fa-links.mjs";
import {snowyMedia} from "./snowy-media.mjs";
import {reconcileMedia} from "./media-paths.mjs";
import {enableViewer} from "./viewer.mjs";
import {ID, bg, originalLevel, matchImport, titleOf, mediaFile, videoFile, unpack, variants, baseChoices, withBase, sceneData, repairImport} from "./data.mjs";

import {indexDirectory,forgetFolder,rememberFolder,rememberedFolder,hasRememberedFolder} from "./folder.mjs";
import {readLevelScenes} from "./leveldb.mjs";

import {faRoot} from "./fa.mjs";
import {faModule,faCatalog,moduleBadge,faDownloadPath,faReader,faLayers,faLayerRepairs,inspectFaLayers,nativeImport} from "./fa-library.mjs";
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
let vistaIndex;
async function vistaCatalog() {
  return vistaIndex??=await (await responseFor("modules/"+ID+"/scene-data/czepeku-vistas.json")).json();
}
async function probeVista(path) {
  const video=videoFile.test(path);
  const media=video ? document.createElement("video") : new Image();
  media.src=route(path);
  let timer;
  try {
    if(video) await videoFrame(media,path);
    else await Promise.race([media.decode(),new Promise((_,reject)=>{timer=setTimeout(reject,30000);})]);
    return {size:mediaSize(media),thumb:mapThumbnail(media)};
  } finally {
    clearTimeout(timer);
    media.removeAttribute("src");
    if(video) media.load();
  }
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
  let snapshot,openingCatalog;
  const catalogJSON=async path=>(await responseFor(path)).json();
  const refresh = button("Обновить",head,()=>snapshot && author.name!=="FA" ? manageCatalog() : scan(null,true));
  const manage=button("Каталог",head,manageCatalog);
  manage.setAttribute("aria-label","Каталог");
  const localButton = button("Папки Foundry",head,openFoundryFolder);
  const connectFolder=button("Подключить папку с ПК",head,()=>picker.click());
  const forget=button("Забыть папку",head,async()=>{
    if(importing || !confirm("Удалить сохранённую копию данных Atlas из браузера? Исходные файлы останутся на диске.")) return;
    try {
      await forgetFolder();
      localFiles=loadingFolder=linkedFolder=undefined;
      catalogs.clear();
      await scan(null,true);
    } catch(e) {status.textContent="Не удалось очистить хранилище: "+e.message;}
  });
  forget.hidden=true;
  connectFolder.title="Выбери Data/"+mapsRoot+" на компьютере хоста";
  button("Закрыть",head,()=>{if(!importing) dialog.close();});
  const picker = node("input","",head);
  picker.type = "file";
  picker.webkitdirectory = true;
  picker.hidden = true;
  picker.onchange = () => {if (picker.files.length) scan(Array.from(picker.files)); picker.value = "";};
  localButton.title = "Открыть Data/"+mapsRoot+" в файловом менеджере Foundry";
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
  const filters=tagControls({dialog,aside,node,button,changed(){
    startSearch();
    if(selected && visible(selected)) return load(selected);
    epoch++;
    selected=null;
    clearPreview();
    main.replaceChildren();
    syncSelection();
    filters.home(main);
    status.textContent="";
  }});
  const count=node("div","",aside);
  count.className="cp-count";
  count.setAttribute("aria-live","polite");
  const list = node("nav","",aside);
  const main = node("main","",content);
  let gallery,layerCheck;
  function clearPreview() {
    layerCheck?.abort();
    layerCheck=null;
    gallery?.dispose();
    gallery=null;
    releaseVideos(main);
  }
  const status = node("footer","",dialog);
  status.setAttribute("role","status");
  let packs = [], selected, localFiles, epoch = 0;
  let linkedFolder,loadingFolder;
  async function loadLinkedFolder() {
    if(!linkedFolder || localFiles) return;
    loadingFolder??=rememberedFolder();
    const files=await loadingFolder;
    if(linkedFolder) localFiles??=files;
  }
  let scanErrors=[];
  const check=button("Диагностика вкладки",bar,()=>{
    if(importing || !game.user.isGM || dialog.querySelector(".cp-check")) return;
    stopSearch();
    filterList();
    const modules={};
    for(const id of ["monks-active-tiles","tagger",faModule]) {
      const mod=game.modules.get(id);
      modules[id]=mod?.active ? mod.version : null;
    }
    diagnosticDialog(dialog,{
      onClose:()=>{if(dialog.open && (search.value.trim() || filters.tags.length)) startSearch();},
      packs:[...new Set(packs.filter(p=>!p.missing).flatMap(p=>p.vista ? p.jobs.map(j=>j.pack) : [p.annualPack??p]))],scanErrors,
      readFa,faDirectory:author.name==="FA" ? faDownloadPath(game) : undefined,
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
    scanning?.abort(); stopSearch(); epoch++; clearPreview(); dialog.remove();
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
    const pending=!snapshot && (query || filters.tags.length) ? packs.filter(pack=>!pack.missing && (!filters.library || filters.inScope(pack)) && !pack.vista && !pack.fa && !pack.snowyModule && !pack.scene && !variantNames.has(pack)) : [];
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
            indexOptions(pack,options);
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
  function indexOptions(pack,options) {
    variantNames.set(pack,options.map(v=>v.name.toLowerCase()));
    if(filters.library) pack.facets=filters.library.details(pack,options);
    else pack.facets=options.map(v=>({name:v.name,text:v.name.toLowerCase(),tags:[]}));
  }
  search.oninput = startSearch;
  async function openFoundryFolder() {
    const root=mapsRoot;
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
      const pack=packs.find(p=>p.vista ? p.overview.some(j=>path===j.pack.root || path.startsWith(j.pack.root+"/"))
        : path===p.root || path.startsWith(p.root+"/"));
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
  let readFa,czeIndex,related,scanning;
  const faList=path=>path.startsWith(mapsRoot+"/FA/") ? libraryList(path) : browse(path);
  async function followLocation({section,slug}) {
    if(importing || !game.user.isGM || author.name!=="Czepeku") return;
    if(category!==section) {
      category=section;
      const expected=epoch+1;
      await scan();
      if(expected!==epoch || !dialog.open) return;
    }
    const target=packs.find(p=>p.reference?.slug===slug);
    if(!target) return;
    if(!visible(target)) {
      search.value="";
      filters.reveal(target);
      startSearch();
    }
    list.children[packs.indexOf(target)]?.scrollIntoView({block:"nearest"});
    return load(target);
  }
  function relatedLocations(pack) {
    if(!related || !pack.reference || author.name!=="Czepeku") return;
    const links=related(category,pack.reference.slug);
    if(!links.length) return;
    const group=node("div","",main);
    group.className="cp-related";
    node("span","Связанные локации",group);
    for(const link of links) {
      const prefix=link.section===category ? "" : link.section==="Maps" ? "Карта · " : "Сцена · ";
      const b=button(prefix+link.title,group,()=>followLocation(link));
      const known=link.section===category ? packs : catalogs.get(author.root+"/"+link.section)?.packs;
      const target=known?.find(p=>p.reference?.slug===link.slug);
      if(target?.missing) {
        b.className="cp-absent";
        b.title="Нет локально · Открыть в каталоге";
      }
    }
  }
  let foldersReady;
  let resolveSnowyMedia=snowyMedia(libraryList);
  const pendingNames=items=>{
    const ids=new Set(items.flatMap(item=>item.paths.map(path=>path.split(".")[1])));
    return [...ids].map(id=>packs.find(p=>p.id===id)?.title ?? id).join(", ");
  };
  const readVista=pack=>vistaOptions(pack,readOnce,libraryList);
  function manageCatalog() {
    if(importing || !game.user.isGM || dialog.querySelector(".cp-check")) return;
    stopSearch();
    filterList();
    catalogDialog({dialog,node,button,current:snapshot,picker:foundry.applications.apps.FilePicker,
      json:catalogJSON,list:libraryList,text:fileText,read:readVariants,done(next) {
        if(!dialog.open) return;
        if(next===undefined) return startSearch();
        snapshot=next;
        scan(null,true,true);
      }});
  }
  async function czeSection(author,section) {
    const key=author.root+"/"+section;
    if(catalogs.has(key)) return catalogs.get(key);
    const saved=snapshot?.library.get(key);
    const entry=saved ? {packs:saved.map(p=>({...p})),errors:[]} : await discoverLibrary(author,section,libraryList,fileText);
    for(const pack of entry.packs) if(pack.manifest) pack.title=titleOf(pack.manifest);
    if(section!=="Vista") {
      entry.library=tagLibrary(czeIndex,section,entry.packs);
      entry.packs=entry.library.packs;
    }
    return entry;
  }
  async function scan(files,force=false,keepCatalog=false) {
    if(importing) return;
    stopSearch();
    clearPreview();
    scanning?.abort();
    const {signal}=scanning=new AbortController();
    const ticket = ++epoch;
    manage.disabled=check.disabled=true;
    scanErrors=[];
    forget.disabled=refresh.disabled = connectFolder.disabled = localButton.disabled = true;
    const fa=author.name==="FA";
    sections.hidden=connectFolder.hidden=localButton.hidden=fa;
    if(author.name!=="Czepeku") filters.init(null);
    aside.inert=true;
    const refocus=sections.contains(document.activeElement);
    sections.inert=true;
    main.replaceChildren(); list.replaceChildren();
    status.textContent = "Поиск в "+author.name+"/"+category+"…";
    packs=[]; selected=null; count.textContent="Загрузка…";
    if(force || Array.isArray(files)) {
      if(!keepCatalog && !fa) snapshot=null;
      resolveSnowyMedia=snowyMedia(libraryList);
      recent.clear();
      deniedPacks.clear();
      pendingReads=new WeakMap();
      catalogs.clear();
    }

    let warning = "",initialVista;
    const sectionErrors=[];
    try {
      try {
        const picker=foundry.applications.apps.FilePicker;
        if(snapshot===undefined) {
          openingCatalog??=loadCatalog(picker,catalogJSON);
          try { snapshot=await openingCatalog; }
          catch { snapshot=null;warning=" · Каталог не читается. Используется сканирование папок."; }
        }
        if(!snapshot) {
          foldersReady??=ensureMapFolders(picker);
          await foldersReady;
        }
      } catch {
        foldersReady=null;
        warning=" · Проверь права на папки или создай Data/"+mapsRoot+" вручную.";
      }
      if(ticket!==epoch) return;
      if(!fa) {
        if (Array.isArray(files)) {
          localFiles = await indexDirectory(files);
          try { await rememberFolder(localFiles); }
          catch(e) { warning = " · Папка запомнена только до перезагрузки страницы"; console.warn(ID,e); }
        } else if(snapshot) linkedFolder??=await hasRememberedFolder();
        else localFiles = await rememberedFolder();
        if(localFiles) linkedFolder=true;
      }
      if(ticket!==epoch) return;
      if(author.name==="Snowy") {
        const groups=snapshot?.years ?? await snowySections(author,libraryList,fileText,sectionErrors);
        if(ticket!==epoch) return;
        snowRoots=groups;
        const years=[...groups.keys()].sort((a,b)=>/^\d{4}$/.test(a) && /^\d{4}$/.test(b) ? b.localeCompare(a) : a.localeCompare(b,"ru",{numeric:true}));
        if(!years.includes(category)) category=years[0] ?? "";
        drawSections(years);
        if(!category) {
          count.textContent="Карт · 0";
          node("p","Распакуй годовые модули в Data/"+mapsRoot+"/Snowy/ и нажми «Обновить».",main);
          status.textContent="";
          return;
        }
      } else drawSections(fa ? [] : ["Maps","Scenes","Vista"]);
      const key=fa ? "FA" : author.root+"/"+category;

      let entry=catalogs.get(key);
      if(!entry) {
        if(fa) {
          let data=[];
          try { data=await (await responseFor(faRoot+"/index.json")).json(); }
          catch(e) {
            if(!game.modules.get(faModule)?.active) throw e;
            sectionErrors.push("FA/index.json — встроенный каталог недоступен.");
          }
          status.textContent="Проверка локальных карт FA…";
          const localIds=force && !keepCatalog ? undefined : snapshot?.localFA;
          entry=await faCatalog(game,data,{browse:faList,localIds,signal});
          if(ticket!==epoch) return;
          readFa=faReader({browse:faList,downloadPath:faDownloadPath(game),
            json:async(path,signal)=>(await responseFor(path,signal)).json()});
        } else if(author.name==="Czepeku") {
          try { czeIndex??=await (await responseFor("modules/"+ID+"/scene-data/czepeku-tags.json")).json(); }
          catch(e) {
            if(category==="Vista") throw e;
            warning+=" · Справочник Czepeku недоступен. Теги подобраны по названиям.";
          }
          if(czeIndex && !related) {
            try { related=locationLinks(czeIndex,await catalogJSON("modules/"+ID+"/scene-data/czepeku-links.json")); }
            catch { warning+=" · Связи Czepeku недоступны."; }
          }
          if(ticket!==epoch) return;
          if(category==="Vista") {
            const sections={},errors=[];
            for(const section of ["Maps","Scenes","Vista"]) {
              const data=await czeSection(author,section);
              if(ticket!==epoch) return;
              sections[section]=data.packs;
              const root=author.root+"/"+section;
              // An absent section is normal for partial collections.
              errors.push(...data.errors.filter(err=>!err.startsWith(root+" — ")));
              if(section!=="Vista" && !data.errors.length) catalogs.set(root,data);
            }
            const library=vistaLibrary(await vistaCatalog(),czeIndex,sections,related);
            await resolveMarkers(library.packs,readVista);
            entry={packs:library.packs,library,errors};
          } else entry=await czeSection(author,category);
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
        } else if(snapshot && author.name==="Snowy") {
          const saved=snapshot.library.get(snowRoots.get(category));
          entry={packs:saved.map(p=>({...p})),errors:[]};
          for(const pack of entry.packs) {
            const names=pack.images?.map(path=>path.split("/").pop().toLowerCase()) ?? [];
            variantNames.set(pack,names);
          }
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
      filters.init(entry.library,category);
      const errors=[...sectionErrors,...entry.errors];
      scanErrors=errors.map(error=>({code:"folder_unavailable",folder:label(error.split(" — ")[0])}));
      drawList();
      status.textContent=(errors.length ? "Пропущено папок: "+errors.length+" · "+errors[0] : "")+warning;
      search.placeholder=entry.library ? "Поиск карт, вариантов и тегов" : "Поиск карт и вариантов";
      if(entry.library) {
        if(category==="Vista") initialVista=packs.find(p=>!p.missing && visible(p));
        if(!initialVista) filters.home(main);
      }
      else if(fa) {
        node("h4","Forgotten Adventures",main);
        const local=packs.filter(p=>p.local).length,installed=packs.filter(moduleBadge).length;
        node("p","Локальные карты · "+local+"   /   Из модуля FA · "+installed,main);
        node("p","Метка FA обозначает карты из модуля без найденной локальной копии. Свои карты храни в Data/"+mapsRoot+"/FA/fa_battlemaps/Maps/ с исходной вложенностью.",main);
        faDownloader(main);
      }
      else node("p",packs.length ? "Выбери карту в списке." : "Добавь набор в Data/"+mapsRoot+"/"+author.name+"/"+category+" и нажми «Обновить».",main);
      if(Array.isArray(files) && !errors.length) status.textContent="Папка подключена"+warning;
    } catch(e) {
      if(ticket!==epoch) return;
      filters.init(null);
      scanErrors=[{code:"catalog_unavailable",status:e.status}];
      count.textContent="Каталог недоступен"; packs = []; status.textContent = "Ошибка сканирования: "+e.message+(fa ? "" : " · На компьютере хоста можно выбрать папку Data/"+mapsRoot+" вручную.");
    } finally {
      if(ticket===epoch) {
        aside.inert=false;
        forget.hidden=fa || !linkedFolder;
        connectFolder.textContent=linkedFolder ? "Переподключить папку" : "Подключить папку с ПК";
        manage.disabled=check.disabled=false;
        manage.classList.toggle("cp-catalog-on",!!snapshot);
        manage.title=snapshot ? "Каталог от "+new Date(snapshot.created).toLocaleString("ru-RU") : "Сохранить каталог для быстрого запуска";
        forget.disabled=false;
        sections.inert=false;
        if(refocus && !sections.hidden) sections.querySelector('[aria-selected="true"]')?.focus();
        refresh.disabled = connectFolder.disabled = localButton.disabled = false;
        if(initialVista) load(initialVista);
      }
    }
  }
  async function libraryList(path) {
    if(linkedFolder && !localFiles) await loadLinkedFolder();
    let tree=localFiles && localTrees.get(localFiles);
    if(localFiles && !tree) {
      tree=new Map();
      for(const key of localFiles.keys()) {
        let child=key, isFile=true;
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
    const message="Foundry закрыл доступ к файлам компендиума. Нажми «Подключить папку с ПК» и выбери папку Data/"+mapsRoot+".";
    if(deniedPacks.has(key)) throw Object.assign(Error(message),{status:403});
    try{return await responseFor(path);}catch(e){
      if(e.status!==403) throw e;
      deniedPacks.add(key);throw Object.assign(Error(message),{status:403});
    }
  }
  function hasLocalPack(path) { return localFiles?.has(path+"/module.json"); }
  async function fileText(path) {
    const file=localFiles?.get(path);
    return file ? file.text() : (await (/\.db$/i.test(path)?readPackFile(path):responseFor(path))).text();
  }
  async function fileBytes(path) {
    const file=localFiles?.get(path);
    const source=file ?? await readPackFile(path);
    return new Uint8Array(await source.arrayBuffer());
  }
  function syncSelection() {
    manage.disabled=check.disabled=importing;
    aside.inert=importing;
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
      if(pack.vista && !pack.missing) {
        const total=pack.points.filter(p=>p.targets.length).length;
        node("small",total+" / "+pack.points.length,row).className="cp-vista-count";
        row.setAttribute("aria-label",pack.title);
      }
      if(moduleBadge(pack)) {
        row.className="cp-fa-module";
        row.setAttribute("aria-label",pack.title);
      }
      if(pack.missing) {
        row.className="cp-unowned";
        row.setAttribute("aria-label",pack.title+" · Нет локально");
      }
      row.title=pack.title+(pack.missing ? " · Нет локально" : moduleBadge(pack) ? " · FA Battlemaps" : pack.local ? " · Локальные файлы" : "");
    }
    syncSelection();
    startSearch();
  }
  function visible(pack,query=search.value.trim().toLowerCase()) {
    if(filters.library) {
      const rest=czeQuery(pack,query);
      return filters.inScope(pack) && pack.facets.some(v=>(filters.showAll || !v.missing) && matches(v,filters.tags,rest));
    }
    return pack.title.toLowerCase().includes(query) || variantNames.get(pack)?.some(name=>name.includes(query));
  }
  function filterList() {
    const query=search.value.trim().toLowerCase();
    let shown=0,total=0;
    for(const [i,row] of Array.from(list.children).entries()) {
      if(!filters.library || filters.inScope(packs[i])) total++;
      row.hidden=!visible(packs[i],query);
      if(!row.hidden) shown++;
    }
    const label=author.name!=="Czepeku" || category==="Maps" ? "Карт" : category==="Vista" ? "Vista" : "Сцен";
    count.textContent=label+" · "+(query || filters.tags.length ? shown+" из " : "")+total+(indexing ? " · Поиск по вариантам…" : skipped ? " · Не проверено наборов: "+skipped : "");
  }
  function faDownloader(parent) {
    const menu=game.settings?.menus?.get(faModule+".show-asset-downloader");
    if(!game.modules.get(faModule)?.active || !menu?.type) return;
    button("Открыть загрузчик FA Battlemaps",parent,async()=>{
      if(importing || !game.user.isGM) return;
      try {
        await new menu.type().render({force:true});
        dialog.close();
      } catch(e) {status.textContent="Не удалось открыть FA Battlemaps · "+e.message;}
    });
  }
  async function showFa(pack,ticket,heading) {
    let source;
    try { source=await readFa(pack); }
    catch(e) {
      if(ticket===epoch) status.textContent="Не удалось прочитать сцену FA: "+e.message;
      return;
    }
    if(ticket!==epoch) return;
    const {raw,data:template,live}=source;
    if(pack.local!==source.local) {
      pack.local=source.local;
      const row=list.children[packs.indexOf(pack)];
      row.classList.toggle("cp-fa-module",moduleBadge(pack));
      row.title=pack.title+(pack.local ? " · Локальные файлы" : moduleBadge(pack) ? " · FA Battlemaps" : "");
    }
    node("p",source.local ? "Локальные файлы · Data/"+mapsRoot+"/FA" : live ? "FA Battlemaps · установленный модуль" : source.fallback ?
      "Сцена модуля недоступна · использована встроенная копия" : "Встроенный каталог FA",main);
    const box=node("div","",main);
    const preview=node("img","",box);
    preview.className="cp-preview"; preview.alt=pack.title;
    const {close:closeViewer}=enableViewer(dialog,box,preview,false);
    const hint=node("p","",main);
    const unavailable=node("p","",main);
    preview.onerror=()=>{
      if(ticket!==epoch) return;
      closeViewer();
      box.hidden=true;
      unavailable.textContent="Изображение недоступно: "+(source.preview || "нет фона")+". Проверь локальные файлы и нажми «Обновить».";
      if(!existing()) action.title="Импортировать настройки сцены без изображения";
    };
    node("p","Уровни: "+template.levels.length+" · Тайлы: "+(template.tiles?.length??0)+" · Стены: "+(template.walls?.length??0)+" · Свет: "+(template.lights?.length??0),main);
    const layers=faLayers(template);
    const absent=layers.filter(l=>source.missing.has(l.src));
    if(layers.length) {
      const trees=layers.filter(l=>l.tile);
      node("p","Передний план: "+(layers.length-trees.length)+" · Тайлы деревьев: "+trees.length+
        (absent.length ? " · Не найдены файлы: "+[...new Set(absent.map(l=>label(l.src)))].join(", ") :
          " · В превью виден только фон. На холсте проверь видимость верхних слоёв и перекрытие токенами."),main);
    }
    if(source.missing.size) node("p","В списках файлов не найдено ресурсов: "+source.missing.size+". Для проверки запусти диагностику вкладки.",main);
    const missing=["monks-active-tiles","tagger"].filter(id=>!game.modules.get(id)?.active);
    if(missing.length) node("p","Для авторских автоматизаций включи: "+missing.join(", "),main);
    const existing=()=>game.scenes.find(s=>s.flags?.[ID]?.author==="FA" && s.flags[ID].sourceId===pack.id);
    const world=()=>game.scenes.contents ?? game.scenes;
    const action=button("Импорт",heading,()=>apply(false));
    const repair=button("Проверить связи",heading,()=>apply(true));
    const native=()=>nativeImport(world(),pack.id);
    if(layers.length) {
      const report=node("p","",main);
      report.setAttribute("role","status");
      const inspect=button("Проверить кроны и передний план",main,async()=>{
        if(importing || layerCheck) return;
        const controller=layerCheck=new AbortController();
        inspect.disabled=true;
        report.textContent="Проверяю изображения слоёв…";
        try {
          const targets=faTargets(world());
          if(targets.get(pack.id)===null) throw Error("Несколько импортов в мире. Выбери одну копию для проверки.");
          const doc=targets.get(pack.id) ?? native();
          const probe=mediaProbe({deep:true,browse,route,signal:controller.signal,faDirectory:faDownloadPath(game)});
          const r=await inspectFaLayers(template,doc?.toObject()??template,probe);
          if(controller.signal.aborted) return;
          const lines=[doc ? "Сцена мира" : "Перед импортом","Открыто файлов "+(r.checked-r.failed.size)+" из "+r.checked];
          if(r.absent) lines.push("Слоёв без изображения или удалённых "+r.absent);
          if(r.hidden) lines.push("Скрытых или полностью прозрачных тайлов "+r.hidden);
          if(r.occlusion) lines.push("У "+r.occlusion+" тайлов меняется прозрачность при перекрытии. Проверь вид без выбранного токена.");
          for(const [src,error] of r.failed) lines.push(label(src)+" ("+error+")");
          if(!r.failed.size && !r.absent) lines.push("Файлы читаются. Проверь активный уровень и показ верхних слоёв на холсте.");
          report.textContent=lines.join(" · ");
        } catch(e) {
          if(!controller.signal.aborted) report.textContent=e.message;
        } finally {
          if(controller===layerCheck) layerCheck=null;
          inspect.disabled=false;
        }
      });
      inspect.title="Открыть изображения слоёв по одному без изменения сцены";
    }
    const fix=button("Исправить пути к кронам и переднему плану",main,async()=>{
      if(importing) return;
      const doc=faTargets(world()).get(pack.id);
      if(!doc) return;
      const patches=faLayerRepairs(doc.toObject(),source);
      if(!patches.tiles.length && !patches.levels.length) return;
      importing=true;
      refresh.disabled=repair.disabled=fix.disabled=true;
      syncSelection();
      try {
        if(patches.levels.length) await doc.updateEmbeddedDocuments("Level",patches.levels);
        if(patches.tiles.length) await doc.updateEmbeddedDocuments("Tile",patches.tiles);
        status.textContent="Обновлены пути FA · Тайлы: "+patches.tiles.length+" · Уровни: "+patches.levels.length;
      } catch(e) {status.textContent="Ошибка обновления FA: "+e.message;}
      finally {
        importing=refresh.disabled=repair.disabled=fix.disabled=false;
        syncSelection();
        updateButton();
      }
    });
    async function apply(repairing) {
      if(importing || !!existing()!==repairing || (!repairing && native())) return;
      importing=true;
      refresh.disabled=action.disabled=repair.disabled=true;
      syncSelection();
      let created;
      try {
        const data=structuredClone(template);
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
      const doc=faTargets(world()).get(pack.id);
      const patches=doc && faLayerRepairs(doc.toObject(),source);
      fix.hidden=!patches || (!patches.tiles.length && !patches.levels.length);
      action.disabled=!!existing() || !!native();
      repair.hidden=!existing();
      if(native() && !existing()) hint.textContent="Уже импортирована через FA Battlemaps.";
      const pending=existing()?.flags?.[ID]?.pending;
      if(pending?.length) hint.textContent="Ожидаются связанные сцены: "+pendingNames(pending);
      if(action.disabled) action.title="Уже в сценах мира";
    }
    updateButton();
    faDownloader(main);
    if(source.preview && !source.missing.has(source.preview)) preview.src=route(source.preview);
    else preview.onerror();
    status.textContent="";
  }
  async function readVariants(pack,annual=false,diagnostic=false) {
    if(pack.fromCatalog) {
      await loadLinkedFolder();
      const manifest=JSON.parse(await fileText(pack.root+"/module.json"));
      pack={...pack,manifest};
    }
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
          !localFiles?.has(pack.root+"/packs/maps/CURRENT")) {
        const exported=await responseFor("modules/"+ID+"/scene-data/czepeku-67-beached-kraken-1.0.2.json");
        scenes.push(...await exported.json());
        continue;
      }
      const declared=pack.root+"/"+path;
      const legacy=/\.db$/i.test(path);
      const dir=legacy ? declared.slice(0,-3) : declared.replace(/\/$/,"");

      if(hasLocalPack(pack.root)) {
        const legacyFile=legacy && localFiles.get(declared);
        if(legacyFile && !localFiles.has(dir+"/CURRENT")) {
          scenes.push(...unpack(await legacyFile.text()));
        } else {
          const prefix=dir+"/";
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
      if(legacy && !localFiles?.has(dir+"/CURRENT")) {
        let useDirectory=false;
        if(!localFiles?.has(declared)) {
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
      if (localFiles?.has(dir+"/CURRENT")) {
        names=[...localFiles.keys()].filter(k=>k.startsWith(dir+"/")).map(k=>k.split("/").pop());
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
    const matches=()=>game.scenes.filter(s=>samePack(s.flags?.[ID]?.pack,pack.root) && s.flags[ID].sourceId===pack.sourceId);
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
          const update={["flags."+ID+".pack"]:pack.root,["flags."+ID+".path"]:background,["flags."+ID+".levelId"]:level._id};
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
    clearPreview();
    selected = pack;
    const ticket = ++epoch;
    syncSelection(); main.replaceChildren();
    main.scrollTop=0;
    const heading=node("div","",main);
    heading.className="cp-map-heading";
    node("h3",pack.title,heading);
    status.textContent = "Чтение сцен…";
    if(pack.vista) {
      const query=czeQuery(pack,search.value.trim());
      return showVista({dialog,main,heading,status,row:pack,showAll:filters.showAll,node,button,route,
        active:()=>ticket===epoch,read:readVista,probe:probeVista,releaseVideos,refreshCanvas,
        matchPoint:p=>p.targets.some(j=>j.pack.facets.some(f=>matches({...f,text:j.title.toLowerCase()+" "+f.text},filters.tags,query))),
        lock(value) {
          importing=forget.disabled=refresh.disabled=connectFolder.disabled=localButton.disabled=value;
          tabs.inert=sections.inert=value;
          syncSelection();
        }});
    }
    relatedLocations(pack);
    if(pack.missing) {
      filters.catalogPage(main,pack,search.value.trim());
      status.textContent="";
      return;
    }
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
    if(pack.annualPack) {
      try {
        const {scenes,warnings,originalRoot}=await readVariants(pack.annualPack,true);
        if(ticket!==epoch) return;
        const scene=scenes.find(s=>s._id===pack.sourceId);
        if(!scene) throw Error("Сцена отсутствует. Пересобери каталог.");
        showSnowy({...pack,scene,warnings,originalRoot},heading);
      } catch(e) { if(ticket===epoch) status.textContent=e.message; }
      return;
    }
    if(pack.scene) {
      showSnowy(pack,heading);
      return;
    }
    if(pack.fa) return showFa(pack,ticket,heading);
    try {
      let item=recent.get(pack);
      if(!item) item=await readOnce(pack);
      if(ticket!==epoch) return;
      recent.delete(pack); recent.set(pack,item);
      if(recent.size>3) recent.delete(recent.keys().next().value);
      const {options,originalRoot,warnings}=item;
      indexOptions(pack,options);
      filterList();
      if(warnings.length) node("p","Предупреждение: "+warnings.join(" · "),main);
      const tags=node("div","",main);
      const frame=node("div","",main);
      const viewer=enableViewer(dialog,frame);
      let preview;
      const controls = node("div","",main);
      controls.className = "cp-gallery";
      const info = node("p","",main);
      info.className="cp-info";
      const importedScene = v => matchImport(game.scenes.contents ?? game.scenes,v,options,pack,originalRoot);
      const baseLabel=node("label","Основа для импорта ",main);
      const baseSelect=node("select","",baseLabel);
      let current, candidates=[];
      function describe() {
        const base=candidates[baseSelect.selectedIndex-1];
        const source=base ?? current.scene;
        info.textContent=(current.imageOnly && !base ? "Фон" : "Сцена")+" · Стены "+(source.walls?.length ?? 0)+" · Свет "+(source.lights?.length ?? 0);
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
        tags.inert = controls.inert = true; syncSelection();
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
            status.textContent = "Фон и миниатюра проверены: "+existing.scene.name;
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
        finally { importing = false; baseSelect.disabled = refresh.disabled = connectFolder.disabled = localButton.disabled = false; tags.inert = controls.inert = false; syncSelection(); choose(v,true); }
      }
      importButton.className="cp-primary";
      function choose(v,keepStatus=false) {
        if(importing || ticket!==epoch) return;
        if(current!==v) {
          if(current && videoFile.test(current.path)) {
            preview.pause(); preview.removeAttribute("src"); preview.load();
          }
          preview?.remove();
          const video=videoFile.test(v.path);
          preview=node(video ? "video" : "img","",frame);
          frame.prepend(preview);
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
          viewer.setMedia(preview,video);
          current=v;
          const media=preview;
          media.onerror=()=>{
            if(ticket===epoch && media===preview) status.textContent="Не удалось открыть вариант · "+label(v.path);
          };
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
        gallery.select(v,preview);
        filters.renderTags(tags,pack.facets[options.indexOf(v)].tags);
        const existing = importedScene(v);
        baseLabel.hidden=!!existing || !candidates.length;
        importButton.disabled = !!existing || (!!v.bases && !baseSelect.options.length);
        importButton.title = existing ? "Уже в сценах мира" : "Импортировать вариант «"+v.name+"»";
        repairButton.hidden = !existing;
        repairButton.disabled = !existing || !!existing.conflict;
        if(existing?.conflict) info.textContent+=" · Найдено неоднозначное совпадение. Проверь варианты и сцены мира.";
        if (!keepStatus) status.textContent = "Вариантов "+options.length+(options.length>1 ? " · Листай стрелками ← → и в увеличенном виде" : "");
      }
      gallery=variantGallery({frame,controls,options,facets:pack.facets,tags:filters.tags,choose,node,button,route,locked:()=>importing});
      const query=filters.library ? czeQuery(pack,search.value.trim()) : search.value.trim();
      const match=pack.facets.findIndex(v=>matches(v,filters.tags,query));
      choose(options[match] ?? options[pack.facets.findIndex(v=>matches(v,filters.tags))] ?? options[0]);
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
const refreshCanvas=vistaNavigation({catalog:vistaCatalog,node,button});
Hooks.once("init",registerFixPaths);
Hooks.once("init",()=>{if(!game.settings.menus?.has("vtt-media-converter.converter")) registerConverter(ID);});
Hooks.once("ready",()=>{ game.modules.get(ID).api = {open:openAtlas}; });
