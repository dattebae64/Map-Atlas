"""Run after .github/package.py. Uses real Chromium codecs and its private test filesystem."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64
import json
import subprocess
import tempfile

with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
    clip = Path(temp)/"test.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=128x96:rate=12",
                    "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "1",
                    "-c:v", "libx264", "-c:a", "aac", str(clip)], check=True)
    b = pw.chromium.launch(executable_path="/usr/bin/chromium")
    errors = []
    for standalone in [False, True]:
        page = b.new_page(viewport={"width": 840, "height": 900})
        page.set_default_timeout(10000)
        page.on("pageerror", lambda e: errors.append(str(e)[:250]))
        page.on("dialog", lambda dialog: dialog.accept())
        js = page.evaluate
        if standalone:
            page.route("https://offline.invalid/", lambda r: r.fulfill(
                body=Path("vtt-media-converter.html").read_bytes(), content_type="text/html"))
            page.goto("https://offline.invalid/")
        else:
            def route(r):
                path = r.request.url.split("audit.invalid/")[-1]
                if not path:
                    return r.fulfill(body='<link rel="stylesheet" href="/converter.css"><body style="width:590px"></body>', content_type="text/html")
                if path.endswith((".mjs", ".css")):
                    return r.fulfill(body=Path(path).read_bytes(), content_type="text/javascript" if path.endswith("mjs") else "text/css")
                return r.abort()
            page.route("**/*", route)
            page.goto("https://audit.invalid/")
            js("""async()=>{
              window.Hooks={once:(name,fn)=>fn()};
              window.foundry={applications:{api:{ApplicationV2:class{}}},utils:{getRoute:p=>'/vtt/'+p}};
              window.game={user:{isGM:true},modules:new Map(),settings:{registerMenu(id,key,menu){
                if(id==='vtt-media-converter' && key==='converter' && menu.restricted) window.Converter=menu.type;
              }},scenes:[{toObject(){return {img:window.img}},async update(p){window.img=p.img;return this}}]};
              window.img='/vtt/Atlas/Maps/Pack/maps/Day%20Map.png';
              await import('/converter-entry.mjs');
              const app=new Converter();
              app._replaceHTML(await app._renderHTML(),document.body);
            }""")
        assert not errors, errors
        assert js("document.querySelector('[name=quality]').valueAsNumber")==80
        if not standalone:
            assert not page.locator("[name=world]").is_checked()
        js("""async data=>{
          const root=await navigator.storage.getDirectory();
          window.dir=await root.getDirectoryHandle("Maps",{create:true});
          window.showDirectoryPicker=async()=>dir;
          window.write=async (folder,name,data)=>{
            const f=await folder.getFileHandle(name,{create:true}),out=await f.createWritable();
            await out.write(data);await out.close();
          };
          window.read=async (folder,name)=>(await folder.getFileHandle(name)).getFile();
          window.exists=async (folder,name)=>{try {await read(folder,name);return true;} catch {return false;}};
          window.pack=await dir.getDirectoryHandle('Pack',{create:true});
          window.maps=await pack.getDirectoryHandle('maps',{create:true});
          const canvas=document.createElement('canvas');
          canvas.width=128;canvas.height=96;
          const ctx=canvas.getContext('2d');ctx.fillStyle='#cc3311';ctx.fillRect(0,0,64,96);
          window.png=await new Promise(r=>canvas.toBlob(r));
          await write(maps,'Day Map.png',png);
          await write(maps,'Day Map.mp4',Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
          await write(maps,'broken.png','not a PNG');
          await write(maps,'Night.jpg',png);
          await write(maps,'Night.webp','existing');
          await write(maps,'Twin.png',png);
          await write(maps,'Twin.jpg',png);
          window.packs=await pack.getDirectoryHandle('packs',{create:true});
          window.binary=await packs.getDirectoryHandle('binary',{create:true});
          await write(binary,'CURRENT','MANIFEST-000001');
          await write(binary,'MANIFEST-000001','unchanged');
          await write(binary,'000002.ldb','modules/demo/maps/Day Map.png');
          await write(pack,'module.json',JSON.stringify({id:'demo',background:'maps/Day Map.png',packs:[{type:'Scene',path:'packs/maps.db'}]}));
          await write(packs,'maps.db',JSON.stringify({_id:'1',img:'modules/demo/maps/Day Map.png',broken:'maps/broken.png'})+'\\r\\n');
          await write(dir,'scene.json',JSON.stringify({img:'Atlas/Maps/Pack/maps/Day%20Map.png',video:'Pack/maps/Day Map.mp4',other:'Other/Day Map.png'}));
        }""", base64.b64encode(clip.read_bytes()).decode())
        page.locator(".vc-pick").click()
        page.wait_for_function("!document.querySelector('.vc-pick').disabled")
        status = page.locator("[role=status]")
        assert "К конвертации 3" in status.inner_text(), status.inner_text()
        page.locator("[name=base]").fill("Atlas/Maps")
        page.locator(".vc-start").click()
        page.wait_for_function("!document.querySelector('.vc-pick').disabled")
        log = page.locator(".vtt-converter pre").text_content()
        print("Offline HTML" if standalone else "Foundry menu", status.inner_text(), log)
        assert "Заменено 2 из 6" in status.inner_text(), (status.inner_text(),log,errors)
        assert "Обновлены ссылки — Pack/packs/maps.db" in log
        assert "Бинарных баз без изменений — 1" in status.inner_text()
        assert js("""async()=>{
          const d=await dir.getDirectoryHandle('_vtt-converter-backup');
          const job=await d.getDirectoryHandle((await d.keys().next()).value);
          const f=await job.getDirectoryHandle('files');
          const copy=await (await f.getDirectoryHandle('Pack')).getDirectoryHandle('maps');
          window.report=await (await read(job,'changes.json')).text();
          const scene=JSON.parse(await (await read(dir,'scene.json')).text());
          const manifest=JSON.parse(await (await read(pack,'module.json')).text());
          const db=JSON.parse(await (await read(packs,'maps.db')).text());
          const image=await createImageBitmap(await read(maps,'Day Map.webp'));
          const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
          ctx.drawImage(image,0,0);
          return image.width===128 && image.height===96 && ctx.getImageData(80,40,1,1).data[3]===0 &&
            scene.img.endsWith('Day%20Map.webp') && scene.video==='Pack/maps/Day Map.webm' && scene.other==='Other/Day Map.png' &&
            manifest.background==='maps/Day Map.webp' && manifest.packs[0].path==='packs/maps.db' &&
            db.img==='modules/demo/maps/Day Map.webp' && db.broken==='maps/broken.png' &&
            (await read(copy,'Day Map.png.bak')).size===png.size && (await read(copy,'Day Map.mp4.bak')).size>500 &&
            JSON.parse(await (await read(f,'scene.json.bak')).text()).img.endsWith('.png') &&
            !await exists(maps,'Day Map.png') && !await exists(maps,'Day Map.mp4') &&
            await exists(maps,'broken.png') && !await exists(maps,'broken.webp') &&
            await exists(maps,'Twin.png') && await exists(maps,'Twin.jpg') && !await exists(maps,'Twin.webp') &&
            await exists(maps,'Night.jpg') && await (await read(maps,'Night.webp')).text()==='existing' &&
            await (await read(binary,'000002.ldb')).text()==='modules/demo/maps/Day Map.png' &&
            JSON.parse(report).referenceFiles.includes('Pack/packs/maps.db') &&
            JSON.parse(report).binarySkipped[0]==='Pack/packs/binary/' && JSON.parse(report).files.length===2;
        }""")
        raw=js("async()=>btoa(String.fromCharCode(...new Uint8Array(await (await read(maps,'Day Map.webm')).arrayBuffer())))")
        webm=Path(temp)/"result.webm"
        webm.write_bytes(base64.b64decode(raw))
        streams=json.loads(subprocess.check_output(["ffprobe","-loglevel","error","-show_entries","stream=codec_name,width,height","-of","json",str(webm)]))["streams"]
        assert any(t=={"codec_name":"vp9","width":128,"height":96} for t in streams) and any(t["codec_name"]=="opus" for t in streams)
        if not standalone:
            assert js("img") == "/vtt/Atlas/Maps/Pack/maps/Day%20Map.png"
            page.locator(".vc-report input").set_input_files({"name":"changes.json","mimeType":"application/json","buffer":js("report").encode()})
            page.wait_for_function("img.endsWith('.webp')")
            js("""async()=>{
              const {inspectFolder,convertFolder}=await import('/converter-files.mjs');
              const root=await navigator.storage.getDirectory();
              for(const scenario of ['cancel','invalid','stale','collision','world-error']) {
                const folder=await root.getDirectoryHandle(scenario,{create:true});
                await write(folder,'X.png',png);
                await write(folder,'x.json',scenario==='invalid'?'{"img":"X.png"':'{"img":"X.png"}');
                const plan=await inspectFolder(folder);
                const c=new AbortController();
                if(scenario==='stale') await write(folder,'X.png','edited');
                if(scenario==='collision') await write(folder,'X.webp','external');
                let failed=false;
                const world=scenario==='world-error'?{user:{isGM:true},scenes:[{toObject:()=>({img:'Test/X.png'}),update:async()=>null}]}:null;
                try {await convertFolder(plan,{base:'Test',world,signal:c.signal,progress:name=>{
                  if(scenario==='cancel' && name==='Проверка ссылок') c.abort();
                }});}catch(e){failed=true;}
                if(!await exists(folder,'X.png')) throw Error('missing original '+scenario);
                if(scenario==='collision') {
                  if(await (await read(folder,'X.webp')).text()!=='external') throw Error('overwrite');
                } else if(scenario==='world-error') {
                  if(!failed || !await exists(folder,'X.webp')) throw Error('lost output after write');
                } else if(await exists(folder,'X.webp')) throw Error('unexpected output '+scenario);
              }
            }""")
        page.close()
    assert not errors, errors
    print("WebP alpha, WebM video/audio, conflict, backups, cancellation, stale input and failed world update OK")
