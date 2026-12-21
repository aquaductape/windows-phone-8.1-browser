import {trackMovement} from './release-velocity.js';

/** Mouse pan for the event form. Native 1f179c51 contact 14 and cac15f5c contact 15 carry the speed of the last
 * 72ms of movement for about 100ms of travel after lifting, even after a pause before the lift. Touch keeps the
 * browser's own scrolling. */
export function attachPan(scroller,coast=100){
  let drag,frame,blockedUntil=0;
  const scale=()=>scroller.closest('.phone').clientWidth/480,stop=()=>{cancelAnimationFrame(frame);frame=0};
  function down(e){
    if(e.pointerType!=='mouse'||e.button||e.target.closest('input,textarea'))return;
    stop();drag={id:e.pointerId,y:e.clientY,top:scroller.scrollTop,samples:[],active:false};trackMovement(drag.samples,e.clientY,e.timeStamp);
  }
  function move(e){
    if(drag?.id!==e.pointerId)return;
    const dy=e.clientY-drag.y;
    if(!drag.active){if(Math.abs(dy)<8*scale())return;drag.active=true;scroller.setPointerCapture(e.pointerId)}
    e.preventDefault();e.stopPropagation();trackMovement(drag.samples,e.clientY,e.timeStamp);scroller.scrollTop=drag.top-dy;
  }
  function up(e){
    if(drag?.id!==e.pointerId)return;
    const {samples,active}=drag;drag=null;if(!active)return;
    if(scroller.hasPointerCapture(e.pointerId))scroller.releasePointerCapture(e.pointerId);
    blockedUntil=performance.now()+350;
    const first=samples[0],last=samples.at(-1),from=scroller.scrollTop,speed=last.time>first.time?(last.x-first.x)/(last.time-first.time):0;
    const target=Math.max(0,Math.min(scroller.scrollHeight-scroller.clientHeight,from-speed*coast*scale()));
    if(Math.abs(target-from)<1)return;
    const start=performance.now(),length=coast*2;
    const tick=now=>{const t=Math.min(1,(now-start)/length);scroller.scrollTop=from+(target-from)*(1-(1-t)**2);frame=t<1?requestAnimationFrame(tick):0};
    frame=requestAnimationFrame(tick);
  }
  const click=e=>{if(performance.now()<blockedUntil){e.preventDefault();e.stopImmediatePropagation()}};
  scroller.addEventListener('pointerdown',down);scroller.addEventListener('pointermove',move);scroller.addEventListener('pointerup',up);scroller.addEventListener('pointercancel',up);scroller.addEventListener('click',click,true);
  return()=>{stop();scroller.removeEventListener('pointerdown',down);scroller.removeEventListener('pointermove',move);scroller.removeEventListener('pointerup',up);scroller.removeEventListener('pointercancel',up);scroller.removeEventListener('click',click,true)};
}
