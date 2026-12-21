import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createIdleTracker,idleTimeout,isInput,parseBusy,restPlan,resumeLead,watchInput} from '../../src/live-tile-idle.js';

// Native recording 2d5b9dd6ada24820b7f114d8be8b7c71 ("people tiles"): the last flip began
// ~29.6 s after the one touch (released 17.46 s) and finished normally; the first flip after
// the touch began 1.35 s after the finger came down.
function fakeClock(){
 let time=0,next=1;const timers=new Map();
 return{
  now:()=>time,setTimer:(run,ms)=>{const id=next++;timers.set(id,{run,at:time+ms});return id},clearTimer:id=>timers.delete(id),
  pending:()=>timers.size,
  advance(ms){
   const end=time+ms;
   for(;;){
    const due=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];
    if(!due)break;timers.delete(due[0]);time=Math.max(time,due[1].at);due[1].run();
   }
   time=end;
  }
 };
}
function tracker(clock=fakeClock(),events=[]){
 return{clock,events,tracker:createIdleTracker({now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,onIdle:()=>events.push(['idle',clock.now()]),onActive:()=>events.push(['active',clock.now()])})};
}

test('the measured timeout and first-flip lead are the defaults',()=>{
 assert.equal(idleTimeout,30000);assert.equal(resumeLead,1350);
});

test('input-free time becomes idle at exactly 30 s, not at 29.9 s',()=>{
 const {clock,events,tracker:idle}=tracker();
 clock.advance(29900);assert.equal(idle.isIdle(),false);assert.deepEqual(events,[]);
 clock.advance(99);assert.equal(idle.isIdle(),false);
 clock.advance(1);assert.equal(idle.isIdle(),true);assert.deepEqual(events,[['idle',30000]]);
 clock.advance(60000);assert.deepEqual(events,[['idle',30000]],'idle is reported once');
});

test('each input restarts the 30 s wait without piling up timers',()=>{
 const {clock,events,tracker:idle}=tracker();
 clock.advance(20000);idle.touch();assert.equal(clock.pending(),1);
 clock.advance(29900);assert.equal(idle.isIdle(),false);assert.equal(clock.pending(),1);
 clock.advance(100);assert.equal(idle.isIdle(),true);assert.deepEqual(events,[['idle',50000]]);
 for(let i=0;i<50;i++){clock.advance(1000);idle.touch()}
 assert.equal(clock.pending(),1);
});

test('input while idle resumes once and starts a fresh 30 s',()=>{
 const {clock,events,tracker:idle}=tracker();
 clock.advance(31000);assert.equal(idle.isIdle(),true);
 idle.touch();idle.touch();assert.equal(idle.isIdle(),false);assert.deepEqual(events,[['idle',30000],['active',31000]]);
 clock.advance(29999);assert.equal(idle.isIdle(),false);
 clock.advance(1);assert.equal(idle.isIdle(),true);assert.deepEqual(events.at(-1),['idle',61000]);
});

test('dispose cancels the pending wait',()=>{
 const {clock,events,tracker:idle}=tracker();
 idle.dispose();assert.equal(clock.pending(),0);clock.advance(90000);assert.deepEqual(events,[]);
});

class Pointer extends Event{constructor(type,buttons=0){super(type);this.buttons=buttons}}
test('hover without a pressed button is not input; presses, drags, keys and wheel are',()=>{
 assert.equal(isInput(new Pointer('pointermove',0)),false);
 for(const [type,buttons] of [['pointermove',1],['pointerdown',1],['pointerup',0],['pointercancel',0],['keydown',0],['wheel',0]])assert.equal(isInput(new Pointer(type,buttons)),true,type);
 const clock=fakeClock(),events=[],target=new EventTarget();
 const idle=createIdleTracker({now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,onIdle:()=>events.push(['idle',clock.now()]),onActive:()=>events.push(['active',clock.now()])});
 const unwatch=watchInput(target,idle.touch);
 target.dispatchEvent(new Pointer('pointerdown',1));clock.advance(520);target.dispatchEvent(new Pointer('pointerup'));
 // The host mouse keeps hovering for another 25 s. That is not touch input.
 for(let t=0;t<25000;t+=250){clock.advance(250);target.dispatchEvent(new Pointer('pointermove',0));target.dispatchEvent(new Pointer('pointerover'))}
 assert.equal(idle.isIdle(),false);
 clock.advance(4999);assert.equal(idle.isIdle(),false);
 clock.advance(1);assert.equal(idle.isIdle(),true);assert.deepEqual(events,[['idle',30520]]);
 // A button-down move wakes it and restarts the wait.
 target.dispatchEvent(new Pointer('pointermove',0));assert.equal(idle.isIdle(),true);
 target.dispatchEvent(new Pointer('pointermove',1));assert.equal(idle.isIdle(),false);
 unwatch();clock.advance(1);target.dispatchEvent(new Pointer('pointerdown',1));
 assert.equal(events.filter(([type])=>type==='active').length,1,'removed listeners no longer count input');
});

