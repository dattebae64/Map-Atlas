// Keep the media in its original DOM position so video playback survives expansion.
export function enableViewer(dialog, box, media, video) {
  box.className="cp-media";
  const toggle=document.createElement("button");
  toggle.type="button";
  toggle.className="cp-expand";
  toggle.textContent="⛶";
  box.append(toggle);
  const label=()=> {
    toggle.title=active ? "Закрыть просмотр (Esc)" : "Увеличить превью";
    toggle.setAttribute("aria-label",toggle.title);
    toggle.setAttribute("aria-expanded",String(active));
    toggle.textContent=active ? "×" : "⛶";
  };
  let active=false, scale=1, x=0, y=0, drag=null, origin, scrollTop;
  const blocked=[];
  const main=()=>box.closest("main");
  function paint() {
    const limitX=(scale-1)*box.clientWidth/2, limitY=(scale-1)*box.clientHeight/2;
    x=Math.max(-limitX,Math.min(limitX,x));
    y=Math.max(-limitY,Math.min(limitY,y));
    media.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')';
  }
  function zoom(factor,px,py) {
    const next=Math.min(8,Math.max(1,scale*factor));
    x=px-(px-x)*next/scale;
    y=py-(py-y)*next/scale;
    scale=next;
    paint();
  }
  function close() {
    if(!active) return;
    active=false;
    dialog.removeEventListener("cancel",cancel);
    box.hidePopover();
    box.removeAttribute("popover");
    media.style.removeProperty("transform");
    for(const el of blocked) el.inert=false;
    blocked.length=0;
    drag=null; scale=1; x=y=0;
    label();
    main().scrollTop=scrollTop;
    (origin.isConnected ? origin : toggle).focus({preventScroll:true});
  }
  function cancel(event) { event.preventDefault(); close(); }
  function open() {
    if(active) return;
    origin=document.activeElement===toggle ? toggle : video ? toggle : media;
    scrollTop=main().scrollTop;
    box.setAttribute("popover","manual");
    box.showPopover();
    active=true;
    for(let child=box; child!==dialog; child=child.parentElement) {
      for(const el of child.parentElement.children) {
        if(el!==child && !el.inert) { el.inert=true; blocked.push(el); }
      }
    }
    label();
    toggle.focus({preventScroll:true});
    dialog.addEventListener("cancel",cancel);
  }
  label();
  toggle.onclick=()=>active ? close() : open();
  function setMedia(next,isVideo) {
    media=next;
    video=isVideo;
    if(!video) {
      media.tabIndex=0;
      media.draggable=false;
      media.setAttribute("role","button");
      media.setAttribute("aria-label","Увеличить: "+media.alt);
      media.onclick=open;
    }
    if(active) {
      drag=null;
      paint();
      if(!box.contains(document.activeElement)) toggle.focus({preventScroll:true});
    }
  }
  if(media) setMedia(media,video);
  box.onkeydown=event=>{
    if(active && event.key==="Escape") {event.preventDefault(); event.stopPropagation(); close();}
    else if(!active && event.target===media && !video && ["Enter"," "].includes(event.key)) { event.preventDefault(); open(); }
    else if(active && ["+","=","-"].includes(event.key)) {event.preventDefault(); zoom(event.key==="-" ? 0.8 : 1.25,0,0);}
  };
  box.addEventListener("wheel",event=>{
    if(!active) return;
    event.preventDefault();
    const rect=box.getBoundingClientRect();
    zoom(event.deltaY<0 ? 1.2 : 1/1.2,event.clientX-rect.left-rect.width/2,event.clientY-rect.top-rect.height/2);
  },{passive:false});
  box.onpointerdown=event=>{
    if(!active || scale===1 || event.target!==media || event.button!==0) return;
    if(video && event.clientY>media.getBoundingClientRect().bottom-60*scale) return;
    event.preventDefault();
    drag={id:event.pointerId,dx:event.clientX-x,dy:event.clientY-y};
    box.setPointerCapture(event.pointerId);
  };
  box.onpointermove=event=>{
    if(drag?.id!==event.pointerId) return;
    x=event.clientX-drag.dx; y=event.clientY-drag.dy; paint();
  };
  box.onlostpointercapture=()=>{drag=null;};
  return {close,setMedia};
}
