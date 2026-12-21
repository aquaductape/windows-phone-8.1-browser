import test from 'node:test';
import assert from 'node:assert/strict';

class TrackedTarget extends EventTarget {
  listeners=new Map();
  addEventListener(type,cb,opts){
    super.addEventListener(type,cb,opts);
    const key=`${type}:${!!(typeof opts==='boolean'?opts:opts?.capture)}`;
    if(!this.listeners.has(key))this.listeners.set(key,new Set());
    this.listeners.get(key).add(cb);
  }
  removeEventListener(type,cb,opts){
    super.removeEventListener(type,cb,opts);
    const key=`${type}:${!!(typeof opts==='boolean'?opts:opts?.capture)}`;
    this.listeners.get(key)?.delete(cb);
  }
  count(){return [...this.listeners.values()].reduce((n,s)=>n+s.size,0)}
}
class Scroller extends TrackedTarget {
  style={translate:'',transform:'',transformOrigin:''};
  clientWidth=480;clientHeight=800;scrollHeight=1400;parentElement=null;
  firstElementChild={style:{translate:'',scale:'',transform:'',transformOrigin:''}};
  captured=new Set();position=0;
  get scrollTop(){return this.position}
  set scrollTop(v){this.position=Math.max(0,Math.min(this.scrollHeight-this.clientHeight,v))}
  closest(selector){return selector==='.phone'?this:null}
  setPointerCapture(id){this.captured.add(id)}
  hasPointerCapture(id){return this.captured.has(id)}
  releasePointerCapture(id){this.captured.delete(id)}
}

const windowTarget=new TrackedTarget(),frames=new Map();let nextFrame=0;
const replacements={
  window:windowTarget,Element:Scroller,HTMLElement:Object,
  navigator:{userAgentData:{mobile:false},userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:0},
  matchMedia:query=>Object.assign(new TrackedTarget(),{matches:query.includes('no-preference')}),
  MutationObserver:class{observe(){}disconnect(){}},
  requestAnimationFrame:fn=>{const id=++nextFrame;frames.set(id,fn);return id},
  cancelAnimationFrame:id=>frames.delete(id),
  getComputedStyle:node=>({overflowY:node?.overflowY||'auto',overscrollBehaviorY:'auto'})
};
const original=new Map(Object.keys(replacements).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
for(const [k,v] of Object.entries(replacements))Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});
test.after(()=>{for(const [k,d] of original){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}});

const {wheelAxis,createEdgeWheel,attachWheelSwipe}=await import('../../src/trackpad.js');
const {attachSpring}=await import('../../src/spring.js');
const {attachNativeScroll}=await import('../../src/native-scroll.js');

function wheelEvent(deltaX,deltaY,timeStamp,extra={}){
  const e=new Event('wheel',{cancelable:true});
  Object.assign(e,{deltaX,deltaY,deltaMode:0,ctrlKey:false,metaKey:false,shiftKey:false,...extra});
  Object.defineProperty(e,'timeStamp',{value:timeStamp});
  return e;
}
function pointer(target,type,x,y,buttons=1,stamp=0){
  const e=new Event(type,{cancelable:true});
  Object.assign(e,{pointerId:1,pointerType:'mouse',button:0,buttons,clientX:x,clientY:y});
  Object.defineProperty(e,'timeStamp',{value:stamp});
  target.dispatchEvent(e);return e;
}
function flush(now){
  const pending=[...frames.values()];frames.clear();
  for(const fn of pending)fn(now);
}

test('wheelAxis commits on Event #1 micro-deltas, handles diagonal transitions and Shift+wheel',()=>{
  // First 1-2px horizontal micro-event locks immediately so preventDefault() runs before browser latch.
  assert.equal(wheelAxis(wheelEvent(2,0,1000)),'x');
  // Slight diagonal wobble stays locked to x within the gesture.
  assert.equal(wheelAxis(wheelEvent(3,4,1016)),'x');
  // Same event cached for bubbling parent/child.
  const shared=wheelEvent(3,4,1032);
  assert.equal(wheelAxis(shared),'x');
  assert.equal(wheelAxis(shared),'x');
  // After pause >140ms, vertical scroll locks cleanly to y.
  assert.equal(wheelAxis(wheelEvent(1,14,1220)),'y');
  assert.equal(wheelAxis(wheelEvent(2,10,1236)),'y');
  // A deliberate horizontal swipe breaks out of a tiny vertical touch-down dip or vertical inertia tail.
  assert.equal(wheelAxis(wheelEvent(1,3,1500)),'y');
  assert.equal(wheelAxis(wheelEvent(8,2,1516)),'x');
  // Shift + vertical wheel maps to horizontal after pause.
  assert.equal(wheelAxis(wheelEvent(0,100,1800,{shiftKey:true})),'x');
});

