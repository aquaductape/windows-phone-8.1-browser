import test from 'node:test';
import assert from 'node:assert/strict';
import {holdPointer} from '../../src/hold-pointer.js';

function fixture(){
 const scope=new EventTarget(),jobs=new Map(),fired=[],canceled=[];let serial=0,now=0;
 const clock={setTimeout(fn,delay){fn.due=now+delay;jobs.set(++serial,fn);return serial},clearTimeout(id){jobs.delete(id)}};
 const hold=holdPointer({scope,clock,onHold:value=>fired.push(value),onCancel:value=>canceled.push(value)});
 const event=(type,x=10,y=10,id=1,timeStamp)=>{const event=Object.assign(new Event(type),{clientX:x,clientY:y,pointerId:id,button:0});if(timeStamp!==undefined)Object.defineProperty(event,'timeStamp',{value:timeStamp});return event};
 const run=()=>{const pending=[...jobs.values()];jobs.clear();pending.forEach(fn=>fn())};
 const advance=ms=>{now+=ms;for(const[id,fn]of jobs)if(fn.due<=now){jobs.delete(id);fn()}};
 return{scope,hold,event,run,jobs,fired,canceled,advance,elapsed:()=>now};
}
test('a stationary press recognizes once; releasing early never becomes a hold',()=>{
 const f=fixture();f.hold.begin(f.event('pointerdown'),'Phone');f.run();f.run();assert.deepEqual(f.fired,['Phone']);
 f.hold.begin(f.event('pointerdown'),'Calculator');f.scope.dispatchEvent(f.event('pointerup'));f.run();assert.deepEqual(f.fired,['Phone']);assert.deepEqual(f.canceled,['Calculator']);f.hold.dispose();
});
test('scroll movement cancels even when its event target is a captured parent',()=>{
 const f=fixture();f.hold.begin(f.event('pointerdown'),'Phone');f.scope.dispatchEvent(f.event('pointermove',10,70));f.run();assert.deepEqual(f.fired,[]);assert.deepEqual(f.canceled,['Phone']);f.hold.dispose();
});
test('another pointer does not cancel the press and disposal releases all pending work',()=>{
 const f=fixture();f.hold.begin(f.event('pointerdown'),0);f.scope.dispatchEvent(f.event('pointermove',80,10,2));f.run();assert.deepEqual(f.fired,[0]);f.hold.begin(f.event('pointerdown'),'Phone');f.hold.dispose();assert.equal(f.jobs.size,0);f.scope.dispatchEvent(f.event('pointermove',100,100));f.run();assert.deepEqual(f.fired,[0]);
});
test('touch scrolling stays native until a recognized edit/context owns the gesture',()=>{
 const scope=new EventTarget();let active=false;
 const hold=holdPointer({scope,blockMove:()=>active,onHold(){}});
 const native=new Event('touchmove',{cancelable:true});scope.dispatchEvent(native);assert.equal(native.defaultPrevented,false);
 active=true;const editing=new Event('touchmove',{cancelable:true});scope.dispatchEvent(editing);assert.equal(editing.defaultPrevented,true);
 const uncancelable=new Event('touchmove');scope.dispatchEvent(uncancelable);assert.equal(uncancelable.defaultPrevented,false);
 hold.dispose();const disposed=new Event('touchmove',{cancelable:true});scope.dispatchEvent(disposed);assert.equal(disposed.defaultPrevented,false);
});
test('losing window focus cancels a pending hold before its deadline',()=>{
 const f=fixture();f.hold.begin(f.event('pointerdown'),'Phone');f.scope.dispatchEvent(new Event('blur'));f.run();assert.deepEqual(f.fired,[]);assert.deepEqual(f.canceled,['Phone']);f.hold.dispose();
});
test('a delayed timer cannot discard an eligible source-duration hold on release',()=>{
 const f=fixture();f.hold.begin(f.event('pointerdown',10,10,1,0),'Phone');
 //995ms of handler time have elapsed, while the queued input spans1003ms.
 // The fake timer remains pending; the event-duration fallback owns recognition.
 f.advance(995);assert.equal(f.elapsed(),995);assert.equal(f.jobs.size,1);const stale=[...f.jobs.values()][0];
 f.scope.dispatchEvent(f.event('pointerup',10,10,1,1003));
 stale();f.run();assert.deepEqual(f.fired,['Phone']);assert.deepEqual(f.canceled,[]);assert.equal(f.jobs.size,0);
 f.hold.begin(f.event('pointerdown',10,10,1,2000),'Calculator');
 f.scope.dispatchEvent(f.event('pointerup',10,10,1,2999));f.run();assert.deepEqual(f.fired,['Phone']);assert.deepEqual(f.canceled,['Calculator']);f.hold.dispose();
});
test('release fallback retains movement cancellation, pointer identity and stale-press isolation',()=>{
 const f=fixture();f.hold.begin(f.event('pointerdown',10,10,1,0),'Phone');const stale=[...f.jobs.values()][0];
 f.scope.dispatchEvent(f.event('pointerup',10,10,2,1003));assert.equal(f.jobs.size,1);
 f.scope.dispatchEvent(f.event('pointerup',19,10,1,1003));assert.deepEqual(f.fired,[]);assert.deepEqual(f.canceled,['Phone']);
 f.hold.begin(f.event('pointerdown',10,10,1,2000),'Calendar');stale();assert.equal(f.jobs.size,1);assert.deepEqual(f.fired,[]);
 f.scope.dispatchEvent(f.event('pointercancel',10,10,1,3003));f.run();assert.deepEqual(f.fired,[]);assert.deepEqual(f.canceled,['Phone','Calendar']);f.hold.dispose();
});
test('queued pointerdown schedules its original deadline only on the injected performance axis',()=>{
 const scope=new EventTarget(),jobs=new Map(),fired=[];let now=1025,serial=0;
 const clock={performance:{now:()=>now},setTimeout(fn,delay){jobs.set(++serial,{fn,delay});return serial},clearTimeout(id){jobs.delete(id)}};
 const hold=holdPointer({scope,clock,onHold:value=>fired.push(value)}),event=timeStamp=>({button:0,pointerId:1,clientX:0,clientY:0,timeStamp});
 hold.begin(event(1000),'Phone');assert.equal([...jobs.values()][0].delay,975);
 now=2000;hold.begin(event(1000),'Phone');assert.equal([...jobs.values()][0].delay,0);
 hold.begin(event(2100),'Phone');assert.equal([...jobs.values()][0].delay,1000);
 hold.begin(event(NaN),'Phone');assert.equal([...jobs.values()][0].delay,1000);
 hold.begin(event(-100),'Phone');assert.equal([...jobs.values()][0].delay,1000);
 hold.clear();assert.deepEqual(fired,[]);assert.equal(jobs.size,0);hold.dispose();
});
