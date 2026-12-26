"""Exercise the actual Atlas UI and Foundry v14 hook contract without a world."""
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path="/usr/bin/chromium", headless=True)
    page = browser.new_page(viewport={"width": 1380, "height": 940})
    page.set_default_timeout(5000)
    errors, unexpected = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def serve(r):
        path = r.request.url.split("audit.invalid/")[-1].removeprefix("modules/map-atlas/")
        if not path:
            return r.fulfill(body='<link rel="stylesheet" href="/atlas.css"><body></body>', content_type="text/html")
        if path.endswith((".mjs", ".json", ".css")) and Path(path).is_file():
            mime = {".mjs": "text/javascript", ".json": "application/json", ".css": "text/css"}
            return r.fulfill(body=Path(path).read_bytes(), content_type=mime[Path(path).suffix])
        if path.startswith("Atlas/Maps/Czepeku/") and path.endswith(".webp"):
            return r.fulfill(body='<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">'
                                  '<rect width="640" height="360" fill="#466f79"/></svg>', content_type="image/svg+xml")
        unexpected.append(path)
        r.fulfill(status=404)

    page.route("**/*", serve)
    page.goto("https://audit.invalid/")
    js = page.evaluate
    js("""async()=>{
      window.events={};
      window.Hooks={on:(name,fn)=>{events[name]=fn},once:(name,fn)=>fn()};
      window.mod={version:"1.18.1"};
      window.game={settings:{registerMenu(){}},version:"14.test",user:{isGM:true},folders:[],scenes:[],modules:{get:()=>mod}};
      game.scenes.get=id=>game.scenes.find(s=>s.id===id);
      window.ui={notifications:{info(){},warn(){}}};
      window.CONFIG={
        Folder:{documentClass:{async create(data){
          const folder={...data,id:"F"+game.folders.length};game.folders.push(folder);return folder;
        }}},
        Scene:{documentClass:{async create(data){
          if(window.hold) await new Promise(resolve=>window.finish=resolve);
          const s={...data,id:"S"+game.scenes.length,async view(){
            events.canvasTearDown();canvas.scene=this;await events.canvasReady();
          }};
          game.scenes.push(s);return s;
        }}}
      };
      window.canvas={ready:true,scene:null,dimensions:{sceneRect:{x:50,y:80,width:1000,height:500}},
        clientCoordinatesFromCanvas:({x,y})=>({x:x+10,y:y+15})};
      window.assets={};
      window.foundry={utils:{getRoute:p=>"/"+p,randomID:()=>"sampleLevel00000"},
        applications:{api:{ApplicationV2:class{}},apps:{FilePicker:{async browse(_,p){
          const key=p.replace("Atlas/Maps/Czepeku/","");
          const dirs=Object.keys(assets).filter(s=>s.startsWith(key+"/")).map(s=>"Atlas/Maps/Czepeku/"+s);
          const files=(assets[key]??[]).map(s=>p+"/"+s+".webp");
          return {dirs,files};
        }}}}};
      await import("/atlas.mjs");mod.api.open();
    }""")
    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    page.get_by_role("tab", name="Vista").click()
    scope = page.get_by_label("Коллекция Czepeku")
    page.wait_for_selector(".cp-library h3:text('Czepeku · Vista')")
    assert scope.input_value() == "Мои наборы"
    assert page.locator("nav button:visible").count() == 0
    scope.select_option(label="Весь каталог")
    assert page.locator("nav button:visible").count() == 12
    button("Starter Village · Нет локально").click()
    assert page.locator(".cp-schematic .cp-vista-pin").count() == 19
    assert not button("Полный импорт").count() and not page.locator("main img").count()
    scope.select_option(label="Мои наборы")
    js("""()=>{assets={"Maps/Open%20Ocean":["Kraken_Day","Shipwreck"],
      "Scenes/port-pirate-tavern":["Original_Day"],"Maps/Pirate-Lords-Lair":["Day"],
      "Maps/Pirate-Lords-Lair-Interior":["Basement"],"Scenes/Pirate-Lords-Lair":["Dusk"]}}""")
    button("Обновить").click()
    button("Pirate Islands").click()
    page.wait_for_selector(".cp-schematic")
    assert page.locator(".cp-vista-pin").count() == 4
    assert not page.locator("footer").inner_text()
    page.locator("input[type=search]").fill("open ocean")
    assert page.locator("nav button:visible").count() == 1
    page.locator("input[type=search]").fill("")
    page.locator(".cp-vista-pin", has_text="8").click()
    assert page.get_by_label("Карта или сцена").input_value() == "Maps · Shipwreck"
    page.locator(".cp-vista-pin", has_text="3").click()
    page.get_by_label("Карта или сцена").select_option(label="Pirate Lord's Lair Interior · Basement")
    assert "Maps/Pirate-Lords-Lair-Interior/Basement" in page.locator("main img").get_attribute("src")
    page.get_by_label("Карта или сцена").select_option(label="Scenes · Dusk")
    assert "Scenes/Pirate-Lords-Lair/Dusk" in page.locator("main img").get_attribute("src")
    js('assets["Vista/Pirate%20Islands"]=["Original_Day","Original_Night"]')
    button("Обновить").click()
    page.wait_for_selector(".cp-vista-board img")
    page.get_by_label("Вариант панорамы").select_option(index=1)
    page.locator(".cp-vista-board img").click()
    page.keyboard.press("Escape")
    assert js('document.querySelector("dialog").open && !document.querySelector(":popover-open")')
    js("window.hold=true")
    button("Полный импорт").click()
    page.wait_for_function("!!window.finish")
    page.keyboard.press("Escape")
    button("Закрыть").click()
    assert js('document.querySelector("dialog").open')
    button("Остановить").click()
    js("window.hold=false;window.finish()")
    page.wait_for_selector("footer:text('Остановлено')")
    assert js("game.scenes.length===1 && game.folders.length===1")
    button("Полный импорт").click()
    page.wait_for_selector("footer:text('добавлено 7')")
    assert js("game.scenes.length===8 && game.folders.length===9")
    assert js('game.scenes[0].flags["map-atlas"].path.endsWith("Original_Night.webp")')
    button("Полный импорт").click()
    page.wait_for_selector("footer:text('уже в мире 8')")
    assert js("game.scenes.length===8 && game.folders.length===9")
    button("Закрыть").click()
    page.wait_for_selector("#cp-atlas", state="detached")
    js("game.scenes[0].view()")
    assert page.locator(".cp-vista-hud .cp-vista-pin").count() == 4
    pin = page.locator(".cp-vista-pin", has_text="8")
    assert abs(js('parseFloat(document.querySelector(".cp-vista-pin").style.left)') - 919.38) < 0.1
    js("canvas.dimensions.sceneRect.x+=10;events.canvasPan()")
    page.wait_for_function('Math.abs(parseFloat(document.querySelector(".cp-vista-pin").style.left)-929.38)<0.1')
    pin.click()
    assert page.locator(".cp-vista-menu button").nth(1).inner_text() == "Maps · Shipwreck"
    button("Maps · Shipwreck").click()
    assert js('canvas.scene.flags["map-atlas"].path.endsWith("Shipwreck.webp")')
    button("← Pirate Islands").click()
    page.locator(".cp-vista-pin", has_text="3").click()
    page.locator(".cp-vista-menu button", has_text="Basement").click()
    assert js('canvas.scene.flags["map-atlas"].vista.group==="pirate-lords-lair-interior"')
    button("← Pirate Islands").click()
    button("Метки Vista").click()
    assert page.locator(".cp-vista-pin:visible").count() == 0
    js("game.user.isGM=false;events.canvasReady()")
    assert page.locator(".cp-vista-hud").count() == 0
    assert not errors and not unexpected, (errors, unexpected)
    print("Vista browser: catalog, local map and scene, overview, variant, import, resume, navigation, GM gate OK")
    browser.close()
