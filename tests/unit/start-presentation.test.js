import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createStartPresentation,startHoldDelay,startPresentationLead,startResizeLead} from '../../src/start-presentation.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-presentation.json',import.meta.url)));
function fakeClock(initial=1000){
 let now=initial,next=0;const jobs=new Map();
 const clock={performance:{now:()=>now},setTimeout(fn,wait){jobs.set(++next,{fn,due:now+wait});return next},clearTimeout:id=>jobs.delete(id),cancelAnimationFrame(){}};
 return{jobs,controller:createStartPresentation(clock),advance(to){while([...jobs.values()].some(x=>x.due<=to)){const[id,job]=[...jobs].sort((a,b)=>a[1].due-b[1].due)[0];jobs.delete(id);now=job.due;job.fn()}now=to},time:()=>now};
}
test('Start control presentation retains the measured onset lead while logical hold stays1000ms',()=>{
 assert.equal(startHoldDelay,source.logicalHoldMs);assert.equal(startPresentationLead,source.presentationLeadMs);
 const f=fakeClock(),shown=[];f.controller.queue(()=>shown.push(f.time()),0);
 f.advance(source.drifting.firstAfterReleaseAfterDownMs);assert.deepEqual(shown,[]);
 f.advance(1056.53);assert.deepEqual(shown,[]);f.advance(1056.54);assert.deepEqual(shown,[1056.54]);
 for(const clip of [source.stationary,source.drifting])assert.ok(Math.abs(shown[0]-clip.firstControlsAfterDownMs)<1000/60);
 assert.equal(f.jobs.size,0);
});
test('late logical recognition schedules the original presentation deadline and release does not cancel it',()=>{
 const f=fakeClock(1040),shown=[];f.controller.queue(()=>shown.push(f.time()),0);
 assert.equal([...f.jobs.values()][0].due,1056.54);f.advance(1056.54);assert.deepEqual(shown,[1056.54]);
});
test('Back, navigation or disposal cancel pending presentation including already-dispatched stale work',()=>{
 const f=fakeClock(),shown=[];f.controller.queue(()=>shown.push('old'),0);const stale=[...f.jobs.values()][0].fn;
 f.controller.cancel();assert.equal(f.jobs.size,0);stale();f.advance(1070);assert.deepEqual(shown,[]);
 f.controller.queue(()=>shown.push('replaced'));const replaced=[...f.jobs.values()][0].fn;
 f.controller.queue(()=>shown.push('current'));replaced();f.advance(1126.54);assert.deepEqual(shown,['current']);assert.equal(f.jobs.size,0);
});
test('resize uses its separately measured70ms cut and original click deadline',()=>{
 const native=JSON.parse(readFileSync(new URL('../fixtures/native-start-resize-onset.json',import.meta.url)));assert.equal(startResizeLead,native.presentationCutMs);
 for(const row of native.samples)assert.ok(row.lastOldMs<startResizeLead&&startResizeLead<row.firstNewMs);
 const f=fakeClock(35),shown=[];f.controller.queue(()=>shown.push(f.time()),0,0,startResizeLead);
 f.advance(68.6757);assert.deepEqual(shown,[]);f.advance(70);assert.deepEqual(shown,[70]);
});
