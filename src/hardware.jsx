import {createEffect,createSignal,For,onSettled,Show} from 'solid-js';
import {Portal} from '@solidjs/web';
import Icon from './Icon.jsx';
import {accent,media,ringer,setMedia,setRinger,setVibrate,shell,vibrate} from './phone-preferences.js';
import {today,usePhoneTime,weekdays} from './demo-date.js';
import {prefersReducedMotion as reduced} from './motion-math.js';
import {framed,models} from './phone-frame.js';
import './hardware.css';

// Recordings b9c521ab and 23468993 (volume), f6a46bec (power, lock) and 8c883aa1 (camera).
const [screen,setScreen]=createSignal('on'),[volume,setVolume]=createSignal('');
const display=()=>document.querySelector('.phone>.display'),root=document.documentElement;
const art=name=>document.querySelector(`.phone-frame [data-key="${name}"]`);

/* ---- volume: the first press only shows the bar, which leaves 2650 ms after the last use. A tap anywhere on it opens
   the panel; a pull down is the action center's, and sends the bar away (b05f704b). ---- */
let touch,panel,leaving,idle;
const drop='linear(0,.5 7%,.8 14%,.96 20%,1.04 27%,1.09 34%,1.125 41%,1.16 51%,1.107 64%,1.07 71%,1.035 88%,1)',lift='linear(0,.018 6%,.09 21%,.18 38%,.32 54%,.52 75%,.66 83%,.8 92%,1)';
const unfold='linear(0,.206 5%,.37 9%,.5 15%,.61 20%,.75 29%,.83 37%,.9 51%,.947 61%,.968 73%,.988 88%,1)',fold='linear(0,.03 14%,.09 29%,.18 43%,.307 57%,.485 71%,.73 86%,1)';
const slide=(frames,duration,easing)=>panel.animate(frames,{duration:reduced()?0:duration,easing,fill:'forwards'});
function stay(){clearTimeout(idle);idle=setTimeout(hideVolume,2650)}
function hideVolume(){
 clearTimeout(idle);if(!volume()||leaving)return;
 const height=getComputedStyle(panel).height;
 leaving=volume()==='open'?slide({height:[height,'0px']},194,fold):slide({transform:['none','translateY(-100%)']},167,lift);
 leaving.finished.then(()=>{leaving=null;setVolume('')},()=>{});
}
function showVolume(){leaving?.cancel();leaving=null;setVolume('bar');stay();requestAnimationFrame(()=>panel&&slide({transform:['translateY(-100%)','none']},205,drop))}
function unfoldVolume(){if(volume()==='open')return hideVolume();setVolume('open');stay();slide({height:['11.666667cqw','63.125cqw']},300,unfold)}
function step(by){
 if(screen()==='off')return;
 if(!volume()||leaving)return showVolume();
 setRinger(level=>Math.min(10,Math.max(0,Math.ceil(level)+by)));stay();
}
const bell='M10 1.4c.8 0 1.4.6 1.4 1.3 2.8.6 4.4 2.9 4.4 6 0 4.7 1 6.2 2.9 8V18.2H1.3V16.7c1.9-1.8 2.9-3.3 2.9-8 0-3.1 1.6-5.4 4.4-6 0-.7.6-1.3 1.4-1.3ZM7.4 19.7h5.2a2.6 2.6 0 0 1-5.2 0Z';
const note='M9 1h1.8c.4 3.5 5.2 4.7 5.2 9.7 0 1.6-.5 3-1.3 4.2.2-3.5-1.4-5.5-3.9-6.1V18.3c0 2.2-1.9 4.1-4.1 4.1-1.7 0-2.9-1-2.9-2.5 0-2.1 1.9-3.8 4.2-3.8.4 0 .7 0 1 .1Z';
const buzz='M6 3.5 3 9l3 2.5-3.5 5.5M11.5 3 8.5 8.5l3 2.5L7 18M17 6l-3 5.5 3 2.5-3.5 5.5';
const Glyph=props=><svg class="hw-glyph" viewBox="0 0 20 24" aria-hidden="true"><path d={props.d} fill={props.d===buzz?'none':'currentColor'} stroke={props.d===buzz?'currentColor':'none'} stroke-width="1.8"/></svg>;