test('busy lists parse as from/to pairs',()=>{
 assert.deepEqual(parseBusy(' .0001 .03 .3299 .36 '),[.0001,.03,.3299,.36]);
 for(const bad of ['','.5','.1 .2 .3','a b'])assert.deepEqual(parseBusy(bad),[],bad);
});

const close=(actual,expected,message)=>assert.ok(Math.abs(actual-expected)<1e-6,`${message}: ${actual} vs ${expected}`);
const stylesheet=readFileSync(new URL('../../src/start.css',import.meta.url),'utf8');
// A People cell's three flips, from the real stylesheet (cell 1 flips at 17%, 56% and 75% of its loop).
const loopSeconds=Number(/animation:p0 ([\d.]+)s/.exec(stylesheet)[1]);
const cellBusy=n=>parseBusy(new RegExp('nth-child\\(9n\\+'+n+'\\)\\{animation-name:p'+(n-1)+';--live-busy:([^;}]+)\\}').exec(stylesheet)[1]);
test('a flip in progress runs to its end and the wait is measured from there',()=>{
 const people=cellBusy(1),[from1,to1,from2,to2,from3,to3]=people,D=loopSeconds*1000;
 assert.equal(people.length,6);
 let plan=restPlan((from1+(to1-from1)/4)*D,D,people);close(plan.end,(to1-from1)*3/4*D,'a quarter into the first flip');close(plan.wait,(from2-to1)*D,'next flip after the first');
 plan=restPlan((from2+to2)/2*D,D,people);close(plan.end,(to2-from2)/2*D,'mid second flip');close(plan.wait,(from3-to2)*D,'third flip');
 plan=restPlan((to1+from2)/2*D,D,people);assert.equal(plan.end,0);close(plan.wait,(from2-to1)/2*D,'between flips');
 plan=restPlan((to3+1)/2*D,D,people);assert.equal(plan.end,0);close(plan.wait,((1-to3)/2+from1)*D,'after the last flip the next iteration starts at the first flip');
 plan=restPlan(to1*D,D,people);assert.equal(plan.end,0,'the instant a flip ends it is at rest');
 plan=restPlan((3+from1+(to1-from1)/4)*D,D,people);close(plan.end,(to1-from1)*3/4*D,'later iterations');
 plan=restPlan(0,D,people);assert.equal(plan.end,0);close(plan.wait,from1*D,'the first flip comes after the opening hold');
});
test('delay time, wrapped pairs and missing lists',()=>{
 const people=parseBusy('.0001 .03'),D=19500;
 assert.deepEqual(restPlan(-4200,D,people),{end:0,wait:4200});
 // The slide-in pair straddles the iteration boundary: 99.99% .. 100% .. 0.28%.
 const slide=parseBusy('.9999 .0028 .1111 .114'),L=109800;
 let plan=restPlan(.99995*L,L,slide);close(plan.end,(.0029-.00005)*L,'before the boundary');close(plan.wait,(.1111-.0028)*L,'visible hold');
 plan=restPlan(.001*L,L,slide);close(plan.end,.0018*L,'after the boundary');
 plan=restPlan(.05*L,L,slide);assert.equal(plan.end,0);close(plan.wait,.0611*L,'slide-out');
 plan=restPlan(.5*L,L,slide);assert.equal(plan.end,0);close(plan.wait,.4999*L,'hidden until the next slide-in');
 assert.deepEqual(restPlan(5,D,[]),{end:0,wait:Infinity});
 assert.deepEqual(restPlan(5,0,people),{end:0,wait:Infinity});
});

// The busy lists are copied from start.css keyframe offsets by hand, so keep them honest.
test('every --live-busy offset is a keyframe offset of the animation it sits on',()=>{
 const css=stylesheet;
 // Each People cell lists its own flips on its :nth-child rule; the photo tiles list theirs beside `animation`.
 const rules=[...css.matchAll(/\{([^{}]*--live-busy:[^;}]+[^{}]*)\}/g)].map(([,body])=>[/animation(?:-name)?:([\w-]+)/.exec(body)[1],/--live-busy:([^;}]+)/.exec(body)[1]]);
 assert.deepEqual(rules.map(rule=>rule[0]),[...Array(9).keys()].map(n=>`p${n}`).concat(['start-photo-slide','start-photo-pan']));
 for(const [name,list] of rules){
  const start=css.indexOf(`@keyframes ${name}{`)+`@keyframes ${name}{`.length;
  let depth=1,end=start;for(;depth;end++)depth+=css[end]==='{'?1:css[end]==='}'?-1:0;
  const body=css.slice(start,end);
  const offsets=[...body.matchAll(/(\d*\.?\d+)%/g)].map(match=>Number(match[1])/100);
  const busy=parseBusy(list);assert.ok(busy.length>=2,name);
  for(const offset of busy)assert.ok(offsets.some(known=>Math.abs(known-offset)<1e-9),`${name} offset ${offset}`);
 }
});
