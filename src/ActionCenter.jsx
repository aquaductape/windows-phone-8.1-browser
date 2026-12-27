import {createSignal,onSettled} from 'solid-js';
import Icon from './Icon.jsx';
import {batteryPercent} from './battery.js';
import {quickActions,quickSlots} from './phone-preferences.js';
import {today,usePhoneTime} from './demo-date.js';
import {playActionSettingsExit} from './action-settings-motion.js';
import {attachControlContact} from './control-contact.js';
import {attachWheelSwipe} from './trackpad.js';
import {prefersReducedMotion as reduced} from './motion-math.js';
import {actionCenterDuration,actionCenterTail,actionCenterBodyOffset,actionCenterBackgroundOpacity,actionCenterBackgroundScale,actionCenterClosingBodyOffset,actionCenterClosingOpacity,actionCenterClosingEmpty} from './action-center-model.js';
import {mobileDevice} from './spring.js';
import {cancelContact} from './touch-edge.js';
import './action-center.css';
// A real phone keeps its own top edge for its own tray, so a finger may also start lower, over anything it would not drag.
const reach=96,draggable='.native-task-switcher,.looping-columns,.crop-stage,.native-start[data-presented=true]';



/** Shell surface: one clipped body, a fixed tray, and a finger-tracked handle. */
export default function ActionCenter(props){
 const time=usePhoneTime(()=>props.time||'4:04');
 const [visible,setVisible]=createSignal(false);
 let panel,body,handle,backdrop,empty,display,frame,gesture,wheelSwipe,height=0,maximum=800,scale=1,intended=0,suppressUntil=0,observer,settingsMotion=()=>{};
 let trackingFrame,tracking=[];
 const ratio=()=>scale;
 function stop(){cancelAnimationFrame(frame);cancelAnimationFrame(trackingFrame);frame=trackingFrame=undefined;tracking=[];settingsMotion();settingsMotion=()=>{}}
 function shown(next){
  if(visible()===next)return;
  setVisible(next);props.onOpenChange?.(next);
 }
 function paint(value,dragging=false,closingElapsed){
  height=Math.max(0,Math.min(maximum,value));
  const closing=closingElapsed!==undefined,nativeHeight=height*800/maximum;
  panel.style.height=`${height*ratio()}px`;
  body.style.transform=`translateY(${(closing?actionCenterClosingBodyOffset(closingElapsed):actionCenterBodyOffset(height))*ratio()}px)`;
  backdrop.style.height=`${(closing?Math.max(0,(maximum-25)*(1-closingElapsed/actionCenterDuration(false))):height)*ratio()}px`;
  const [emptyOpacity,emptyScale]=closing?actionCenterClosingEmpty(closingElapsed):[1,1];
  empty.style.opacity=emptyOpacity;empty.style.transform=`scaleY(${emptyScale})`;
  handle.classList.toggle('ac-handle-held',dragging);
  display.classList.toggle('ac-active',height>0||closing&&closingElapsed<250);
  display.style.setProperty('--ac-underlying-opacity',closing?actionCenterClosingOpacity(closingElapsed):actionCenterBackgroundOpacity(nativeHeight));
  display.style.setProperty('--ac-underlying-scale',closing?1:actionCenterBackgroundScale(nativeHeight));
 }
 function finish(target){
  paint(target);intended=target;
  if(!target)shown(false);
 }
 function present(at,position,rest){
  tracking.push({at,position,rest});
  if(trackingFrame!==undefined)return;
  function tick(now){
   trackingFrame=undefined;
   let latest;
   while(tracking.length&&tracking[0].at<=now)latest=tracking.shift();
   if(latest){
    paint(latest.position,latest.rest===undefined);
    if(latest.rest!==undefined){animate(latest.rest);return}
   }
   if(tracking.length)trackingFrame=requestAnimationFrame(tick);
  }
  trackingFrame=requestAnimationFrame(tick);
 }
 function animate(target,back=false){
  if(frame!==undefined&&intended===target)return;
  stop();intended=target;
  if(target)shown(true);
  if(reduced()||Math.abs(target-height)<.1){finish(target);return}
  const from=height,started=performance.now(),opening=target>from;
  const fullDuration=actionCenterDuration(opening);
  const compact=target>0&&target<maximum;
  const duration=compact?200:back?250:opening?fullDuration:fullDuration*Math.max(.45,from/maximum);
  const tick=now=>{
   const elapsed=Math.max(0,now-started);
   const time=compact?Math.max(0,elapsed-28)*fullDuration/(duration-28):back?elapsed:elapsed*fullDuration/duration;
   paint(target+(from-target)*actionCenterTail(time,opening),false,back?elapsed:undefined);
   if(elapsed<duration)frame=requestAnimationFrame(tick);
   else{frame=undefined;finish(target)}
  };
  frame=requestAnimationFrame(tick);
 }
 function releaseContact(){
  const contact=gesture;gesture=null;
  if(contact&&display.hasPointerCapture(contact.id))display.releasePointerCapture(contact.id);
  return contact;
 }
 function open(){animate(maximum)}
 function close(immediate=false){
  releaseContact();wheelSwipe?.cancel();
  if(immediate){stop();finish(0)}else animate(0,height>=maximum-.1);
 }
 function back(){if(!visible()&&height===0)return false;close();return true}
 function down(event){
  if(gesture||event.button||event.isPrimary===false)return;
  // Only suppress the click synthesized by the drawer drag. A fresh finger
  // can activate a control immediately, even within that old click window.
  suppressUntil=0;
  const y=(event.clientY-display.getBoundingClientRect().top)/ratio();
  const fromHandle=!!event.target.closest('.ac-handle');
  // The volume bar covers the status bar, and a pull from it is still a pull for this (b05f704b).
  const low=!visible()&&y>32&&!event.target.closest('.hw-bar');
  if(visible()&&!fromHandle||low&&(!mobileDevice||event.pointerType!=='touch'||y>reach||event.target.closest(draggable)))return;
  gesture={id:event.pointerId,y:event.clientY,x:event.clientX,fromHandle,low:low&&y,target:event.target,time:event.timeStamp,lastY:event.clientY,velocity:0,active:false};
 }
 // Keeps the browser from scrolling the page under a pull that started below the status bar.
 function hold(event){
  if(!gesture?.low)return;
  const {clientX,clientY}=event.touches[0];
  if(gesture.active||clientY-gesture.y>Math.abs(clientX-gesture.x)&&event.timeStamp-gesture.time<400){event.preventDefault();event.stopPropagation()}
 }
 function move(event){
  if(gesture?.id!==event.pointerId)return;
  const bounds=display.getBoundingClientRect();
  for(const point of event.getCoalescedEvents?.()||[])track(point,bounds);
  track(event,bounds);
  if(gesture?.active){event.preventDefault();event.stopImmediatePropagation()}
 }
 function track(event,bounds){
  if(!gesture||event.clientX<bounds.left||event.clientX>=bounds.right||event.clientY<bounds.top||event.clientY>=bounds.bottom)return;
  const dy=(event.clientY-gesture.y)/ratio(),dx=(event.clientX-gesture.x)/ratio();
  if(!gesture.active){
   if(Math.abs(dx)>8&&Math.abs(dx)>Math.abs(dy)){gesture=null;return}
   if(Math.abs(dy)<8||Math.abs(dy)<Math.abs(dx)||!gesture.fromHandle&&dy<0)return;
   if(gesture.low){
    if(event.timeStamp-gesture.time>400)return;
    // What was under the finger lets go, as it does when a list starts scrolling.
    gesture.id=null;
    cancelContact(gesture.target,event.pointerId);
    gesture.id=event.pointerId;
   }
   gesture.from=height;
   // A sparse first edge packet starts the pull near the recognition point.
   gesture.slop=gesture.fromHandle?(height>=maximum-.1?-25:0):Math.max(0,dy-17)-gesture.low;
   stop();gesture.active=true;shown(true);display.setPointerCapture(event.pointerId);
  }
  const elapsed=Math.max(1,event.timeStamp-(gesture.lastTime||gesture.time));
  if(event.clientY!==gesture.lastY){
   gesture.velocity=(event.clientY-gesture.lastY)/ratio()/elapsed;
   gesture.lastY=event.clientY;gesture.lastTime=event.timeStamp;
  }
  const position=Math.min(maximum,Math.max(57,gesture.from+dy-gesture.slop));
  if(gesture.position===position)return;
  gesture.position=position;
  // Dense manual paths show a 38–54 ms display lag on the native drawer.
  present(event.timeStamp+45,position);
 }
 function up(event){
  if(gesture?.id!==event.pointerId)return;
  const drag=releaseContact();
  if(!drag.active)return;
  event.preventDefault();event.stopImmediatePropagation();suppressUntil=performance.now()+350;
  const velocity=event.timeStamp-drag.lastTime<90?drag.velocity:0;
  // The quick actions and their handle form a resting stop at 284 native pixels.
  // A handle dragged out of this band returns to the adjacent endpoint.
  const compact=Math.min(284,maximum);
  const releaseY=(drag.lastY-display.getBoundingClientRect().top)/ratio();
  const {position}=drag;
  let target;
  if(drag.fromHandle)target=position<compact*.75?0:position>Math.max(compact,maximum/2)?maximum:compact;
  else if(releaseY>=compact-25&&releaseY<=compact)target=compact;
  else target=(Math.abs(velocity)>.35?velocity>0:position>Math.min(120,maximum/2))?maximum:0;
  present(Math.max(event.timeStamp,(tracking.at(-1)?.at||0)),position,target);
 }
 function cancel(event){
  if(!gesture||event.type==='lostpointercapture'&&event.target!==display||
    event.type!=='blur'&&gesture.id!==event.pointerId)return;
  const previous=releaseContact();
  if(previous.active)animate(previous.from);
 }
 function click(event){if(event.detail&&performance.now()<suppressUntil){event.preventDefault();event.stopImmediatePropagation()}}
 function settingsExit(options={}){
  stop();releaseContact();wheelSwipe?.cancel();shown(true);
  const motion=playActionSettingsExit({panel,body,handle,backdrop,empty,tray:panel.querySelector('.ac-tray'),display},{scale:ratio(),...options,onFinish:()=>{settingsMotion=()=>{};finish(0)}});
  const cancel=()=>{motion();settingsMotion=()=>{};if(visible())finish(maximum)};
  settingsMotion=cancel;return Object.assign(cancel,{duration:motion.duration,entryEpoch:motion.entryEpoch,finished:motion.finished});
 }
 function quickSetting(key){if(props.onQuickSetting){if(key==='wifi'||key==='camera')close(true);props.onQuickSetting(key)}else props.toggle?.(key)}
 onSettled(()=>{
  display=panel.closest('.display');scale=display.closest('.phone').clientWidth/480;maximum=display.clientHeight/ratio();paint(0);
  const detachContact=attachControlContact(panel,'.ac-quick-grid>button,.ac-all-settings');
  let wheelStart=0;
  wheelSwipe=attachWheelSwipe(display,{
   axis:'y',capture:true,allowNested:true,continuous:true,
   disabled(e){
    if(gesture?.active)return true;
    if(visible())return false;
    if(display.querySelector('.status-bar:disabled,.native-task-switcher,.scrim'))return true;
    return !e.target.closest('.status-bar,.ac-edge')||e.deltaY>=0;
   },
   onStart(){stop();wheelStart=height;shown(true)},
   onMove(total){paint(Math.max(0,Math.min(maximum,wheelStart+total/ratio())),true)},
   onEnd(total,velocity){
    const compact=Math.min(284,maximum);
    let target;
    if(wheelStart===0)target=height>=compact-35&&height<=compact+35&&Math.abs(velocity)<.3?compact:(velocity>.25||height>90)?maximum:0;
    else if(wheelStart>=maximum-1)target=(velocity<-.25||height<maximum-75)?0:maximum;
    else target=height<compact*.78||velocity<-.25?0:height>compact*1.25||velocity>.25?maximum:compact;
    animate(target);
   },
   onCancel(){animate(wheelStart)}
  });
  const listeners=new AbortController(),{signal}=listeners,early={capture:true,passive:false,signal};
  display.addEventListener('pointerdown',down,early);
  display.addEventListener('pointermove',move,early);
  display.addEventListener('touchmove',hold,early);
  display.addEventListener('click',click,early);
  display.addEventListener('lostpointercapture',cancel,{signal});
  window.addEventListener('pointerup',up,early);
  window.addEventListener('pointercancel',cancel,early);
  window.addEventListener('blur',cancel,{signal});
  observer=new ResizeObserver(()=>{
   const fullyOpen=height>=maximum-.1;scale=display.closest('.phone').clientWidth/480;maximum=display.clientHeight/ratio();
   if(fullyOpen){stop();finish(maximum)}else paint(height);
  });
  observer.observe(display);
  props.onReady?.({open,close,back,settingsExit,isOpen:()=>visible()});
  return()=>{
   stop();releaseContact();wheelSwipe?.();detachContact();observer.disconnect();props.onReady?.(null);
   display.classList.remove('ac-active');
   display.style.removeProperty('--ac-underlying-opacity');display.style.removeProperty('--ac-underlying-scale');
   listeners.abort();
  };
 });
 return <><button class="ac-edge" aria-label="Open action center" inert={visible()} onClick={open}/><section class="native-action-center" data-state={visible()?'open':'closed'} ref={el=>{panel=el}} role="dialog" aria-label="Action center" aria-modal="true" aria-hidden={visible()?'false':'true'} inert={!visible()}>
  <div class="ac-black-background" ref={el=>{backdrop=el}}/>
  <header class="ac-tray">
   <span class="ac-signal"><Icon name={props.toggles?.airplane?'airplane':'signal'}/></span><span class="ac-battery"><Icon name="battery"/></span><time>{time()}</time>
   <span class="ac-network">Fake GSM Network LTE</span><span class="ac-percentage">{batteryPercent()}%</span><span class="ac-date">{props.date||`${today.getMonth()+1}/${today.getDate()}`}</span>
  </header>
  <div class="ac-content-clip"><div class="ac-body" ref={el=>{body=el}}>
   <div class="ac-quick-grid">{quickSlots().map(key=><button class={{'is-on':!!props.toggles?.[key]}} aria-label={quickActions[key]} aria-pressed={String(!!props.toggles?.[key])} onClick={()=>quickSetting(key)}><Icon name={key}/><span>{key==='bluetooth'&&props.toggles?.bluetooth?'NOT\nCONNECTED':key==='airplane'?'AIRPLANE\nMODE':quickActions[key].toUpperCase()}</span></button>)}</div>
   <button class="ac-all-settings" onClick={event=>props.onSettings?.(event)}><Icon name="settings"/><span>ALL SETTINGS</span></button>
   <p class="ac-empty" ref={el=>{empty=el}}>No notifications</p>
  </div></div>
  <button class="ac-handle" aria-label="Close action center" onClick={()=>close()} ref={el=>{handle=el}}><i/></button>
 </section></>;
}
