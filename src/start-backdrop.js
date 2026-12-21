import {playNativeSequence} from './motion-player.js';
import {prefersReducedMotion} from './motion-math.js';
import rows,{gamesBack} from './start-backdrop-data.js';

const active=new WeakMap();
const empty=()=>Object.assign(()=>{},{duration:0,finished:Promise.resolve()});

/** The existing Apps page behind a measured Start return; it never owns input. */
export function playStartBackdrop(root=document,options={}){
 const apps=root.querySelector('.home-pane-apps'),start=root.querySelector('.home-pane-start');
 if(!apps||!start)return empty();
 active.get(apps)?.();
 if(prefersReducedMotion())return empty();
 const restore=[],savedScroll=apps.scrollTop;
 function style(element,changes){
  if(!element)return;
  for(const [name,value]of Object.entries(changes)){
   const before=element.style[name];restore.push(()=>{element.style[name]=before});element.style[name]=value;
  }
 }
 const hidden=apps.getAttribute('aria-hidden'),inert=apps.inert;
 apps.inert=true;apps.setAttribute('aria-hidden','true');apps.scrollTop=0;
 restore.push(()=>{apps.inert=inert;if(hidden===null)apps.removeAttribute('aria-hidden');else apps.setAttribute('aria-hidden',hidden);apps.scrollTop=savedScroll});
 style(apps,{left:'0px',zIndex:'0',pointerEvents:'none'});
 style(start,{background:'transparent',zIndex:'1'});
 style(start.querySelector('.native-start'),{background:'transparent'});
 style(apps.querySelector('.native-app-scroll-indicator'),{opacity:'0'});
 const track=options.mode==='games-back'?gamesBack:rows;
 const playback=playNativeSequence([0,track.at(-1)[0],{apps:track},1000],()=>'.home-pane-apps',{root,...options});
 let done=false;
 const cancel=()=>{
  if(done)return;done=true;playback();restore.reverse().forEach(fn=>fn());
  if(active.get(apps)===cancel)active.delete(apps);
 };
 Object.assign(cancel,{duration:playback.duration,finished:playback.finished,animations:playback.animations});
 active.set(apps,cancel);
 playback.finished.then(cancel);
 return cancel;
}
