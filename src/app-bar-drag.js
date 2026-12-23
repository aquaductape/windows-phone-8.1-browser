// Every bar with an ellipsis follows a finger from the ellipsis or a blank part, never from a command
// (Messaging 1ea81d5d, 144d54f9, 0a9e97da): it starts after 24 px, then releases 30 px or more along to finish the
// move and less than that to spring back.
export function attachBarDrag(phone){
  let drag,swallow;
  function down(e){
    swallow=false;
    const bar=e.isPrimary&&!e.button&&e.target.closest('.app-bar,.music-native-bar,.native-phone footer'),more=bar&&bar.querySelector(':scope>[aria-label^=More]'),button=e.target.closest('button');
    drag=more&&(!button||button===more)?{id:e.pointerId,bar,more,y:e.clientY,scale:phone.clientWidth/480}:null;
  }
  function move(e){
    if(drag?.id!==e.pointerId)return;
    const {bar,more,scale}=drag;
    if(!drag.active){
      if(Math.abs(e.clientY-drag.y)<24*scale)return;
      Object.assign(drag,{active:true,open:bar.offsetHeight>80*scale,y:e.clientY,from:bar.offsetHeight});
      for(const settling of bar.getAnimations())settling.cancel();
      bar.style.transition='none';bar.setPointerCapture(e.pointerId);
      // Opening first mounts the labels and menu that the finger uncovers.
      if(!drag.open)more.click();
    }
    bar.style.height='';
    const full=bar.offsetHeight,rest=drag.open?Math.min(drag.from,72*scale):drag.from;
    bar.style.height=Math.max(rest,Math.min(full,drag.from+drag.y-e.clientY))+'px';
  }
  function up(e){
    if(drag?.id!==e.pointerId)return;
    const {active,bar,more,open,y,scale}=drag;drag=0;
    if(!active)return;
    swallow=true;
    const commit=e.type==='pointerup'&&(open?e.clientY-y:y-e.clientY)>=30*scale;
    // An opened bar is already open here; close it unless an upward drag committed or a downward one did not.
    if(open===commit)more.click();
    requestAnimationFrame(()=>{
      const height=bar.offsetHeight;bar.style.height='';
      if(!matchMedia('(prefers-reduced-motion:reduce)').matches)bar.animate([{height:height+'px'},{height:bar.offsetHeight+'px'}],{duration:300,easing:'cubic-bezier(.19,.8,.35,1)'});
      bar.style.transition='';
    });
  }
  const click=e=>{if(swallow&&e.detail){e.stopPropagation();e.preventDefault()}};
  const events={pointerdown:down,pointermove:move,pointerup:up,pointercancel:up,click};
  for(const type in events)phone.addEventListener(type,events[type],true);
}