function Level(props){
 let before=0,track;
 const at=()=>props.level()/props.most,shown=()=>Math.ceil(props.level());
 const set=level=>{props.set(Math.min(props.most,Math.max(0,level)));stay()};
 const point=event=>{const box=track.getBoundingClientRect(),unit=box.width/395;set((event.clientX-box.left-6*unit)/(383*unit)*props.most)};
 const mute=()=>{const now=shown();if(now){before=now;set(0)}else set(before||1)};
 return <div class="hw-level">
  <p><b>{String(shown()).padStart(2,'0')}</b><span>/{props.most}</span> {props.label}</p>
  <button aria-label={`${shown()?'Mute':'Unmute'} ${props.label}`} onClick={mute}><Glyph d={props.icon==='note'?note:!shown()&&vibrate()?buzz:bell}/></button>
  <div class="hw-track" role="slider" tabindex="0" aria-label={props.label} aria-valuemin="0" aria-valuemax={props.most} aria-valuenow={shown()} ref={el=>{track=el}}
   onPointerDown={event=>{track.setPointerCapture(event.pointerId);point(event)}} onPointerMove={event=>{if(track.hasPointerCapture(event.pointerId))point(event)}}
   onKeyDown={event=>{const by={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[event.key];if(by){event.preventDefault();event.stopPropagation();set(shown()+by)}}}>
   <i style={{width:`${at()*96.962}%`}}/><i class="hw-thumb" style={{left:`${at()*96.962}%`}}/>
  </div>
 </div>;
}
function follow(event){
 if(!touch||touch.done)return;
 const down=event.clientY-touch.y,across=Math.abs(event.clientX-touch.x);touch.far=Math.max(touch.far,Math.abs(down),across);
 if(volume()==='bar'&&!touch.under&&down>=8*unit()&&down>across){touch=null;hideVolume()}
}
function Volume(){
 return <section class={['hw-volume',{'hw-bar':volume()==='bar'}]} aria-label="Volume" ref={el=>{panel=el}} onPointerUp={()=>{stay();if(touch)touch.done=true}} onPointerCancel={()=>{touch=null}}
  onPointerDown={event=>{stay();touch={x:event.clientX,y:event.clientY,far:0,under:!!document.querySelector('.native-action-center[data-state=open]')}}}
  onClick={event=>{if(volume()==='bar'&&!event.target.closest('button')&&touch?.far<8)unfoldVolume()}}>
  <Level label="Ringer + Notifications" most={10} level={ringer} set={setRinger}/>
  <Level label="Media + Apps" most={30} level={media} set={setMedia} icon="note"/>
  <button class="hw-vibrate" aria-pressed={vibrate()?'true':'false'} onClick={()=>{setVibrate(!vibrate());stay()}}><Glyph d={buzz}/>VIBRATE {vibrate()?'ON':'OFF'}</button>
  <button class="hw-more" aria-label={volume()==='open'?'Close volume':'More volume settings'} aria-expanded={volume()==='open'?'true':'false'} onClick={unfoldVolume}/>
 </section>;
}

/* ---- power: black at once; any wake shows the lock screen, lifted by a swipe ---- */
let sheet,words,raf,raised=0,drag;
const fallen=t=>t*t,risen=t=>1-(1-t)**2;
// How the rest of the way goes once let go, from a slow start.
const away=[[0,0],[.1,.023],[.19,.074],[.31,.137],[.41,.21],[.5,.3],[.6,.4],[.67,.46],[.77,.6],[.87,.757],[1,1]];
const gone=t=>{const i=Math.max(1,away.findIndex(([at])=>at>=t)),[a,b]=away[i-1],[c,d]=away[i];return b+(d-b)*(t-a)/(c-a)};
const unit=()=>(display()?.clientWidth||480)/480;
function raise(to){
 raised=Math.max(0,to);if(!sheet)return;
 sheet.style.transform=`translateY(${-raised*unit()}px)`;words.style.opacity=Math.min(1,Math.max(0,1-(raised-150)/280));
}
function play(steps,done){
 cancelAnimationFrame(raf);let from=raised,started=performance.now();
 if(reduced()){raise(steps.at(-1)[0]);done?.();return}
 const tick=now=>{
  const [to,length,ease]=steps[0],t=Math.min(1,Math.max(0,(now-started)/length));raise(from+(to-from)*ease(t));
  if(t===1){steps.shift();from=to;started+=length;if(!steps.length)return done?.()}
  raf=requestAnimationFrame(tick);
 };
 raf=requestAnimationFrame(tick);
}
const hop=()=>[[40,390,risen],[0,424,fallen],[15,313,risen],[0,388,fallen]];
const settle=()=>play([[0,375*Math.sqrt(raised/80),fallen],...hop()]);
const unlock=()=>play([[800,290,gone]],()=>{setScreen('on')});
function wake(bounce){raised=0;setScreen('lock');if(bounce)requestAnimationFrame(()=>play(hop()))}
function power(){
 cancelAnimationFrame(raf);drag=null;clearTimeout(idle);
 if(screen()==='off')return wake();
 setVolume('');setScreen('off');
}
// While the screen is off or locked, nothing under it may hear a touch, nor may Back, Start and Search do their usual work.
function guard(event){
 if(screen()==='on')return;
 const key=event.target.closest?.('.navigation-bar button'),inside=event.target.closest?.('.phone');
 if(!inside&&!drag||event.target.closest?.('.hw-volume'))return;
 event.stopImmediatePropagation();
 if(key){
  if(event.type!=='click')return;
  event.preventDefault();
  if(key.getAttribute('aria-label')==='Start'){if(screen()==='off')wake(true);else if(!raised)play(hop())}
  return;
 }
 if(screen()==='off'||event.isPrimary===false)return;
 if(event.type==='pointerdown'&&!event.button){
  cancelAnimationFrame(raf);drag={id:event.pointerId,y:event.clientY,from:raised,last:event.clientY,at:event.timeStamp,speed:0,far:0};
  sheet.setPointerCapture(event.pointerId);
 }else if(drag?.id===event.pointerId&&event.type==='pointermove'){
  const up=(drag.y-event.clientY)/unit(),since=Math.max(1,event.timeStamp-drag.at);
  if(event.clientY!==drag.last)drag.speed=(drag.last-event.clientY)/unit()/since;
  drag.last=event.clientY;drag.at=event.timeStamp;drag.far=Math.max(drag.far,Math.abs(up));raise(drag.from+up);
 }else if(drag?.id===event.pointerId&&(event.type==='pointerup'||event.type==='pointercancel')){
  const {speed,at,far}=drag;drag=null;
  if(event.type==='pointerup'&&(raised>240||raised>20&&speed>.35&&event.timeStamp-at<90))unlock();
  else if(far<8&&!raised)play(hop());
  else settle();
 }
}
function Lock(){
 const time=usePhoneTime(),month=today.toLocaleString('en-US',{month:'long'});
 onSettled(()=>{sheet.focus({preventScroll:true});raise(raised)});
 return <div class="hw-lock">
  <div class="hw-sheet" role="button" tabindex="0" aria-label="Lock screen. Swipe up to unlock" ref={el=>{sheet=el}} onKeyDown={event=>{event.stopPropagation();if(['Enter',' ','ArrowUp'].includes(event.key)){event.preventDefault();unlock()}}}>
   <div class="hw-words" ref={el=>{words=el}}><time>{time()}</time><p>{weekdays[today.getDay()]}<br/>{month} {today.getDate()}</p></div>
  </div>
  <div class="hw-tray"><Icon name="signal"/><Icon name="battery"/></div>
 </div>;
}

/* ---- the keys on the case ---- */
const names={up:'Volume up',down:'Volume down',power:'Power',camera:'Camera'};
function act(name){
 if(name==='power')return power();
 if(name!=='camera')return step(name==='up'?1:-1);
 if(screen()!=='on')return;
 const shutter=document.querySelector('.route-session[data-active=true] .cam-shutter');
 if(shutter)shutter.click();else if(!document.querySelector('.route-session[data-active=true] .page-camera'))shell.launch?.('camera');
}
function Keys(){
 let repeat,held='',kb='',since=0;
 const model=()=>models[framed()];
 // Names keep each key's element from model to model; only its place changes.
 const keys=()=>['up','down','power',...(model()?.side.camera?['camera']:[])];
 const place=name=>{
  const {size:[w,h],side}=model()||models[920],[a,b]=side.volume,middle=(a+b)/2,[top,bottom]=name==='up'?[a,middle]:name==='down'?[middle,b]:side[name]||[0,0];
  return {left:`${side.x/w*100}%`,top:`${top/h*100}%`,height:`${(bottom-top)/h*100}%`};
 };
 const drawn=name=>art(name)||art('volume');
 const press=name=>{held=name;since=performance.now();const key=drawn(name);if(key)key.dataset.press=name};
 // Up and down are one rocker, so each lets go of its own press only, and even a quick tap is seen to go in.
 const release=name=>{
  if(held===name){held='';clearTimeout(repeat)}
  const pressed=since,key=drawn(name),up=()=>{if(held!==name&&since===pressed&&key?.dataset.press===name)delete key.dataset.press};
  // The first press also builds the volume bar, which can hold up the frames, so the way in is waited for, not timed.
  Promise.allSettled(key?.getAnimations().map(way=>way.finished)||[]).then(()=>setTimeout(up,Math.max(0,since+130-performance.now())));
 };
 const near=(name,on)=>drawn(name)?.classList.toggle('near',on);
 const hover=(event,name,on)=>{if(event.pointerType!=='touch')near(name,on)};
 function down(event,name){
  if(event.button)return;
  try{event.currentTarget.setPointerCapture(event.pointerId)}catch{}
  press(name);act(name);clearTimeout(repeat);
  if(name==='up'||name==='down')repeat=setTimeout(function again(){step(name==='up'?1:-1);repeat=setTimeout(again,110)},500);
 }
 return <Show when={model()}><div class="side-keys">
  <For each={keys()}>{name=><><Show when={model()?.side.reach}><i style={{...place(name),left:`${model().side.reach/model().size[0]*100}%`,width:`${(model().side.x-model().side.reach)/model().size[0]*100}%`}} onPointerEnter={event=>hover(event,name,true)} onPointerLeave={event=>hover(event,name,false)}/></Show><button aria-label={names[name]} title={names[name]} style={place(name)}
   onPointerEnter={event=>hover(event,name,true)} onPointerLeave={event=>hover(event,name,false)} onFocus={event=>{if(event.currentTarget.matches(':focus-visible')){kb=name;near(name,true)}}} onBlur={()=>{if(kb===name){kb='';near(name,false)}release(name)}}
   onPointerDown={event=>down(event,name)} onPointerUp={()=>release(name)} onPointerCancel={()=>release(name)}
   onClick={event=>{if(event.detail)return;press(name);act(name);release(name)}}/></>}</For>
 </div></Show>;
}
const Shade=props=><filter id={props.id} x="-25%" y="-25%" width="150%" height="150%" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="linear" slope={props.slope}/><feFuncG type="linear" slope={props.slope}/><feFuncB type="linear" slope={props.slope}/></feComponentTransfer></filter>;
export default function Hardware(){
 createEffect(screen,state=>{root.dataset.screen=state});
 // Without a frame there is no power key to come back with.
 createEffect(framed,model=>{if(!model){cancelAnimationFrame(raf);setScreen('on')}});
 addEventListener('pointermove',follow,{capture:true,passive:true});
 for(const type of ['pointerdown','pointermove','pointerup','pointercancel','click','contextmenu','wheel'])addEventListener(type,guard,{capture:true,passive:type==='wheel'});
 return <><svg width="0" height="0" aria-hidden="true" style="position:fixed;pointer-events:none"><defs><Shade id="hw-bright" slope="1.8"/><Shade id="hw-dim" slope=".68"/></defs></svg><Keys/>
  <Portal mount={display()}><div class="hw" style={{'--accent':accent()}}>
   <Show when={screen()==='lock'}><Lock/></Show><Show when={screen()==='off'}><div class="hw-off"/></Show><Show when={volume()}><Volume/></Show>
  </div></Portal>
 </>;
}
