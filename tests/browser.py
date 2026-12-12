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
  if path.startswith('FA/'):return r.fulfill(status=404)
  return r.fulfill(body='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>',content_type='image/svg+xml')
 page.route('**/*',route)
 page.goto('https://audit.invalid/')
 js=page.evaluate
 snow=json.load(open('scene-data/Snowy/snowystar-year-1-content/groups.json'))
 paths=[json.load(open('scene-data/Snowy/snowystar-year-1-content/'+v['id']+'.json'))['levels'][0]['background']['src'].lstrip('/').replace('modules/','modules/map-atlas/Snowy/') for g in snow for v in g['variants']]
 js("""async paths=>{
 window.Hooks={on(){},once(n,f){f()}};
 window.mod={version:'1.14.0'};window.game={version:'14.test',user:{isGM:false},scenes:[],modules:{get:id=>id==='map-atlas'?mod:null}};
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
 window.ext='.jpg';window.foundry={utils:{getRoute:p=>'/'+p,randomID:()=>'sampleLevel00000',diffObject:(prev,next)=>next},applications:{apps:{FilePicker:{async browse(src,p){
 const root='modules/map-atlas/Czepeku/Maps';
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
 click('Demo');page.locator('main img').click();page.keyboard.press('Escape')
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
 js("""async()=>{const f=await import('/folder.mjs');await f.rememberFolder(new Map([['map-atlas/Czepeku/Maps/Pack/sample.webp',null]]))}""")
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
 assert quick['atlas']=='1.14.0'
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
 js("""()=>{const root='modules/map-atlas/Czepeku/Maps',pack=root+'/Mixed';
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
 print('GM gate, import lock, viewer Escape, tabs, search, IndexedDB cleanup OK. JS errors',errors)
 assert not errors
 b.close()
