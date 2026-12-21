import {trackMovement,releaseVelocity} from './release-velocity.js';

const stamp=event=>Number.isFinite(event.timeStamp)&&event.timeStamp>=0?event.timeStamp:performance.now();

export function wheelPixels(event,axis,pageSize=480){
 const raw=axis==='x'&&event.shiftKey&&!event.deltaX?event.deltaY:axis==='x'?event.deltaX:event.deltaY;
 return raw*([1,16,pageSize][event.deltaMode]||1);
}

// Shared stream-level axis lock. Decides on the very first non-zero wheel event
// so horizontal trackpad swipes call preventDefault() before Chrome/Safari
// latches a vertical compositor scroll or browser Back/Forward navigation.
// While an active drag owns an axis, keep a firm lock; once decelerating/idle,
// allow an immediate cross-axis handoff without waiting for deceleration to stop.
let lastEvent,lastAxis=null,axisTime=-Infinity,lockedDrag=null;
export function wheelAxis(event){
 if(event===lastEvent)return lastAxis;
 const now=stamp(event),dt=now-axisTime;
 if(dt>140||dt<0)lastAxis=null;
 const shiftX=event.shiftKey&&!event.deltaX&&!!event.deltaY;
 const dx=Math.abs(shiftX?event.deltaY:event.deltaX),dy=shiftX?0:Math.abs(event.deltaY);
 if(dx||dy){
  if(!lastAxis)lastAxis=dx>dy?'x':'y';
  else if(lastAxis==='y'&&dx>dy*(lockedDrag==='y'?2.5:1.3)+(lockedDrag==='y'?6:2))lastAxis='x';
  else if(lastAxis==='x'&&dy>dx*(lockedDrag==='x'?2.5:1.3)+(lockedDrag==='x'?6:2))lastAxis='y';
 }
 axisTime=now;lastEvent=event;
 return lastAxis;
}

// Windowed-velocity momentum detector immune to macOS ±2ms frame jitter,
// 120Hz ProMotion frame coalescing, and ±1px integer rounding ripples.
export function createMomentum(){
 let lastTime=-Infinity,lastSign=0,peakRate=0,emaRate=0,decayMs=0,decayN=0,startedAt=0,inertia=false,absorbed=0;
 const win=[];
 return{
  get absorbed(){return absorbed},
  absorb(sign){absorbed=sign},
  reset(){lastTime=-Infinity;lastSign=0;peakRate=emaRate=decayMs=decayN=startedAt=absorbed=0;inertia=false;win.length=0},
  feed(delta,now,isPixel){
   const sign=Math.sign(delta),abs=Math.abs(delta);
   if(!sign)return{sign:0,inertia,absorbed,fresh:false,rate:0,peakRate,elapsed:0};
   const dt=now-lastTime,gap=dt>150||dt<0,reversed=sign!==lastSign;
   const stepDt=Math.max(8,Math.min(64,gap?16:dt));
   const instRate=abs/stepDt;
   const surged=(inertia||absorbed===sign)&&(!isPixel||(abs>=8&&(dt>70||emaRate<peakRate*.65)&&instRate>Math.max(emaRate*1.65+.35,.55)));
   const fresh=gap||reversed||surged;
   if(fresh){
    inertia=false;absorbed=0;peakRate=emaRate=instRate;decayMs=decayN=0;startedAt=now;win.length=0;
    win.push([now,abs]);
   }else{
    win.push([now,abs]);
    while(win.length>1&&now-win[0][0]>36)win.shift();
    let sum=0;for(const [,a] of win)sum+=a;
    const rate=sum/Math.max(stepDt,now-win[0][0]+stepDt);
    const prev=emaRate;
    emaRate=emaRate*.35+rate*.65;
    if(emaRate>peakRate){peakRate=emaRate;decayMs=decayN=0}
    else if(isPixel){
     if(emaRate<=peakRate*.88&&(emaRate<prev+.02||abs<=2)){
      decayMs+=stepDt;decayN++;
      if(decayMs>=42&&decayN>=2)inertia=true;
     }else if(emaRate>prev+.12){
      decayMs=decayN=0;
     }
    }
   }
   lastTime=now;lastSign=sign;
   return{sign,inertia,absorbed,fresh,rate:emaRate,peakRate,elapsed:now-startedAt};
  }
 };
}

/**
 * Classifies vertical wheel events at scroll edges for overscroll bounce:
 * - 'ignore': not at edge (and not overscrolled), let native scrolling run
 * - 'absorb': post-bounce OS inertia tail, preventDefault and ignore
 * - 'release': active edge fling entered OS inertia, start spring return now
 * - 'impulse': already-coasting fling just reached the edge, give one brief bounce
 * - 'unwind': user reversed direction while overscrolled, pull back toward 0
 * - 'pull': active edge pull or discrete mouse wheel notch
 */
export function createEdgeWheel(){
 const tracker=createMomentum();
 let edgeAt=0;
 return{
  reset(){tracker.reset();edgeAt=0},
  step(event,pageSize,{atEdge,offset}){
   const dy=wheelPixels(event,'y',pageSize),isPixel=event.deltaMode===0,now=stamp(event);
   const state=tracker.feed(dy,now,isPixel);
   if(!state.sign)return{kind:'ignore',pixels:0};
   if(state.fresh)edgeAt=0;
   const pixels=-dy;
   if(offset&&Math.sign(pixels)!==Math.sign(offset)){edgeAt=0;return{kind:'unwind',pixels}}
   if(!atEdge){edgeAt=0;return{kind:'ignore',pixels:0}}
   if(state.absorbed===state.sign)return{kind:'absorb',pixels:0};
   if(!edgeAt)edgeAt=now;
   // Release promptly on inertia onset, or after a fast fling has bounced at the edge for >=140ms.
   const flingDone=state.inertia||(isPixel&&offset&&state.peakRate>=.6&&now-edgeAt>=140);
   if(flingDone){
    tracker.absorb(state.sign);
    return offset?{kind:'release',pixels:0}:{kind:'impulse',pixels:pixels*1.5};
   }
   return{kind:'pull',pixels};
  }
 };
}

