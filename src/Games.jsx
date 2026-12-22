import './games.css';
import {usePhoneTime} from './demo-date.js';
import {createSignal,onSettled} from 'solid-js';
import {attachControlContact} from './control-contact.js';
import {attachWheelSwipe} from './trackpad.js';
import {flicked,releaseVelocity,trackMovement} from './release-velocity.js';
import {blocked} from './data.js';
import {microsoftAccountPrompt} from './account-prompt.js';
import Icon from './Icon.jsx';

const stride=432;
// Host-input to native presentation includes a frame of composition; the
// browser also presents on its next frame. f46b7fb8 uses the same ½-speed title.
const panThreshold=32,contactLag=13,releaseLag=24,decayMs=100;
// The neighbor's first 48 pixels are visible beside the centered 432-pixel page.
const wrap=x=>((x+384)%(stride*2)+stride*2)%(stride*2)-384;
export default function Games(props){
 const time=usePhoneTime('4:04');
 const [social,setSocial]=createSignal(false),[updating,setUpdating]=createSignal(true);
 let root,drag,raf,position=0,block=false;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const paint=x=>{
  position=x;
  root.style.setProperty('--social',wrap(stride-x)/4.8+'cqw');
  root.style.setProperty('--collection',wrap(-x)/4.8+'cqw');
 };
 function settle(target,begin=performance.now()){
  cancelAnimationFrame(raf);const from=position;
  const frame=now=>{
   const remaining=(from-target)*Math.exp(-Math.max(0,now-begin)/decayMs);
   if(reduced.matches||Math.abs(remaining)<.25){paint(target);return}
   paint(target+remaining);raf=requestAnimationFrame(frame);
  };frame(performance.now());
 }
 onSettled(()=>{
  const contact=attachControlContact(root,'.games-join,.games-profile,.games-store',1.55);
  let wStart=0;
  const wheelSwipe=attachWheelSwipe(root,{
   disabled:e=>!!e.target.closest('footer'),
   onStart(){cancelAnimationFrame(raf);wStart=position},
   onMove(total){paint(wStart-Math.max(-stride,Math.min(stride,total*480/root.clientWidth)))},
   onEnd(total,velocity,direction){const from=Math.round(wStart/stride);setSocial(Math.abs(from+direction)%2===1);settle((from+direction)*stride)},
   onCancel(){settle(Math.round(wStart/stride)*stride)}
  });
  const timer=setTimeout(()=>setUpdating(false),1600);
  return ()=>{contact();wheelSwipe();clearTimeout(timer);cancelAnimationFrame(raf)};
 });
 function down(e){
  if(!e.isPrimary||e.button||e.target.closest('footer'))return;
  block=false;drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:position,dx:0,samples:[],moves:[{x:e.clientX,time:e.timeStamp}]};
 }
 function follow(now){
  if(!drag)return;
  const handoff=drag.released??Infinity,cutoff=Math.min(now,handoff);
  if(now<Math.min(drag.firstFrame??0,handoff)){raf=requestAnimationFrame(follow);return}
  while(drag.samples.length&&drag.samples[0][0]<=cutoff)paint(drag.samples.shift()[1]);
  if(now>=handoff){const {target}=drag;drag=null;settle(target,handoff)}
  else if(drag.samples.length||drag.released)raf=requestAnimationFrame(follow);
 }
 function move(e){
  if(drag?.id!==e.pointerId||drag.released)return;
  trackMovement(drag.moves,e.clientX,e.timeStamp);
  const scale=480/root.clientWidth,points=e.getCoalescedEvents?.()??[];
  for(const p of points.length?points:[e]){
   const dx=(p.clientX-drag.x)*scale;
   if(!block){
    if(Math.abs(dx)<panThreshold||Math.abs(p.clientY-drag.y)>Math.abs(p.clientX-drag.x))continue;
    // The drag that recognized the pan is its neutral position. In c475661e
    // reversing past that point moves Social left, even to the right of down.
    block=true;drag.origin=p.clientX;drag.start=position;root.setPointerCapture(e.pointerId);
   }
   drag.dx=dx;
   const pan=(p.clientX-drag.origin)*scale;
   if(pan&&!drag.firstFrame)drag.firstFrame=p.timeStamp+32;
   // A widely spaced move has no stream of older positions waiting to paint.
   const lag=p.timeStamp-drag.lastMove>60?0:contactLag;
   drag.lastMove=p.timeStamp;
   drag.samples.push([p.timeStamp+lag,drag.start-Math.max(-stride,Math.min(stride,pan))]);
  }
  if(!block)return;
  cancelAnimationFrame(raf);follow(performance.now());
 }
 function end(e){
  if(drag?.id!==e.pointerId||drag.released)return;
  if(!block){drag=null;return}
  const from=Math.round(drag.start/stride), advance=e.type==='pointerup'&&(Math.abs(drag.dx)>65||flicked(e,drag.dx,releaseVelocity(drag.moves,e.timeStamp)*480/root.clientWidth))?-Math.sign(drag.dx):0;
  drag.released=e.timeStamp+releaseLag;drag.target=(from+advance)*stride;
  setSocial(Math.abs(from+advance)%2===1);
  cancelAnimationFrame(raf);follow(performance.now());
 }
 function choose(next){
  const target=Math.round(position/stride);
  if(Boolean(Math.abs(target)%2)!==next){setSocial(next);settle((target+1)*stride)}
 }
 function showStore(){root.dataset.prompt='store';props.onNotice(blocked.store)}
 function signIn(){
  root.dataset.prompt='account';
  props.onNotice(microsoftAccountPrompt(props.onOpen,null));
 }
 return <div class="native-games" data-social={String(social())} ref={el=>{root=el}} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onClickCapture={e=>{if(block&&e.detail){e.preventDefault();e.stopPropagation();block=false}}}>
  <div class="games-tray">{updating()?'Updating ...':<><Icon name="signal"/><Icon name="battery"/></>}<time>{time()}</time></div><div class="progress-dots" hidden={!updating()}><i/><i/><i/><i/><i/></div>
  <h1><span>Xbox</span>Games</h1><h2><button onClick={()=>choose(true)}>SOCIAL</button></h2>
  <button class="games-join" onClick={signIn}>Join Xbox or<br/>sign in</button>
  <button class="games-profile" onClick={signIn}>Already have<br/>an Xbox<br/>profile?</button>
  <img class="games-avatars" src="/native/games-account-avatars.webp" alt=""/>
  <aside><h2><button onClick={()=>choose(false)}>COLLECTION</button></h2><p>xbox</p><strong>No games were found</strong><p>more</p><button class="games-store" onClick={showStore}><i><Icon name="store"/></i><span>Games store</span></button></aside>
  <footer><button aria-label="More options" onClick={signIn}>•••</button></footer>
 </div>;
}
