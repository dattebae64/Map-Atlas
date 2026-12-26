from playwright.sync_api import sync_playwright
from pathlib import Path
import json
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True)
 page=b.new_page()
 page.set_default_timeout(3400)
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 def route(r):
  path=r.request.url.split('audit.invalid/')[-1].removeprefix('modules/map-atlas/')
  if not path:return r.fulfill(body='<link rel="stylesheet" href="/atlas.css"><body></body>',content_type='text/html')
  if path.endswith(('.mjs','.json','.css')) and Path(path).is_file():
   return r.fulfill(body=Path(path).read_bytes(),content_type='text/javascript' if path.endswith('.mjs') else 'application/json' if path.endswith('.json') else 'text/css')
  if path.endswith('Mixed/module.json'):
   return r.fulfill(json={'id':'mixed','title':'Mixed','packs':[{'type':'Scene','path':'packs/test.db'}]})
  if path.endswith('Mixed/map-atlas-scene-index.json'):
   source={'_id':'base','name':'Brothel','width':100,'height':100,'walls':[{'_id':'w','c':[0,0,2,2]}],'img':'modules/mixed/maps/Brothel_Original_Day.jpg'}
   return r.fulfill(json={'format':1,'packs':{'packs/test.db':{'text':json.dumps(source)}}})
  if path.endswith('denied.jpg'):return r.fulfill(status=403)
  if path.endswith('invalid.jpg'):return r.fulfill(body='not a JPEG',content_type='image/jpeg')
  if path.endswith('Test.png'):return r.fulfill(status=404)
  if path.endswith('/fa_foresttown/Maps/BG.png'):return r.fulfill(body='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>',content_type='image/svg+xml')
  if path.startswith(('FA/','Atlas/Maps/FA/')):return r.fulfill(status=404)
  return r.fulfill(body='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>',content_type='image/svg+xml')
 page.route('**/*',route)
 page.goto('https://audit.invalid/')
 js=page.evaluate
 snow=json.load(open('scene-data/Snowy/snowystar-year-1-content/groups.json'))
 paths=[json.load(open('scene-data/Snowy/snowystar-year-1-content/'+v['id']+'.json'))['levels'][0]['background']['src'].lstrip('/').replace('modules/','Atlas/Maps/Snowy/') for g in snow for v in g['variants']]
 js("""async paths=>{
 window.Hooks={on(){},once(n,f){f()}};
 window.mod={version:'1.18.1'};window.game={settings:{registerMenu(id,key,menu){
  if(id==='map-atlas' && key==='fix-paths') window.fixMenu=menu;
  if(id==='map-atlas' && key==='converter') window.converterMenu=menu;
 }},version:'14.test',user:{isGM:false},scenes:[],modules:{get:id=>id==='map-atlas'?mod:null}};
 window.ui={notifications:{info(){},warn(){}}};
 window.CONFIG={Scene:{documentClass:{async create(data){
  if(window.hold) await new Promise(resolve=>window.finishImport=resolve);
  const d={...data,_id:data._id??'NEW',toObject:()=>structuredClone(data),update:async patch=>{
    window.patch=patch;
    for(const change of patch.levels??[]){
      const level=data.levels.find(l=>l._id===change._id);
      if(change.background) level.background.src=change.background.src;
    }
    if(patch.flags) data.flags['map-atlas']=patch.flags['map-atlas'];
    return d;
  }};game.scenes.push(d);return d}}}};
 window.ext='.jpg';window.foundry={utils:{getRoute:p=>'/'+p,randomID:()=>'sampleLevel00000',diffObject:(prev,next)=>next},applications:{api:{ApplicationV2:class{}},apps:{FilePicker:{async browse(src,p){
 const root='Atlas/Maps/Czepeku/Maps';
 return {dirs:p===root?[root+'/Demo']:[],files:p===root+'/Demo'?[p+'/Test'+ext]:p.endsWith('/maps')?paths:[]}
 }}}}};
 await import('/atlas.mjs');mod.api.open()
 }""",paths)
 assert not page.locator('dialog').count()
 js('game.user.isGM=true;mod.api.open()')
 def click(name):page.get_by_role('button',name=name,exact=True).first.click()
 def tab(name):page.get_by_role('tab',name=name,exact=True).click()
 def row():page.locator('nav button:visible').first.click()
 def wait(n):page.wait_for_function('n=>game.scenes.length===n',arg=n)
 click('Demo')
 assert page.locator('main img').get_attribute('src')=='/Atlas/Maps/Czepeku/Maps/Demo/Test.jpg'
 page.locator('main img').click();page.keyboard.press('Escape')
 assert js('document.querySelector("dialog").open && !document.querySelector(":popover-open")')
 js('window.hold=true')
 click('Импорт')
 page.wait_for_function('!!window.finishImport')
 page.keyboard.press('Escape')
 click('Закрыть')
 assert js('document.querySelector("dialog").open')
 js('window.hold=false;window.finishImport()')
 wait(1)
 js("ext='.webp'");click('Обновить');click('Demo')
 click('Исправить фон и миниатюру')
 page.wait_for_function('game.scenes[0].levels[0].background.src.endsWith(".webp")')
 assert js('game.scenes.length===1')
 assert page.locator('.cp-primary').is_disabled()
 print('Czepeku converted',js('game.scenes.map(s=>s.flags["map-atlas"].path)'))
 page.get_by_role('tab',name="Czepeku",exact=True).press('ArrowRight')
 assert page.get_by_role('tab',name='FA',exact=True).get_attribute('aria-selected')=='true'
 row();page.wait_for_selector('main p:text("Изображение недоступно")');click('Импорт');wait(2)
 assert page.locator('.cp-primary').is_disabled()
 print('FA no media',js('game.scenes.at(-1).name'))
 tab('Snowy');row();click('Импорт');wait(3)
 js("""()=>{window.patch=null;let s=game.scenes.at(-1);s.levels[0].background.src='worlds/demo/my-custom.webp'}""")
 click('Исправить пути');page.wait_for_selector('footer:text("Пользовательские настройки сохранены")')
 assert js('!window.patch && game.scenes.at(-1).levels[0].background.src==="worlds/demo/my-custom.webp"')
 print('Snowy preserved custom background')
 page.locator('input[type=search]').fill('non-existing-32uorj')
 assert not page.locator('nav button:visible').count()
 tab('Czepeku')
 click('Demo')
 page.on('dialog',lambda dialog:dialog.accept())
 js("""async()=>{const f=await import('/folder.mjs');await f.rememberFolder(new Map([['Atlas/Maps/Czepeku/Maps/Pack/sample.webp',null]]))}""")
 click('Обновить')
 click('Забыть папку')
 page.wait_for_selector('button:text("Забыть папку")',state='hidden')
 assert js("async()=>!(await (await import('/folder.mjs')).rememberedFolder())")
 def diagnose(deep=False,stop=False):
  click('Диагностика вкладки')
  if deep:page.locator('.cp-check input').check()
  click('Начать проверку')
  if stop:click('Остановить')
  with page.expect_download() as downloaded: click('Скачать JSON')
  report=json.loads(downloaded.value.path().read_text())
  if report['summary']['errors']:
   click('Повторить только ошибки')
   with page.expect_download() as downloaded: click('Скачать JSON')
   retry=json.loads(downloaded.value.path().read_text())
   assert retry['selectionComplete'] and retry['scope']=='retry' and not retry['complete']
   assert retry['summary']['scenes']==report['summary']['errors']
  page.locator('.cp-check').get_by_role('button',name='Закрыть',exact=True).click()
  page.wait_for_selector('.cp-check',state='detached')
  return report
 page.locator('input[type=search]').fill('not-in-list')
 quick=diagnose()
 assert quick['summary']['scenes']==1 and quick['summary']['errors']==0, quick
 assert quick['atlas']=='1.18.1'
 deep=diagnose(deep=True)
 assert deep['scenes'][0]['mediaSize']==[100,100] and deep['summary']['ok']==1,deep
 js("ext='.png'")
 click('Обновить')
 page.wait_for_selector('nav button',state='attached')
 broken=diagnose(deep=True)
 assert broken['summary']['errors']==1 and {i['code'] for i in broken['scenes'][0]['issues']}=={'http_404','world_path_outdated'},broken
 tab('Snowy')
 page.wait_for_selector('nav button')
 partial=diagnose(stop=True)
 assert partial['cancelled'] and not partial['complete'],partial['summary']
 assert js('game.scenes.length===3')
 checks=js("""async()=>{
  const {mediaProbe}=await import('/diagnostic-media.mjs');
  const probe=mediaProbe({deep:true,route:p=>'/'+p,signal:new AbortController().signal});
  return [await probe('modules/demo/denied.jpg'),await probe('modules/demo/invalid.jpg')];
 }""")
 assert checks[0]['error']=='http_403' and checks[1]['error']=='decode_failed' and checks[1]['httpStatus']==200,checks
 tab('Czepeku')
 js("""()=>{const root='Atlas/Maps/Czepeku/Maps',pack=root+'/Mixed';
 foundry.applications.apps.FilePicker.browse=async(_,p)=>({
 dirs:p===root?[pack]:p===pack?[pack+'/maps']:[],
 files:p===pack?[p+'/module.json',p+'/map-atlas-scene-index.json']:p===pack+'/maps'?
 ['Brothel_Original_Day','Brothel_Original_Night','Other'].map(n=>p+'/'+n+'.jpg'):[]})}""")
 click('Обновить')
 click('Mixed')
 click('Brothel Original Night')
 base=page.locator('main select')
 base.wait_for()
 assert base.input_value().startswith('Brothel · ')
 click('Импорт')
 wait(4)
 assert js('game.scenes.at(-1).walls.length===1')
 click('Other')
 base.wait_for()
 assert base.input_value()=='Только фон'
 click('Импорт')
 wait(5)
 assert js('!game.scenes.at(-1).walls && game.scenes.at(-1).width===100')
 mixed=diagnose(deep=True)
 assert mixed['summary']['errors']==0 and mixed['summary']['warnings']==2,mixed
 print('Base selection, background-only import, retry and HTTP diagnosis OK')
 print('Diagnostics: filtered list, deep decode, cancellation, JSON download OK')
 # Simulate Foundry hosting the saved file. Count directory and pack requests
 # across a complete Atlas close/reopen, then force a live preview and rebuild.
 js("""()=>{
   const picker=foundry.applications.apps.FilePicker;
   const browse=picker.browse, original=window.fetch;
   const root="Atlas/Maps", maps=root+"/Czepeku/Maps", path=root+"/map-atlas-catalog.json";
   window.requests=[];window.dirs=[];window.uploads=0;
   picker.upload=async (src,dir,file)=>{
     if(src!=="data" || dir!==root || dir+"/"+file.name!==path) throw Error("wrong catalog location");
     window.saved=await file.text(); uploads++; return {path};
   };
   picker.browse=async(s,p)=>{
     dirs.push(p);
     if(p===root) return {dirs:[],files:window.saved?[path]:[]};
     const result=await browse(s,p);
     if(p===maps && !uploads) result.dirs.push(...Array.from({length:500},(_,i)=>maps+"/Pack-"+i));
     if(p.startsWith(maps+"/Pack-")) result.files=Array.from({length:20},(_,i)=>p+"/Forest_Pass_Original_Day_"+i+".webp");
     return result;
   };
   window.fetch=async (url,options)=>{
     if(url==="/"+path) return new Response(window.saved);
     if(url.startsWith("/Atlas/")) requests.push(url);
     return original(url,options);
   };
   window.restore=()=>{picker.browse=browse;window.fetch=original};
 }""")
 click('Каталог')
 click('Создать каталог')
 page.wait_for_selector('.cp-catalog p:text("Каталог сохранён")',timeout=15000)
 assert js("uploads===1 && !saved.includes('walls') && JSON.parse(saved).sections.Maps.length===501")
 click('Готово')
 page.wait_for_selector('.cp-catalog-on')
 click('Закрыть')
 page.wait_for_selector('#cp-atlas',state='detached')
 js("dirs.length=0;requests.length=0;mod.api.open()")
 page.wait_for_selector('.cp-catalog-on')
 page.get_by_role('searchbox').fill('brothel original night')
 page.wait_for_selector('nav button:text("Mixed")')
 page.wait_for_timeout(350)
 assert js("dirs.length===1 && dirs[0]==='Atlas/Maps' && requests.length===0")
 print('Catalog: 501 packs, 10,003 variants, one root listing on reopen, zero compendium fetches during search')
 click('Mixed')
 page.wait_for_selector('.cp-strip button')
 assert js("requests.some(url=>url.endsWith('map-atlas-scene-index.json'))")
 click('Обновить')
 click('Пересобрать каталог')
 page.wait_for_selector('.cp-catalog p:text("Каталог сохранён")')
 assert js("uploads===2 && JSON.parse(saved).sections.Maps.length===1")
 js("restore()")
 click('Готово')
 page.wait_for_selector('.cp-catalog',state='detached')
 click('Каталог')
 click('Сканировать без каталога')
 page.wait_for_selector('.cp-catalog-on',state='detached')
 page.get_by_role('searchbox').fill('')
 # Test the tagged gallery with a partial collection and enough variants to scroll.
 js("""()=>{
 const root='Atlas/Maps/Czepeku/Maps',pack=root+'/Forest%20Pass';
 const names=['Original_Day','Original_Night','Rain','Fog','Winter','Picnic_Day','Picnic_Night','Dark','River','Autumn'];
 foundry.applications.apps.FilePicker.browse=async(_,p)=>({
 dirs:p===root?[pack]:[],files:p===pack?names.map(n=>p+'/ForestPass_'+n+'.jpg'):[]});
 }""")
 click('Обновить')
 click('Forest Pass')
 page.wait_for_selector('.cp-strip button')
 scope=page.get_by_label('Коллекция Czepeku')
 assert page.locator('nav button:visible').count()==1
 assert page.locator('nav button').count()==424
 page.get_by_role('searchbox').fill('лес туман')
 click('Forest Pass')
 page.wait_for_selector('.cp-strip button[aria-pressed=true]:has-text("Fog")')
 page.get_by_role('searchbox').fill('')
 click('Теги')
 popup=page.locator('.cp-tag-picker')
 popup.locator('input').fill('grove')
 popup.locator('[data-tag=forest]').click()
 popup.locator('input').fill('снег')
 popup.locator('[data-tag=snow]').click()
 popup.locator('.cp-primary').click()
 page.wait_for_selector('.cp-strip button[aria-pressed=true]:has-text("Winter")')
 assert page.locator('.cp-strip button:visible').count()==1
 click('По тегам')
 assert page.locator('.cp-strip button:visible').count()==10
 page.locator('.cp-media img').click()
 page.keyboard.press('+')
 page.keyboard.press('ArrowRight')
 assert js('document.querySelector(":popover-open img").style.transform.includes("1.25")')
 assert js('document.querySelector(":popover-open img").alt==="Original Day"')
 page.keyboard.press('ArrowLeft')
 page.keyboard.press('Escape')
 assert js('!!document.querySelector("dialog[open]") && !document.querySelector(":popover-open")')
 page.get_by_label('Найти вариант').fill('picnic')
 click('Picnic Night')
 click('Импорт')
 wait(6)
 assert js('game.scenes.at(-1).levels[0].background.src.endsWith("Picnic_Night.jpg")')
 scope.select_option(label='Нет локально')
 page.get_by_role('searchbox').fill('Beached Kraken')
 row()
 assert page.locator('main a').get_attribute('href')=='https://www.czepeku.com/fantasy/maps/beached-kraken'
 assert not page.locator('main .cp-primary').count()
 assert diagnose()['summary']['scenes']==10
 tab('Scenes')
 page.wait_for_selector('nav button')
 assert page.locator('nav button').count()==219
 print('Czepeku tags, catalog, zoomed navigation, variant search and gallery import OK')
 js("""()=>{
   const base='Atlas/Maps/Czepeku/';
   const sets=['Maps/Blacksmith%20Interior','Maps/Blacksmith%20Secret%20Grotto','Maps/Village%20Blacksmith','Scenes/Village%20Blacksmith'];
   foundry.applications.apps.FilePicker.browse=async(_,p)=>({
     dirs:sets.map(s=>base+s).filter(d=>d.slice(0,d.lastIndexOf('/'))===p),
     files:sets.includes(p.slice(base.length))?[p+'/Original_Day.jpg']:[]
   });
 }""")
 tab('Maps');click('Обновить')
 page.get_by_role('searchbox').fill('Interior')
 page.locator('nav button:visible').first.click()
 def linked(name):
  page.locator('.cp-related').get_by_role('button',name=name,exact=True).click()
 linked('Blacksmith Secret Grotto')
 assert page.get_by_role('searchbox').input_value()==''
 page.wait_for_selector('main h3:text("Blacksmith Secret Grotto")')
 linked('Village Blacksmith')
 linked('Сцена · Village Blacksmith')
 page.wait_for_selector('main img[src*="/Scenes/"]')
 linked('Карта · Village Blacksmith')
 page.wait_for_selector('main img[src*="/Maps/Village"]')
 linked('Blacksmith Interior')
 page.wait_for_selector('main img[src*="Blacksmith%20Interior"]')
 assert js('game.scenes.length===6')
 print('Czepeku: Blacksmith Interior, Secret Grotto, Village Blacksmith, illustration and back OK')
 js("""()=>{
 const get=game.modules.get;
 game.modules.get=id=>id==='fa-battlemaps'?{active:true,version:'1.2.37'}:get(id);
 game.settings={get:()=> 'Custom/FA'};
 const scene={_id:'faDemo0000000000',name:'FA Demo',initialLevel:'L',width:100,height:100,
   levels:[{_id:'L',background:{src:'fa_battlemaps/Maps/demo.webp'},foreground:{src:'fa_battlemaps/Maps/Trees.webp'}}],
   tiles:[{_id:'tile',texture:{src:'fa_battlemaps/Maps/tree2.webp'},alpha:1,elevation:20,occlusion:{alpha:0,modes:[1]}}]};
 game.packs=new Map([['fa-battlemaps.maps',{getIndex:async()=>[scene],
   getDocument:async()=>({toObject:()=>structuredClone(scene)})}]]);
 foundry.applications.apps.FilePicker.browse=async(_,p)=>({dirs:[],
   files:p==='Custom/FA/Maps'?['demo.webp','Trees.webp','tree2.png'].map(file=>p+'/'+file):[]});
 }""")
 tab('FA');click('Обновить')
 click('FA Demo')
 page.wait_for_selector('main img')
 assert page.locator('main img').get_attribute('src')=='/Custom/FA/Maps/demo.webp'
 click('Импорт')
 wait(7)
 assert js('game.scenes.at(-1).levels[0].foreground.src==="Custom/FA/Maps/Trees.webp"')
 assert js('game.scenes.at(-1).tiles[0].texture.src==="Custom/FA/Maps/tree2.png"')
 assert js('game.scenes.at(-1).tiles[0].occlusion.alpha===0')
 assert page.locator('.cp-primary').is_disabled()
 js("""()=>{
 const scene=game.scenes.at(-1);
 scene.levels[0].foreground.src='modules/map-atlas/FA/fa_battlemaps/Maps/Trees.webp';
 scene.tiles[0].texture.src='worlds/my-game/hand-edited.webp';
 scene.updateEmbeddedDocuments=async (type,patches)=>{
   if(type!=='Level'||patches.length!==1||patches[0]._id!=='L') throw Error('Unexpected change');
   scene.levels[0].foreground.src=patches[0]['foreground.src'];
 };
 }""")
 click('FA Demo')
 click('Исправить пути к кронам и переднему плану')
 assert js('game.scenes.at(-1).levels[0].foreground.src==="Custom/FA/Maps/Trees.webp"')
 assert js('game.scenes.at(-1).tiles[0].texture.src==="worlds/my-game/hand-edited.webp"')
 click('Проверить кроны и передний план')
 page.wait_for_selector('main p:text("Открыто файлов 2 из 2")')
 assert 'меняется прозрачность' in page.locator('main p[role=status]').inner_text()
 print('FA module index, download directory, foreground, individual tree, duplicate guard OK')
 # Same source ID in an enabled compendium and local FA collection.
 js("""row=>{
   const comp=game.packs.get('fa-battlemaps.maps'),index=comp.getIndex,getDoc=comp.getDocument;
   window.paidReads=0;
   comp.getIndex=async()=>[...await index(),{_id:row.id,name:'FA subscription copy'}];
   comp.getDocument=async id=>{if(id===row.id){paidReads++;throw Error('unexpected FA read')}return getDoc(id)};
   const media='Atlas/Maps/FA/'+row.preview.replace('.webp','.png');
   const original=foundry.applications.apps.FilePicker.browse;
   foundry.applications.apps.FilePicker.browse=async(s,p)=>{
     if(!media.startsWith(p+'/'))return original(s,p);
     const end=media.indexOf('/',p.length+1);
     return end===-1?{dirs:[],files:[media]}:{dirs:[media.slice(0,end)],files:[]};
   };
 }""",next(r for r in json.load(open('FA/index.json')) if r['name']=='Forest Town [35x35]'))
 click('Обновить')
 page.wait_for_selector('nav button.cp-fa-module')
 assert page.locator('nav button.cp-fa-module').count()==1
 assert page.locator('nav button.cp-fa-module').inner_text()=='FA Demo'
 click('Forest Town [35x35]')
 page.wait_for_selector('main p:text("Локальные файлы")')
 assert 'fa_foresttown/Maps/BG.png' in page.locator('main img').get_attribute('src')
 assert js('paidReads===0')
 assert page.locator('nav button.cp-fa-module').count()==1
 print('FA: purchased copy suppresses badge and compendium reads, missing map keeps badge')
 click('Закрыть')
 page.wait_for_selector('#cp-atlas',state='detached')
 assert js('window.converterMenu.restricted && converterMenu.label==="Конвертер"')
 assert js("""async()=>{
  const panel=await new converterMenu.type()._renderHTML();
  return panel.querySelector('[name=quality]').value==='80' && panel.querySelector('[name=base]').value==='Atlas/Maps'
    && !panel.querySelector('[name=world]').checked;
 }""")
 assert js('window.fixMenu.restricted && fixMenu.label==="Fix Paths"')
 js("""async()=>{
  game.scenes=[{documentName:"Scene",name:"Previous",data:{levels:[{_id:"a",background:{src:"modules/map-atlas/Czepeku/Maps/Demo/Test.jpg"}}]},
   toObject(){return structuredClone(this.data);},async update(update){Object.assign(this.data,update);return this;}}];
  const app=new fixMenu.type();
  app._replaceHTML(await app._renderHTML(),document.body);
 }""")
 click('Проверить мир')
 page.wait_for_selector('li:has-text("Previous")')
 assert js('game.scenes[0].data.levels[0].background.src.startsWith("modules/")')
 click('Заменить пути')
 page.wait_for_selector('p:has-text("Обновлено документов 1")')
 assert js('game.scenes[0].data.levels[0].background.src==="Atlas/Maps/Czepeku/Maps/Demo/Test.jpg"')
 click('Проверить мир')
 page.wait_for_selector('p:has-text("Старые пути не найдены")')
 print('Fix Paths GM settings, preview, confirm and second run OK')
 print('GM gate, import lock, viewer Escape, tabs, search, IndexedDB cleanup OK. JS errors',errors)
 assert not errors
 b.close()
