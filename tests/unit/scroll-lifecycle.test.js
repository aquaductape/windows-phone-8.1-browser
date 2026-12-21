import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// These helpers do not need a layout engine to verify ownership of pending
// input. The browser suite separately exercises real capture/Portal retargeting.
class TrackedTarget extends EventTarget {
  listeners=new Map();
  addEventListener(type,callback,options){
    super.addEventListener(type,callback,options);
    const key=`${type}:${!!(typeof options==='boolean'?options:options?.capture)}`;
    if(!this.listeners.has(key))this.listeners.set(key,new Set());
    this.listeners.get(key).add(callback);
  }
  removeEventListener(type,callback,options){
    super.removeEventListener(type,callback,options);
    const key=`${type}:${!!(typeof options==='boolean'?options:options?.capture)}`;
    this.listeners.get(key)?.delete(callback);
  }
  count(){return [...this.listeners.values()].reduce((n,set)=>n+set.size,0)}
}
class Scroller extends TrackedTarget {
  style={translate:'',transform:'',transformOrigin:''};
  clientWidth=480;clientHeight=800;scrollHeight=1200;parentElement=null;
  firstElementChild={style:{translate:'',transform:'',transformOrigin:''}};
  captured=new Set();position=0;
  get scrollTop(){return this.position}
  set scrollTop(value){this.position=Math.max(0,Math.min(this.scrollHeight-this.clientHeight,value))}
  closest(selector){return selector==='.phone'?this:null}
  setPointerCapture(id){this.captured.add(id)}
  hasPointerCapture(id){return this.captured.has(id)}
  releasePointerCapture(id){this.captured.delete(id)}
}
const windowTarget=new TrackedTarget(),frames=new Map(),media=[];let nextFrame=0;
const replacements={
  window:windowTarget,Element:Scroller,HTMLElement:Object,
  navigator:{userAgentData:{mobile:false},userAgent:'Windows',platform:'Win32',maxTouchPoints:0},
  matchMedia:query=>{const value=Object.assign(new TrackedTarget(),{matches:query.includes('no-preference')});media.push(value);return value},
  MutationObserver:class{observe(){}disconnect(){}},
  requestAnimationFrame:fn=>{const id=++nextFrame;frames.set(id,fn);return id},
  cancelAnimationFrame:id=>frames.delete(id),
  getComputedStyle:node=>({overflowY:node?.overflowY||'auto',overscrollBehaviorY:'auto'})
};
const original=new Map(Object.keys(replacements).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
for(const [key,value]of Object.entries(replacements))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
test.after(()=>{
 for(const [key,descriptor]of original){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}
});
const {attachSpring}=await import('../../src/spring.js');
const {attachNativeScroll}=await import('../../src/native-scroll.js');
function pointer(target,type,y,buttons=1,stamp,x=200){
 const event=new Event(type,{cancelable:true});
 Object.assign(event,{pointerId:1,pointerType:'mouse',button:0,buttons,clientX:x,clientY:y});
 if(stamp!==undefined)Object.defineProperty(event,'timeStamp',{value:stamp});
 target.dispatchEvent(event);return event;
}

for(const [name,attach]of [['generic spring',attachSpring],['native list',attachNativeScroll]]){
 test(`${name}: a release through a Portal clears a pending press before the next hover`,()=>{
  const scroller=new Scroller(),detach=attach(scroller);
  pointer(scroller,'pointerdown',300);
  pointer(windowTarget,'pointerup',300,0);
  pointer(scroller,'pointermove',390,0);
  assert.equal(scroller.firstElementChild.style.translate,'');
  assert.equal(scroller.firstElementChild.style.transform,'');
  assert.equal(scroller.captured.size,0);
  detach();assert.equal(windowTarget.count(),0);
 });
 test(`${name}: lost capture releases a live drag and disposal restores all style/listener state`,()=>{
  const scroller=new Scroller(),detach=attach(scroller);
  pointer(scroller,'pointerdown',300);pointer(scroller,'pointermove',360);
  assert.ok(scroller.captured.has(1));
  pointer(scroller,'lostpointercapture',360,0);
  assert.equal(scroller.captured.size,0);
  detach();
  assert.equal(scroller.firstElementChild.style.translate,'');
  assert.equal(scroller.firstElementChild.style.transform,'');
  assert.equal(scroller.count(),0);assert.equal(windowTarget.count(),0);assert.equal(frames.size,0);
 });
 test(`${name}: cached sessions have independent handlers and every eviction removes its own handlers`,()=>{
  const first=new Scroller(),second=new Scroller(),a=attach(first),b=attach(second);
  const both=windowTarget.count();assert.ok(both>0);
  a();assert.equal(windowTarget.count(),both/2);
  pointer(second,'pointerdown',300);pointer(windowTarget,'pointerup',300,0);
  pointer(second,'pointermove',400,0);
  assert.equal(second.firstElementChild.style.transform,'');
  b();assert.equal(windowTarget.count(),0);
 });
}

test('native Start: a deep bottom pull retains raw displacement beyond the visual cap while reversing',()=>{
 // Independent trajectory from54e4 step3: down565, excursion88, release298;
 // source initial scroll95, native content1026/display800. A126px rendering
 // cap must not replace the326px raw excess and scroll backward on reversal.
 const scroller=new Scroller();scroller.scrollHeight=1026;scroller.scrollTop=95;
 const detach=attachSpring(scroller,{nativeStart:true});
 pointer(scroller,'pointerdown',565);pointer(scroller,'pointermove',88);
 assert.equal(scroller.scrollTop,226);
 assert.equal(scroller.firstElementChild.style.translate,'0 -126px');
 pointer(scroller,'pointermove',298);
 assert.equal(scroller.scrollTop,226,'partial reversal remains beyond the bottom edge');
 assert.equal(scroller.firstElementChild.style.translate,'0 -116px');
 pointer(windowTarget,'pointerup',298,0);detach();
 assert.equal(scroller.count(),0);assert.equal(windowTarget.count(),0);assert.equal(frames.size,0);
});

test('native Start: disposal restores the original translate, scale and transform origin and removes pending work',()=>{
 const scroller=new Scroller(),surface=scroller.firstElementChild;
 Object.assign(surface.style,{translate:'3px 4px',scale:'0.8 0.9',transformOrigin:'11px 12px',transform:'rotate(2deg)'});
 const detach=attachSpring(scroller,{nativeStart:true});
 pointer(scroller,'pointerdown',300);pointer(scroller,'pointermove',420);
 assert.notEqual(surface.style.scale,'0.8 0.9');
 assert.notEqual(surface.style.transformOrigin,'11px 12px');
 assert.ok(frames.size>0);
 pointer(windowTarget,'pointerup',420,0);detach();
 assert.deepEqual(surface.style,{translate:'3px 4px',scale:'0.8 0.9',transformOrigin:'11px 12px',transform:'rotate(2deg)'});
 assert.equal(scroller.captured.size,0);assert.equal(scroller.count(),0);
 assert.equal(windowTarget.count(),0);assert.equal(frames.size,0);
});

test('native Start: pointerup consumes its final inside coordinate after coalesced movement, but outside packets do not advance the guest',()=>{
 const scroller=new Scroller();scroller.scrollHeight=1248;
 const detach=attachSpring(scroller,{nativeStart:true});
 pointer(scroller,'pointerdown',585);pointer(scroller,'pointermove',390);
 assert.equal(scroller.scrollTop,175);
 pointer(windowTarget,'pointerup',181,0);
 assert.equal(scroller.scrollTop,384,'release contributes the remaining209px before any coast');
 detach();
 const fenced=new Scroller();fenced.scrollHeight=1248;fenced.scrollTop=448;
 const stop=attachSpring(fenced,{nativeStart:true});
 pointer(fenced,'pointerdown',424);pointer(fenced,'pointermove',798);pointer(fenced,'pointermove',933);
 assert.equal(fenced.scrollTop,94);
 pointer(windowTarget,'pointerup',933,0);assert.equal(fenced.scrollTop,94);
 stop();assert.equal(frames.size,0);assert.equal(windowTarget.count(),0);
});

test('native Start: exact-slop acquisition cannot leave a zero-pull frame that cancels the release coast',()=>{
 const scroller=new Scroller();scroller.scrollHeight=1248;const detach=attachSpring(scroller,{nativeStart:true});
 pointer(scroller,'pointerdown',585,1,0);pointer(scroller,'pointermove',565,1,20);
 assert.equal(frames.size,0,'a zero-pixel edge pull owns no animation');
 pointer(scroller,'pointermove',181,1,442);pointer(windowTarget,'pointerup',181,0,467);
 assert.equal(scroller.scrollTop,384);assert.equal(frames.size,1);
 const pending=[...frames.values()];frames.clear();for(const fn of pending)fn(performance.now()+100);
 assert.equal(scroller.scrollTop,448);detach();assert.equal(frames.size,0);assert.equal(windowTarget.count(),0);
});

const themeSource=JSON.parse(readFileSync(new URL('../replay/fixtures/ba3f24e38cee4f8ea1fbb983f4a9a233.json',import.meta.url)));
function themeContact(scroller,index){
 const points=themeSource.steps[index].points;
 for(const [i,[x,y,stamp]]of points.entries())pointer(i===points.length-1?windowTarget:scroller,i===0?'pointerdown':i===points.length-1?'pointerup':'pointermove',y,i===points.length-1?0:1,stamp,x);
}
function flush(time){const pending=[...frames.values()];frames.clear();for(const fn of pending)fn(time)}
const themeUp=index=>themeSource.steps[index].endMs-themeSource.steps[index].startMs;
test('native Start does not vertically manipulate content that already fits the viewport',()=>{
 const scroller=new Scroller();scroller.scrollHeight=scroller.clientHeight;
 const detach=attachSpring(scroller,{nativeStart:true});
 for(const y of [685,422]){
  pointer(scroller,'pointerdown',417,1,0);pointer(scroller,'pointermove',y,1,100);pointer(windowTarget,'pointerup',y,0,200);
  assert.equal(scroller.scrollTop,0);assert.equal(scroller.captured.size,0);assert.equal(scroller.firstElementChild.style.translate,'');assert.equal(frames.size,0);
 }
 const wheel=new Event('wheel',{cancelable:true});Object.assign(wheel,{deltaX:0,deltaY:-100,deltaMode:0});scroller.dispatchEvent(wheel);assert.equal(wheel.defaultPrevented,false);
 detach();assert.equal(windowTarget.count(),0);
});

test('a generic wrapper with visible overflow never manipulates and retires an existing scroll gesture when its mode changes',()=>{
 const scroller=new Scroller();scroller.overflowY='visible';const detach=attachSpring(scroller);
 pointer(scroller,'pointerdown',732);pointer(scroller,'pointermove',422);pointer(windowTarget,'pointerup',422,0);
 assert.equal(scroller.firstElementChild.style.translate,'');assert.equal(scroller.captured.size,0);assert.equal(frames.size,0);
 const wheel=new Event('wheel',{cancelable:true});Object.assign(wheel,{deltaX:0,deltaY:-100,deltaMode:0});scroller.dispatchEvent(wheel);assert.equal(wheel.defaultPrevented,false);
 scroller.overflowY='auto';pointer(scroller,'pointerdown',300);pointer(scroller,'pointermove',360);assert.equal(scroller.captured.size,1);assert.equal(frames.size,1);
 scroller.overflowY='visible';const pending=[...frames.values()];frames.clear();for(const fn of pending)fn(performance.now()+100);
 assert.equal(scroller.captured.size,0);assert.equal(frames.size,0);assert.equal(scroller.firstElementChild.style.translate,'');detach();assert.equal(windowTarget.count(),0);
});

test('a short native Start owns its scroll surface so an ancestor spring cannot manipulate it',()=>{
 const outer=new Scroller(),inner=new Scroller();inner.parentElement=outer;inner.scrollHeight=inner.clientHeight;
 const stopOuter=attachSpring(outer),stopInner=attachSpring(inner,{nativeStart:true});
 const down=new Event('pointerdown');Object.assign(down,{pointerId:1,pointerType:'mouse',button:0,clientX:200,clientY:732});Object.defineProperty(down,'target',{value:inner});outer.dispatchEvent(down);
 pointer(outer,'pointermove',422);pointer(windowTarget,'pointerup',422,0);
 assert.equal(outer.firstElementChild.style.translate,'');assert.equal(outer.captured.size,0);assert.equal(frames.size,0);
 const wheel=new Event('wheel',{cancelable:true});Object.assign(wheel,{deltaX:0,deltaY:150,deltaMode:0});Object.defineProperty(wheel,'target',{value:inner});outer.dispatchEvent(wheel);assert.equal(wheel.defaultPrevented,false);
 stopInner();stopOuter();assert.equal(windowTarget.count(),0);
});

test('native Start: an outside parent retains its coalesced inside samples without advancing outside the glass',()=>{
 const scroller=new Scroller();scroller.scrollHeight=1248;scroller.scrollTop=448;
 const detach=attachSpring(scroller,{nativeStart:true});
 pointer(scroller,'pointerdown',424,1,0);pointer(scroller,'pointermove',793,1,1209.9791);
 assert.equal(scroller.scrollTop,99);
 const event=new Event('pointermove',{cancelable:true});
 const point=(clientY,timeStamp)=>({pointerId:1,pointerType:'mouse',buttons:1,clientX:200,clientY,timeStamp,preventDefault(){},stopPropagation(){}});
 Object.assign(event,{pointerId:1,pointerType:'mouse',buttons:1,clientX:200,clientY:800,getCoalescedEvents:()=>[
  point(795,1210.9754),point(796,1211.9956),point(798,1212.9825),point(799,1213.9820),point(800,1214.9825)
 ]});
 // Event.timeStamp is readonly; retain the native parent stamp explicitly.
 Object.defineProperty(event,'timeStamp',{value:1214.9825});
 scroller.dispatchEvent(event);assert.equal(scroller.scrollTop,93);assert.equal(event.defaultPrevented,true);
 pointer(windowTarget,'pointerup',933,0,1773.2277);assert.equal(scroller.scrollTop,93);
 detach();assert.equal(frames.size,0);assert.equal(windowTarget.count(),0);
});

test('Theme consumes the native20px claim, preserves slow drags and coasts the literal fast BA26 contact to bottom',()=>{
 const slow=new Scroller();slow.scrollHeight=1334;const stopSlow=attachSpring(slow,{momentum:true});
 themeContact(slow,15);assert.equal(slow.scrollTop,0,'recognition must not paint the future end of the real path');flush(themeUp(15)+64);assert.equal(slow.scrollTop,287);assert.equal(frames.size,0,'BA16 is a drag, not a flick');
 themeContact(slow,16);flush(themeUp(16)+64);assert.equal(slow.scrollTop,533);stopSlow();assert.equal(frames.size,0);
 const fast=new Scroller();fast.scrollHeight=1334;const stopFast=attachSpring(fast,{momentum:true});
 themeContact(fast,25);assert.equal(fast.scrollTop,0);flush(themeUp(25)+64);assert.equal(fast.scrollTop,438);assert.equal(frames.size,1);
 flush(themeUp(25)+200);
 assert.equal(fast.scrollTop,534);assert.equal(frames.size,1,'the measured affine return still owns its frame');
 flush(themeUp(25)+600);
 assert.equal(frames.size,0);stopFast();assert.equal(windowTarget.count(),0);
});

test('Theme recognizes immediately but presents real movement only after the shared source delay',()=>{
 const scroller=new Scroller();scroller.scrollHeight=1334;const detach=attachSpring(scroller,{momentum:true});
 pointer(scroller,'pointerdown',700,1,0);pointer(scroller,'pointermove',640,1,100);
 assert.equal(scroller.captured.has(1),true);flush(163.999);assert.equal(scroller.scrollTop,0);
 flush(164);assert.equal(scroller.scrollTop,40,'the20px claim is consumed once when the real sample is presented');
 pointer(windowTarget,'pointerup',640,0,200);flush(264);assert.equal(scroller.scrollTop,40);assert.equal(frames.size,0);
 detach();assert.equal(windowTarget.count(),0);
});
test('Theme flick has one cancelable owner and stale coast callbacks cannot scroll after a new press',()=>{
 const scroller=new Scroller();scroller.scrollHeight=1334;const detach=attachSpring(scroller,{momentum:true});
 themeContact(scroller,25);const queued=[...frames.values()][0];assert.equal(scroller.scrollTop,0);flush(themeUp(25)+64);const stale=[...frames.values()][0];assert.equal(scroller.scrollTop,438);
 pointer(scroller,'pointerdown',500,1,1000);assert.equal(frames.size,0);
 queued(1000);stale(1000);assert.equal(scroller.scrollTop,438);assert.equal(frames.size,0);
 pointer(windowTarget,'pointercancel',500,0,1001);assert.equal(scroller.captured.size,0);
 detach();assert.equal(frames.size,0);assert.equal(windowTarget.count(),0);assert.equal(scroller.count(),0);
});
test('Theme momentum stays optional; canceled or paused fast drags do not start a coast',()=>{
 const generic=new Scroller();generic.scrollHeight=1334;const stop=attachSpring(generic);
 themeContact(generic,25);assert.equal(generic.scrollTop,458);assert.equal(frames.size,0);stop();
 for(const type of ['pointercancel','pointerup']){
  const scroller=new Scroller();scroller.scrollHeight=1334;const detach=attachSpring(scroller,{momentum:true});
  pointer(scroller,'pointerdown',733,1,0);pointer(scroller,'pointermove',275,1,237);
  pointer(windowTarget,type,275,0,type==='pointerup'?400:238);
  if(type==='pointerup')flush(464);
  assert.equal(scroller.scrollTop,type==='pointerup'?438:0);assert.equal(frames.size,0);detach();
 }
 assert.equal(windowTarget.count(),0);
});
test('Theme reduced motion and blur cancel a running coast and nested scroll ownership stays native',()=>{
 for(const cancel of [()=>{const value=media.at(-1);value.matches=false;value.dispatchEvent(new Event('change'))},()=>windowTarget.dispatchEvent(new Event('blur'))]){
  const scroller=new Scroller();scroller.scrollHeight=1334;const detach=attachSpring(scroller,{momentum:true});
  themeContact(scroller,25);const stale=[...frames.values()][0];cancel();assert.equal(frames.size,0);
  stale(1000);assert.equal(scroller.scrollTop,0);detach();
 }
 const outer=new Scroller(),inner=new Scroller();inner.parentElement=outer;
 const detach=attachSpring(outer,{momentum:true}),down=new Event('pointerdown');
 Object.assign(down,{pointerId:1,pointerType:'mouse',button:0,clientX:200,clientY:700});Object.defineProperty(down,'target',{value:inner});outer.dispatchEvent(down);
 pointer(outer,'pointermove',300,1,200);pointer(windowTarget,'pointerup',300,0,201);
 assert.equal(outer.scrollTop,0);assert.equal(frames.size,0);detach();assert.equal(windowTarget.count(),0);
});
test('Theme affine overshoot restores all original style state when canceled at its measured peak',()=>{
 const scroller=new Scroller();scroller.scrollHeight=1334;const surface=scroller.firstElementChild;
 Object.assign(surface.style,{translate:'3px 4px',scale:'0.8 0.9',transformOrigin:'11px 12px'});
 const detach=attachSpring(scroller,{momentum:true});themeContact(scroller,25);
 flush(themeUp(25)+64);flush(themeUp(25)+274);
 assert.ok(Number(surface.style.scale.split(' ')[1])<.99);assert.ok(parseFloat(surface.style.translate.split(' ')[1])<-20);
 assert.equal(surface.style.transformOrigin,'0 534px');const stale=[...frames.values()][0];
 detach();assert.equal(frames.size,0);stale(performance.now()+600);
 assert.equal(surface.style.translate,'3px 4px');assert.equal(surface.style.scale,'0.8 0.9');assert.equal(surface.style.transformOrigin,'11px 12px');
 assert.equal(windowTarget.count(),0);assert.equal(scroller.count(),0);
});
test('a Theme body removed at release cannot be dereferenced by the optional affine coast',()=>{
 const scroller=new Scroller();scroller.scrollHeight=1334;const detach=attachSpring(scroller,{momentum:true});
 pointer(scroller,'pointerdown',733,1,0);pointer(scroller,'pointermove',275,1,237);scroller.firstElementChild=null;
 assert.doesNotThrow(()=>pointer(windowTarget,'pointerup',275,0,238));detach();assert.equal(frames.size,0);assert.equal(windowTarget.count(),0);
});
