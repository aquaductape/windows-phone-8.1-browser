// Start's live tiles stop moving once the phone has had no touch, key or button
// input for 30 s. Native recording 2d5b9dd6 ("people tiles", raw relativeMs):
// the tile was already still, one touch at 16.94-17.46 s restarted it with the
// first cell flip at 18.3 s (1.35 s after the finger came down), and the last
// flip ran 46.5-47.1 s to completion before the tile stayed still, while the
// host mouse hovered until 49.8 s. A flip never stops half turned and hover
// without a pressed button is not input.
//
// An animated element opts in with `--live-busy` in start.css: from/to progress
// offsets (0..1 of one iteration) of each of its flips or transitions. A pair
// with from>to wraps the iteration boundary. The picture is constant between
// pairs, so that is where it may stop. Stopped elements carry [data-tile-rest],
// which start.css pairs with animation-play-state:paused, so the task-switcher
// pause rule and this one compose in CSS.
export const idleTimeout=30000,resumeLead=1350;
const rested='data-tile-rest',wrap=x=>(x%1+1)%1;

// Input is any press, release, key or wheel, and movement with a button or
// finger down. A bare pointermove is a hover.
export const isInput=event=>event.type!=='pointermove'||event.buttons>0;
export function watchInput(target,touch){
 const handle=event=>{if(isInput(event))touch()},types=['pointerdown','pointermove','pointerup','pointercancel','keydown','wheel'];
 for(const type of types)target.addEventListener(type,handle,{capture:true,passive:true});
 return()=>{for(const type of types)target.removeEventListener(type,handle,{capture:true})};
}

// The clock is injected. `onIdle` fires once `timeout` has passed since the last
// touch(); the next touch() fires `onActive`.
export function createIdleTracker({timeout=idleTimeout,now=()=>performance.now(),setTimer=(run,ms)=>setTimeout(run,ms),clearTimer=id=>clearTimeout(id),onIdle,onActive}={}){
 let last=now(),timer,idle=false;
 const arm=ms=>{timer=setTimer(check,ms)};
 function check(){
  timer=undefined;const left=timeout-(now()-last);
  if(left>0)arm(left);else{idle=true;onIdle?.()}
 }
 arm(timeout);
 return{
  // Later input re-arms lazily: check() sleeps again for whatever remains.
  touch(){last=now();if(idle){idle=false;onActive?.()}if(timer===undefined)arm(timeout)},
  isIdle:()=>idle,
  dispose(){clearTimer(timer);timer=undefined}
 };
}

export function parseBusy(text){
 const list=String(text).trim().split(/\s+/).map(Number);
 return list.length%2||list.some(Number.isNaN)?[]:list;
}
// `time` is ms into the active phase (negative while the delay runs). `end` is
// how long the current flip still has to run (0 at rest); `wait` is how long,
// from where it comes to rest, until the next flip begins.
export function restPlan(time,duration,busy){
 if(!busy.length||!(duration>0))return{end:0,wait:Infinity};
 if(time<0)return{end:0,wait:-time};
 const progress=time/duration;let end=0;
 for(let i=0;i<busy.length;i+=2){const span=wrap(busy[i+1]-busy[i]),at=wrap(progress-busy[i]);if(at<span)end=Math.max(end,(span-at)*duration)}
 const rest=progress+end/duration;let wait=Infinity;
 for(let i=0;i<busy.length;i+=2)wait=Math.min(wait,wrap(busy[i]-rest)*duration);
 return{end,wait};
}

// Watches input on `target`. Going idle stops each live-tile animation under
// `grid` at the end of its current flip (immediately if it is between flips).
// The next input resumes them. Each tile is moved along its own timeline, or
// held still a little longer, so its first flip begins exactly `lead` ms after
// the input; nothing is ever rewound into a flip. Assumes playbackRate 1.
export function watchLiveTiles(grid,{lead=resumeLead,target=window,...options}={}){
 const markers=new Set();
 // The document timeline also times the waits, so they stay in step with the animations.
 const later=(ms,run)=>{
  const marker=new Animation(new KeyframeEffect(null,[],ms));
  markers.add(marker);marker.onfinish=()=>{markers.delete(marker);run()};marker.play();
 };
 const live=animation=>{
  const element=animation.effect?.target,busy=element&&'animationName' in animation&&animation.currentTime!==null?parseBusy(getComputedStyle(element).getPropertyValue('--live-busy')):[];
  return busy.length?{animation,element,busy}:null;
 };
 const plan=({animation,busy})=>{const {delay,duration}=animation.effect.getComputedTiming();return restPlan(animation.currentTime-delay,duration,busy)};
 function settle(item){
  const {end}=plan(item);
  if(end>0)later(end,()=>{const again=live(item.animation);if(again)settle(again)});
  else item.element.setAttribute(rested,'');
 }
 function stop(){
  grid.dataset.liveIdle='true';
  for(const animation of grid.getAnimations({subtree:true})){const item=live(animation);if(item&&!item.element.hasAttribute(rested))settle(item)}
 }
 function resume(){
  delete grid.dataset.liveIdle;
  markers.forEach(marker=>marker.cancel());markers.clear();
  const tiles=new Map();
  for(const element of grid.querySelectorAll(`[${rested}]`)){
   const item=element.getAnimations().map(live).find(Boolean);
   if(!item){element.removeAttribute(rested);continue}
   const tile=element.closest('[data-tile-id]');tiles.set(tile,[...tiles.get(tile)||[],item]);
  }
  for(const items of tiles.values()){
   const gap=Math.min(...items.map(item=>plan(item).wait))-lead;
   if(gap>0&&gap<Infinity)for(const {animation} of items)animation.currentTime+=gap;
   const release=()=>items.forEach(({element})=>element.removeAttribute(rested));
   if(gap<0&&gap>-Infinity)later(-gap,release);else release();
  }
 }
 const tracker=createIdleTracker({...options,onIdle:stop,onActive:resume}),unwatch=watchInput(target,tracker.touch);
 return()=>{
  unwatch();tracker.dispose();markers.forEach(marker=>marker.cancel());markers.clear();
  delete grid.dataset.liveIdle;grid.querySelectorAll(`[${rested}]`).forEach(element=>element.removeAttribute(rested));
 };
}
