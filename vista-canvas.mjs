import {ID} from "./data.mjs";
import {preferred,pointState} from "./vista.mjs";

// A GM-only overlay. No tokens, scripts, journal entries or active-scene changes.
export function vistaNavigation({catalog,node,button}) {
  let overlay,positions=[],generation=0,frame;
  const meta=s=>s.flags?.[ID]?.vista;
  function clear() {
    generation++;
    cancelAnimationFrame(frame);
    window.removeEventListener("resize",schedule);
    overlay?.remove();
    overlay=null;
    positions=[];
  }
  function position() {
    const rect=canvas.dimensions?.sceneRect;
    if(!rect || !overlay) return;
    for(const {point,pin} of positions) {
      const client=canvas.clientCoordinatesFromCanvas({
        x:rect.x+rect.width*point.x/100,y:rect.y+rect.height*point.y/100
      });
      pin.style.left=client.x+"px";
      pin.style.top=client.y+"px";
    }
  }
  function schedule() {
    if(!positions.length) return;
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(position);
  }
  async function view(scene) {
    if(!game.user.isGM || !game.scenes.get(scene.id)) return;
    try { await scene.view(); }
    catch { ui.notifications.warn("Не удалось открыть сцену Vista."); }
  }
  async function render() {
    clear();
    if(!game.user.isGM || !globalThis.canvas?.ready || !canvas.scene) return;
    const current=meta(canvas.scene);
    if(!current) return;
    const scenes=Array.from(game.scenes.contents ?? game.scenes).filter(s=>meta(s)?.slug===current.slug);
    if(current.section!=="Vista") {
      const home=scenes.find(s=>meta(s).primary) ?? scenes.find(s=>meta(s).section==="Vista");
      if(!home) return;
      overlay=node("div","",document.body);
      overlay.className="cp-vista-hud";
      button("← "+current.title,overlay,()=>view(home)).className="cp-vista-bar";
      return;
    }
    const token=generation;
    let vista;
    try { vista=(await catalog()).find(r=>r.slug===current.slug); }
    catch { return; }
    if(!vista || token!==generation) return;
    overlay=node("div","",document.body);
    overlay.className="cp-vista-hud";
    const pins=node("div","",overlay);
    const menu=node("div","",overlay);
    menu.className="cp-vista-menu";
    menu.hidden=true;
    const bar=button("Метки Vista",overlay,()=>{
      menu.hidden=true;
      pins.hidden=!pins.hidden;
      bar.setAttribute("aria-pressed",String(!pins.hidden));
    });
    bar.className="cp-vista-bar";
    bar.setAttribute("aria-pressed","true");
    for(const [i,point] of vista.locations.entries()) {
      const entries=[];
      for(const scene of scenes) {
        const {section,group,variant,via}=meta(scene);
        const linked=section==="Maps" && !!via?.includes(point.map);
        if(linked || (section==="Maps" && group===point.map) || (section==="Scenes" && group===point.scene))
          entries.push({name:variant,scene,path:scene.flags[ID].path,section,linked});
      }
      if(!entries.length || pointState(vista.locations,point,entries)==="missing") continue;
      entries.sort((a,b)=>Number(a.linked)-Number(b.linked) || a.section.localeCompare(b.section));
      const direct=entries.filter(e=>!e.linked);
      const first=preferred(direct.length ? direct : entries,point.variant);
      const pin=button(String(i+1),pins,()=>{
        menu.replaceChildren();
        const close=button("×",menu,()=>{menu.hidden=true;pin.focus();});
        close.setAttribute("aria-label","Закрыть список сцен");
        node("strong",point.map.replaceAll("-"," "),menu);
        for(const e of [first,...entries.filter(e=>e!==first)]) {
          const action=button(e.linked ? e.scene.name : e.section+" · "+e.name,menu,()=>view(e.scene));
          action.title=e.scene.name;
        }
        menu.hidden=false;
        menu.scrollTop=0;
        close.focus();
      });
      pin.className="cp-vista-pin";
      pin.title=first.scene.name;
      pin.setAttribute("aria-label",(i+1)+" · "+first.scene.name);
      positions.push({pin,point});
    }
    if(!positions.length) return clear();
    position();
    window.addEventListener("resize",schedule);
  }
  Hooks.on("canvasReady",render);
  Hooks.on("canvasPan",schedule);
  Hooks.on("canvasTearDown",clear);
  return render;
}