test('createEdgeWheel releases on 60Hz and 120Hz macOS trackpad inertia and absorbs the tail',()=>{
  for(const dt of [16,8.33]){
    const edge=createEdgeWheel();
    // Realistic macOS fling: ramp up -> peak -> long smooth exponential decay.
    const deltas=[];
    let mag=18;
    for(let i=0;i<3;i++){deltas.push(-mag);mag*=1.7}
    for(let i=0;i<60;i++){mag*=dt>10?.89:.94;deltas.push(-Math.max(1,Math.round(mag)))}
    let t=2000,releasedAt=-1,absorbed=0,pulls=0,offset=0;
    for(let i=0;i<deltas.length;i++){
      const res=edge.step(wheelEvent(0,deltas[i],t),800,{atEdge:true,offset});
      if(res.kind==='pull'){pulls++;offset=Math.min(126,offset+res.pixels*.38)}
      else if(res.kind==='release'){releasedAt=i;offset=0}
      else if(res.kind==='absorb')absorbed++;
      t+=dt;
    }
    assert.ok(pulls>=3,'active start of fling pulls into edge');
    assert.ok(releasedAt>0&&releasedAt<18,`inertia releases early (dt=${dt}, frame=${releasedAt})`);
    assert.ok(absorbed>40,`remaining inertia tail is absorbed (dt=${dt}, absorbed=${absorbed})`);
  }
});

test('createEdgeWheel gives one brief impulse when a mid-scroll fling hits the edge, then absorbs',()=>{
  const edge=createEdgeWheel();
  let t=5000,mag=70;
  // First 12 frames scroll mid-page (not at edge yet).
  for(let i=0;i<12;i++){
    const res=edge.step(wheelEvent(0,-Math.round(mag),t),800,{atEdge:false,offset:0});
    assert.equal(res.kind,'ignore');
    mag*=.9;t+=16;
  }
  // Frame 13 reaches top edge while still coasting.
  const hit=edge.step(wheelEvent(0,-Math.round(mag),t),800,{atEdge:true,offset:0});
  assert.equal(hit.kind,'impulse');
  assert.ok(hit.pixels>0);
  // Subsequent tail frames are absorbed.
  for(let i=0;i<25;i++){
    mag*=.9;t+=16;
    const res=edge.step(wheelEvent(0,-Math.max(1,Math.round(mag)),t),800,{atEdge:true,offset:0});
    assert.equal(res.kind,'absorb');
  }
  // A fresh flick in the same direction immediately unlocks.
  const fresh=edge.step(wheelEvent(0,-55,t+16),800,{atEdge:true,offset:0});
  assert.equal(fresh.kind,'pull');
});

test('nativeStart spring bounces back during a trackpad fling instead of sticking down',()=>{
  const scroller=new Scroller(),detach=attachSpring(scroller,{nativeStart:true});
  const base=performance.now();
  // Active fling into top edge followed by 40 decaying inertia events.
  const deltas=[-20,-45,-75,-68,-60,-52,-44,-37,-31,-26,-21,-17,-14,-11,-9,-7,-5,-4,-3,-2,-2,-1,-1,-1,-1];
  let t=base;
  for(const dy of deltas){
    const e=wheelEvent(0,dy,t);
    scroller.dispatchEvent(e);
    assert.equal(e.defaultPrevented,true);
    t+=16;
  }
  // Advance animation frames past the 195ms Start return tail while inertia events keep firing!
  const end=performance.now()+260;
  for(let now=performance.now()+16;now<=end;now+=16){
    scroller.dispatchEvent(wheelEvent(0,-1,t));t+=16;
    flush(now);
  }
  assert.equal(scroller.firstElementChild.style.translate,'','Start must return to rest instead of staying stuck down');
  assert.equal(scroller.firstElementChild.style.scale,'');
  detach();
  assert.equal(scroller.count(),0);assert.equal(windowTarget.count(),0);
});

