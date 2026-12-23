import {mobileDevice} from './spring.js';
import {attachTouchEdge} from './touch-edge.js';
import {homePanAxis} from './home-gesture.js';
import {trackMovement,releaseVelocity} from './release-velocity.js';
import {createEdgeWheel,wheelAxis} from './trackpad.js';

// Native list return sampled at 30 Hz from the app-list recording (frames88–94).
const returnTail=[1,.90116,.6065,.39123,.24468,.11525,0];
const tail=t=>{const f=Math.max(0,Math.min(6,t*.03)),i=Math.floor(f);return returnTail[i]+((returnTail[i+1]??0)-returnTail[i])*(f-i)};

/** Mouse manipulation; Android/iOS/iPadOS keep their native scrolling and only stretch at its ends. */
export function attachNativeScroll(scroller,options={}){
 const content=options.content||scroller.firstElementChild,edgeWheel=createEdgeWheel();
 let offset=0,scaleY=1,frame,drag,clickUntil=0,wheelTimer;
 const ratio=()=>scroller.closest('.phone').clientWidth/480;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const max=()=>Math.max(0,scroller.scrollHeight-scroller.clientHeight);
 function paint(){
  const compress=options.compression||0;
  scaleY=compress?Math.max(.93,1-Math.abs(offset)/ratio()/compress):1;
  content.style.transformOrigin=offset<0?'0 100%':'0 0';
  content.style.transform=offset?`translateY(${offset}px) scaleY(${scaleY})`:'';
  options.onPosition?.({scroll:scroller.scrollTop,offset,scale:scaleY});
 }
 const pending=new Set();
 function present(action){if(!options.inputDelay){action();return}const timer=setTimeout(()=>{pending.delete(timer);action()},options.inputDelay);pending.add(timer)}
 function stop(){cancelAnimationFrame(frame);clearTimeout(wheelTimer);for(const timer of pending)clearTimeout(timer);pending.clear();frame=undefined}
 function spring(){
  stop();const initial=offset,start=performance.now();
  if(!initial)return;
  if(reduced.matches){offset=0;paint();return}
  const tick=now=>{const t=Math.max(0,now-start);offset=t>=200?0:initial*tail(t);paint();if(t<200)frame=requestAnimationFrame(tick);else frame=undefined};
  frame=requestAnimationFrame(tick);
 }
 function pull(amount){
  if(reduced.matches)return;
  const limit=123.25*ratio();
  offset=Math.max(-limit,Math.min(limit,offset+amount*.65));paint();
 }
 function moveBy(delta){
  if(offset){
   const next=offset+delta*.65;
   if(Math.sign(next)!==Math.sign(offset)){offset=0;paint();scroller.scrollTop-=delta}
   else pull(delta);
  }else{
   const before=scroller.scrollTop;scroller.scrollTop-=delta;
   const residual=delta+(scroller.scrollTop-before);
   if(Math.abs(residual)>.1&&(scroller.scrollTop<1||scroller.scrollTop>max()-1))pull(residual);
   options.onPosition?.({scroll:scroller.scrollTop,offset,scale:scaleY});
  }
 }
 function momentum(velocity){
  stop();if(reduced.matches||Math.abs(velocity)<.06)return;
  const start=performance.now(),initial=scroller.scrollTop;
  // A short native flick; continuous pointer movement still maps directly.
  const duration=options.linearCoast||200,distance=-velocity*(options.linearCoast?duration*.9:100);
  const tick=now=>{const t=Math.max(0,Math.min(1,(now-start)/duration));const value=initial+distance*(options.linearCoast?t:1-Math.pow(1-t,3));scroller.scrollTop=Math.max(0,Math.min(max(),value));options.onPosition?.({scroll:scroller.scrollTop,offset:0,scale:1});if(t<1)frame=requestAnimationFrame(tick);else frame=undefined};
  frame=requestAnimationFrame(tick);
 }
 function down(e){
  const excluded=e.target.closest(options.fields?'select,[data-native-scroll],.app-bar':'input,textarea,select,[data-native-scroll],.app-bar');
  if(e.pointerType!=='mouse'||e.button||(excluded&&(!options.panorama||scroller.contains(excluded))))return;
  edgeWheel.reset();stop();clickUntil=0;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,last:e.clientY,time:performance.now(),velocity:0,samples:[],active:false,
    button:options.panorama&&e.target.closest('button'),travel:0};
 }
 function move(e){
  if(drag?.id!==e.pointerId)return;
  if(e.pointerType==='mouse'&&!(e.buttons&1)){cancel(e);return}
  // A host mouse outside the emulator glass no longer supplies guest motion, so the pan holds still there (as in spring.js).
  const glass=options.clip&&scroller.closest('.display')?.getBoundingClientRect();
  if(glass&&(e.clientX<glass.left||e.clientX>=glass.right||e.clientY<glass.top||e.clientY>=glass.bottom)){drag.samples.length=0;drag.velocity=0;return}
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(drag.button)drag.travel=Math.max(drag.travel,Math.hypot(dx,dy));
  if(!drag.active){
   if(options.appList){
    const axis=homePanAxis(dx,dy,scroller.clientWidth,true);
    if(axis==='horizontal'){drag=null;return}
    if(axis!=='vertical')return;
    drag.last=drag.y+Math.sign(dy)*21*ratio();
   }else{
    const slop=options.panorama?21*ratio():8;
    if(Math.abs(dx)>slop&&Math.abs(dx)>Math.abs(dy)){drag=null;return}
    if(Math.abs(dy)<slop||Math.abs(dy)<Math.abs(dx)*1.15)return;
    if(options.panorama)drag.last=drag.y+Math.sign(dy)*21*ratio();
   }
   drag.active=true;options.onDrag?.(true);scroller.setPointerCapture(e.pointerId);
  }
  e.preventDefault();e.stopPropagation();
  if(options.appList){
   for(const point of e.getCoalescedEvents?.()||[])trackMovement(drag.samples,point.clientY,point.timeStamp);
   trackMovement(drag.samples,e.clientY,e.timeStamp);
  }
  const now=performance.now(),delta=e.clientY-drag.last,dt=Math.max(1,now-drag.time);
  drag.velocity=delta/dt;drag.last=e.clientY;drag.time=now;present(()=>moveBy(delta));
 }
 function up(e){
  if(drag?.id!==e.pointerId)return;
  const old=drag;drag=null;if(!old.active)return;options.onDrag?.(false);
  e.preventDefault();e.stopPropagation();
  if(scroller.hasPointerCapture(e.pointerId))scroller.releasePointerCapture(e.pointerId);
  const velocity=options.appList?releaseVelocity(old.samples,e.timeStamp):performance.now()-old.time<90?old.velocity:0;
  present(()=>offset?spring():momentum(velocity));
  // A small vertical exploration inside a store tile can pan the content
  // and still activate that same tile on release (50478565, contact 29).
  if(old.button&&old.travel<=32*ratio()&&old.button.contains(document.elementFromPoint(e.clientX,e.clientY)))old.button.click();
  clickUntil=performance.now()+350;
 }
 function cancel(e){if(drag?.id===e.pointerId){drag=null;if(scroller.hasPointerCapture(e.pointerId))scroller.releasePointerCapture(e.pointerId);options.onDrag?.(false);spring()}}
 function wheelPull(amount){
  if(reduced.matches)return;
  const limit=123.25*ratio();
  const next=offset+amount*.38*(1-Math.min(Math.abs(offset)/limit,.95));
  offset=Math.max(-limit,Math.min(limit,next));paint();
 }
 function wheel(e){
  const excluded=e.target.closest('input,textarea,select,[data-native-scroll],.app-bar');
  if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||(excluded&&(!options.panorama||scroller.contains(excluded))))return;
  if(wheelAxis(e)!=='y')return;
  const down=e.deltaY>0,edge=down?scroller.scrollTop>=max()-1:scroller.scrollTop<=0;
  const action=edgeWheel.step(e,scroller.clientHeight,{atEdge:edge,offset});
  if(action.kind==='ignore')return;
  if(e.cancelable)e.preventDefault();
  e.stopPropagation();
  if(action.kind==='absorb')return;
  if(action.kind==='release'){if(offset&&frame===undefined)spring();return}
  if(action.kind==='unwind'){
   stop();
   const next=offset+action.pixels;
   if(Math.sign(next)!==Math.sign(offset)||!next){offset=0;paint();scroller.scrollTop-=next;return}
   offset=next;paint();wheelTimer=setTimeout(spring,48);return;
  }
  stop();wheelPull(action.pixels);wheelTimer=setTimeout(spring,action.kind==='impulse'?32:48);
 }
 function click(e){if(performance.now()<clickUntil){e.preventDefault();e.stopImmediatePropagation()}}
 const blur=()=>{if(drag)cancel({pointerId:drag.id})};
 // A drag can leave a panorama's small scrolling region before clearing its dead zone.
 const moveTarget=options.panorama?window:scroller, capture=!!options.panorama;
 const detachEdge=mobileDevice&&!reduced.matches&&attachTouchEdge(scroller,{offset:()=>offset,grab:stop,release:spring,
  drag(delta){stop();moveBy(delta)},bounce(pixels){stop();wheelPull(pixels);wheelTimer=setTimeout(spring,32)}});
 if(!mobileDevice){scroller.addEventListener('pointerdown',down);moveTarget.addEventListener('pointermove',move,{capture,passive:false});window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',blur);scroller.addEventListener('lostpointercapture',cancel);scroller.addEventListener('wheel',wheel,{passive:false});scroller.addEventListener('click',click,true)}
 const detach=()=>{if(detachEdge)detachEdge();if(drag){const id=drag.id;drag=null;if(scroller.hasPointerCapture(id))scroller.releasePointerCapture(id);options.onDrag?.(false)}edgeWheel.reset();stop();scroller.removeEventListener('pointerdown',down);moveTarget.removeEventListener('pointermove',move,capture);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',blur);scroller.removeEventListener('lostpointercapture',cancel);scroller.removeEventListener('wheel',wheel);scroller.removeEventListener('click',click,true);content.style.transform='';content.style.transformOrigin=''};
 detach.stop=stop;
 detach.inspect=pose=>{stop();scroller.scrollTop=pose.scroll||0;offset=pose.offset||0;paint();if(pose.scale!==undefined){scaleY=pose.scale;content.style.transform=`translateY(${offset}px) scaleY(${scaleY})`}};
 return detach;
}
