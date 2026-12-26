import {videoFile} from "./data.mjs";
import {matches} from "./czepeku.mjs";

// Decode visible thumbnails one at a time. Keep only small canvases in the strip.
// Videos get a frame when selected, never start multiple video players.
function thumbnails(strip,route) {
  const waiting=new Map(), visible=new Set();
  let active=false,disposed=false,loading;
  async function pump() {
    if(active || disposed) return;
    active=true;
    while(visible.size && !disposed) {
      const canvas=visible.values().next().value;
      visible.delete(canvas);
      const path=waiting.get(canvas);
      if(!path) continue;
      observer.unobserve(canvas);
      waiting.delete(canvas);
      loading=new Image();
      try {
        loading.src=route(path);
        await loading.decode();
        if(!disposed) paint(canvas,loading);
      } catch {
        if(!disposed) canvas.replaceWith("—");
      } finally { loading.removeAttribute("src"); }
    }
    active=false;
  }
  function paint(canvas,image) {
    const w=image.videoWidth||image.naturalWidth,h=image.videoHeight||image.naturalHeight;
    const k=Math.min(canvas.width/w,canvas.height/h);
    canvas.getContext("2d").drawImage(image,(canvas.width-w*k)/2,(canvas.height-h*k)/2,w*k,h*k);
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries) {
      if(entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    pump();
  },{root:strip});
  return {
    add(canvas,path) {waiting.set(canvas,path);observer.observe(canvas);},
    video(canvas,media) { if(!disposed && media.videoWidth) paint(canvas,media); },
    dispose() {disposed=true;observer.disconnect();loading?.removeAttribute("src");}
  };
}

export function variantGallery({frame,controls,options,facets,tags,choose,node,button,route,locked}) {
  const toolbar=node("div","",controls);
  toolbar.className="cp-gallery-bar";
  const position=node("strong","",toolbar);
  position.setAttribute("aria-live","polite");
  const input=node("input","",toolbar);
  input.placeholder="Найти вариант…";
  input.setAttribute("aria-label","Найти вариант");
  const only=button("По тегам",toolbar,()=>{limited=!limited;filter();});
  const strip=node("div","",controls);
  strip.className="cp-strip";
  const thumbs=thumbnails(strip,route);
  const items=options.map((v,i)=>{
    const b=button("",strip,()=>choose(v));
    b.setAttribute("aria-label",v.name);
    b.title=v.name+" · "+(v.imageOnly ? "Дополнительный фон" : "Авторская сцена");
    const canvas=node("canvas","",b);
    canvas.width=224; canvas.height=128;
    canvas.setAttribute("aria-hidden","true");
    if(videoFile.test(v.path)) b.className="cp-film";
    else thumbs.add(canvas,v.path);
    node("span",v.name,b);
    return {b,canvas,v,facet:facets[i]};
  });
  const caption=node("div","",frame);
  caption.className="cp-gallery-caption";
  function arrow(label,symbol,delta) {
    const b=button(symbol,frame,()=>step(delta));
    b.className="cp-step "+(delta===1?"cp-next":"cp-prev");
    b.setAttribute("aria-label",label);
    b.title=label;
    return b;
  }
  const prev=arrow("Предыдущий вариант","‹",-1), next=arrow("Следующий вариант","›",1);
  let current,shown,limited=tags.length>0 && items.some(item=>matches(item.facet,tags));
  only.hidden=!tags.length;
  function step(delta) {
    if(locked() || shown.length<2) return;
    const index=shown.indexOf(current);
    const target=shown[(index+delta+shown.length)%shown.length];
    const focused=strip.contains(document.activeElement);
    choose(target.v);
    if(focused) target.b.focus({preventScroll:true});
  }
  function sync() {
    const i=shown.indexOf(current);
    prev.hidden=next.hidden=shown.length<2;
    const name=current?.v.name??"";
    position.textContent=i<0 ? "Нет совпадений" : (i+1)+" / "+shown.length+" · "+name;
    caption.textContent=i<0 ? name : position.textContent;
    if(i<0) return;
    const b=current.b;
    const left=b.offsetLeft,right=left+b.offsetWidth;
    if(left<strip.scrollLeft || right>strip.scrollLeft+strip.clientWidth)
      strip.scrollLeft=left-(strip.clientWidth-b.offsetWidth)/2;
  }
  function filter() {
    only.setAttribute("aria-pressed",String(limited));
    shown=items.filter(item=>{
      item.b.hidden=!matches(item.facet,limited?tags:[],input.value.trim());
      return !item.b.hidden;
    });
    if(current && shown.length && !shown.includes(current)) choose(shown[0].v);
    else sync();
  }
  input.oninput=filter;
  filter();
  const main=frame.closest("main");
  main.onkeydown=e=>{
    if(e.target.matches("input,select,textarea,video") || e.altKey || e.ctrlKey || e.metaKey || shown.length<2) return;
    if(e.key==="ArrowLeft" || e.key==="ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      step(e.key==="ArrowLeft" ? -1 : 1);
    }
  };
  return {
    select(v,media) {
      current=items[options.indexOf(v)];
      for(const item of items) item.b.setAttribute("aria-pressed",String(item===current));
      if(videoFile.test(v.path)) {
        const canvas=current.canvas;
        media.addEventListener("loadeddata",()=>thumbs.video(canvas,media),{once:true});
      }
      sync();
    },
    dispose(){main.onkeydown=null;thumbs.dispose();}
  };
}
