import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {topDelay,startTopTail,playStartTop} from '../../src/start-top-motion.js';

const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/start-top-measurements.json',import.meta.url)));
test('physical Start top return follows independent native Calendar positions and original PTS',()=>{
 const first=source.samples[0].ptsMs;
 assert.ok(Math.abs(topDelay-(first-source.releaseMs))<.0001);
 for(const sample of source.samples){
  const actual=source.initialScroll*startTopTail(sample.ptsMs-first),expected=source.calendarRestY-sample.calendarY;
  assert.ok(Math.abs(actual-expected)<.01,`native frame${sample.frame}: ${actual}/${expected}`);
 }
});
test('top return has one owner, cancels stale frames and completes reduced motion immediately',()=>{
 const frames=new Map();let serial=0;
 const reduced={matches:false},clock={performance:{now:()=>0},matchMedia:()=>reduced,requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial},cancelAnimationFrame:id=>frames.delete(id)};
 const scroller=Object.assign(new EventTarget(),{scrollTop:226,isConnected:true}),motion=playStartTop(scroller,clock),stale=[...frames.values()][0];
 motion.cancel();stale(240);assert.equal(scroller.scrollTop,226);assert.equal(frames.size,0);
 const next=playStartTop(scroller,clock),tick=[...frames.values()][0];frames.clear();tick(topDelay+138.9076);assert.ok(Math.abs(scroller.scrollTop-71)<.001);
 reduced.matches=true;const finish=[...frames.values()][0];frames.clear();finish(300);assert.equal(scroller.scrollTop,0);assert.equal(frames.size,0);next.cancel();
});
test('a new native surface contact interrupts top return before its ancestor begins scrolling',()=>{
 const frames=new Map(),clock={performance:{now:()=>0},matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>{frames.set(1,fn);return 1},cancelAnimationFrame:id=>frames.delete(id)};
 const scroller=Object.assign(new EventTarget(),{scrollTop:226,isConnected:true});playStartTop(scroller,clock);
 const stale=frames.get(1);scroller.dispatchEvent(new Event('pointerdown'));assert.equal(frames.size,0);stale(300);assert.equal(scroller.scrollTop,226);
});