test('nativeStart spring does not leak releaseAt=Infinity when pointer yields to horizontal swipe',()=>{
  const scroller=new Scroller(),detach=attachSpring(scroller,{nativeStart:true});
  // Pull Start down via wheel, then begin a horizontal pointer swipe before it returns.
  scroller.dispatchEvent(wheelEvent(0,-300,9000));
  assert.notEqual(scroller.firstElementChild.style.translate,'');
  pointer(scroller,'pointerdown',200,300,1,9010);
  pointer(scroller,'pointermove',120,302,1,9020); // horizontal yield!
  pointer(windowTarget,'pointerup',120,302,0,9030);
  // Must still bounce cleanly back to rest.
  const start=performance.now();
  for(let dt=0;dt<=350;dt+=20)flush(start+dt);
  assert.equal(scroller.firstElementChild.style.translate,'');
  detach();
  assert.equal(windowTarget.count(),0);
});

test('native-scroll reverses smoothly out of wheel overscroll without flipping negative at top',()=>{
  const scroller=new Scroller(),detach=attachNativeScroll(scroller,{appList:true});
  scroller.dispatchEvent(wheelEvent(0,-100,11000));
  assert.ok(scroller.firstElementChild.style.transform.includes('translateY('));
  // Scroll down past the overscroll offset: unwinds cleanly into scrollTop without negative translateY.
  scroller.dispatchEvent(wheelEvent(0,200,11016));
  assert.equal(scroller.firstElementChild.style.transform,'');
  assert.ok(scroller.scrollTop>0);
  detach();
  assert.equal(scroller.count(),0);assert.equal(windowTarget.count(),0);
});

test('attachWheelSwipe allows slow peek-and-return, commits past halfway or brisk flick, and resets on cross-axis scroll',async()=>{
  const target=new Scroller();
  const commits=[];let moved=0,cross=0;
  const detach=attachWheelSwipe(target,{
    onMove(total){moved=total},
    onEnd(total,vel,dir){commits.push(dir)},
    onCrossAxis(){cross++}
  });
  // 1. Slow 120px peek (under halfway, non-flick speed) snaps back (dir = 0).
  let t=15000;
  for(const dx of [6,8,10,10,10,10,10,10,10,10,10,8,8]){
    const e=wheelEvent(dx,0,t);
    target.dispatchEvent(e);
    assert.equal(e.defaultPrevented,true);
    t+=24;
  }
  assert.equal(moved,-120,'live peek tracks 1:1 while fingers move');
  assert.equal(commits.length,0,'slow peek must not commit while fingers are still moving');
  await new Promise(r=>setTimeout(r,150));
  assert.deepEqual(commits,[0],'releasing a slow peek below halfway snaps back');

  // 2. Brisk trackpad fling left with 35 trailing inertia frames commits exactly once.
  let mag=18;t=16000;
  const deltas=[];
  for(let i=0;i<3;i++){deltas.push(mag);mag*=1.7}
  for(let i=0;i<35;i++){mag*=.88;deltas.push(Math.max(1,Math.round(mag)))}
  for(const dx of deltas){
    const e=wheelEvent(dx,0,t);
    target.dispatchEvent(e);
    assert.equal(e.defaultPrevented,true);
    t+=16;
  }
  assert.deepEqual(commits,[0,1],'single brisk trackpad fling commits exactly one forward page turn');

  // 3. Immediate vertical scroll during horizontal inertia clears absorption and fires onCrossAxis.
  target.dispatchEvent(wheelEvent(0,18,t));
  assert.equal(cross,1,'vertical scroll interrupts horizontal inertia immediately');
  // A fresh horizontal fling in the SAME direction right after vertical scroll works immediately.
  t+=32;mag=18;
  for(const dx of [18,30,45,38,30,22,16,11,7,4,2,1]){
    target.dispatchEvent(wheelEvent(dx,0,t));t+=16;
  }
  assert.deepEqual(commits,[0,1,1],'horizontal swipe works immediately after cross-axis vertical scroll');

  // 4. Pinch-to-zoom (ctrlKey) is never intercepted.
  const pinch=wheelEvent(50,0,t+300,{ctrlKey:true});
  target.dispatchEvent(pinch);
  assert.equal(pinch.defaultPrevented,false);

  // 5. Non-cancelable follow-up wheel events (Chromium compositor handoff) still commit.
  const prevCount=commits.length;
  let t2=t+600;
  for(const dx of [14,24,36,30,22,16,10,6,3,1]){
    const e=new Event('wheel',{cancelable:false});
    Object.assign(e,{deltaX:dx,deltaY:0,deltaMode:0,ctrlKey:false,metaKey:false,shiftKey:false});
    Object.defineProperty(e,'timeStamp',{value:t2});
    target.dispatchEvent(e);t2+=16;
  }
  assert.equal(commits.length,prevCount+1,'non-cancelable brisk horizontal stream still commits');
  detach();
  assert.equal(target.count(),0);assert.equal(windowTarget.count(),0);
});