/**
 * Adapts trackpad two-finger horizontal swipes (and Shift+wheel) to native
 * Windows Phone horizontal pagers, panoramas, pivots and carousels.
 */
export function attachWheelSwipe(target,options={}){
 const tracker=createMomentum();
 const axis=options.axis||'x';
 // Match pointer-drag semantics: slow trackpad drags can peek and pull back
 // until crossing near halfway; brisk flicks commit on inertia release.
 const threshold=options.threshold??(options.onMove?216:90);
 const flickDist=options.flickDist??(options.onMove?72:60);
 const flickVel=options.flickVel??.7;
 let active=false,total=0,peakVel=0,lastDelta=0,lastTime=0,lastSign=0,lastIsPixel=true,timer,samples=[];
 function clearTimer(){clearTimeout(timer);timer=undefined}
 function scale(){return(options.width?.()||target.clientWidth||480)/480}
 function commit(absorbSign=0){
  clearTimer();
  if(!active)return;
  active=false;
  if(lockedDrag===axis)lockedDrag=null;
  const s=scale(),dist=total/s,vel=releaseVelocity(samples,lastTime)/s,peak=peakVel/s;
  const sameDir=Math.sign(lastDelta)===Math.sign(total);
  const flick=Math.abs(dist)>=flickDist&&sameDir&&(Math.abs(vel)>=.55||(absorbSign&&peak>=flickVel));
  const dir=!lastIsPixel&&Math.abs(total)>=16?-Math.sign(total)
   :Math.abs(dist)>=threshold||flick?-Math.sign(total):0;
  if(absorbSign||(dir&&lastIsPixel))tracker.absorb(absorbSign||lastSign);
  const finalTotal=total;total=0;peakVel=0;lastDelta=0;samples=[];
  options.onEnd?.(finalTotal,vel,dir);
 }
 function cancel(){
  clearTimer();
  if(active){active=false;if(lockedDrag===axis)lockedDrag=null;total=0;peakVel=0;lastDelta=0;samples=[];options.onCancel?.()}
  tracker.reset();
 }
 function wheel(event){
  if(event.defaultPrevented||event.ctrlKey||event.metaKey)return;
  if(axis==='y'&&event.shiftKey)return;
  if(options.disabled?.(event))return;
  if(!options.allowNested&&typeof Element!=='undefined'&&event.target instanceof Element&&event.target.closest('input,textarea,select,[data-native-scroll]'))return;
  const locked=wheelAxis(event);
  if(locked&&locked!==axis){
   if(active)commit(0);
   tracker.reset();
   options.onCrossAxis?.(event);
   return;
  }
  if(!active&&!locked)return;
  const pageSize=axis==='x'?(options.width?.()||target.clientWidth||480):(target.clientHeight||800);
  const delta=wheelPixels(event,axis,pageSize);
  const now=stamp(event),isPixel=event.deltaMode===0;
  if(!delta){if(active&&event.cancelable)event.preventDefault();return}
  const state=tracker.feed(delta,now,isPixel);
  if(state.absorbed===state.sign){
   if(event.cancelable)event.preventDefault();
   event.stopPropagation();
   return;
  }
  if(!active){
   if(options.onStart?.(event)===false)return;
   active=true;lockedDrag=axis;total=0;peakVel=0;lastDelta=0;samples=[{x:0,time:now}];
  }
  if(event.cancelable)event.preventDefault();
  event.stopPropagation();
  const contentDelta=-delta;
  total+=contentDelta;lastDelta=contentDelta;lastTime=now;lastSign=state.sign;lastIsPixel=isPixel;
  if(state.rate>peakVel)peakVel=state.rate;
  trackMovement(samples,total,now);
  options.onMove?.(total,contentDelta,event);
  const s=scale();
  if(isPixel&&!options.onMove&&!options.continuous&&Math.abs(total/s)>=(options.snapAt??220)){commit(state.sign);return}
  if(isPixel&&state.inertia){
   const brisk=state.peakRate>=flickVel*s&&state.rate>=.35*s&&Math.abs(total/s)>=flickDist&&Math.sign(lastDelta)===Math.sign(total);
   if(options.continuous?state.rate<.35:options.onMove?brisk:Math.abs(total/s)>=flickDist){commit(state.sign);return}
  }
  clearTimer();
  timer=setTimeout(()=>commit(0),isPixel?120:80);
 }
 function down(){if(active)cancel()}
 target.addEventListener('wheel',wheel,{passive:false,capture:!!options.capture});
 target.addEventListener('pointerdown',down,true);
 window.addEventListener('blur',cancel);
 return Object.assign(()=>{
  clearTimer();if(active&&lockedDrag===axis)lockedDrag=null;active=false;total=0;peakVel=0;lastDelta=0;samples=[];tracker.reset();
  target.removeEventListener('wheel',wheel,{capture:!!options.capture});
  target.removeEventListener('pointerdown',down,true);
  window.removeEventListener('blur',cancel);
 },{cancel,isActive:()=>active});
}
