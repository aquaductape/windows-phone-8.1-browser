import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {weekGridPose,weekTransitionPose,weekDuration,frameMs,rowSlide,commandsLeave,detailsDelay,detailsRise,detailsDrop} from '../../src/calendar-week.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-calendar-audit/week-source-lines.json',import.meta.url)));
const selections={open:[-1,2],move:[1,6],close:[4,-1]};

test('native Week row profiles retain all three original release holds and independent row separators',()=>{
 for(const [kind,indices] of Object.entries(selections)){
  const from=weekGridPose(indices[0]),to=weekGridPose(indices[1]);
  const hold={open:83.453,move:63.2338,close:88.6184}[kind];
  assert.deepEqual(weekTransitionPose(from,to,kind,hold),from,`${kind} must hold its source pose`);
  for(const row of source.profiles[kind]){
   const pose=weekTransitionPose(from,to,kind,row.ms);
   const lines=kind==='move'?[198,...row.rightLines.slice(1,4)]:row.leftLines;
   for(let i=0;i<4;i++)assert.ok(Math.abs(198+pose[i]-lines[i])<1.05,`${kind} source${row.frame} row${i}`);
  }
  assert.deepEqual(weekTransitionPose(from,to,kind,weekDuration(kind)),to);
 }
});

test('relocation interpolates captured old poses and interrupted poses instead of collapsing first',()=>{
 const tue=weekGridPose(1),sun=weekGridPose(6),fri=weekGridPose(4);
 const middle=weekTransitionPose(tue,sun,'move',97.96);
 assert.ok(middle[1]>sun[1]&&middle[1]<tue[1]);
 assert.deepEqual(weekTransitionPose(middle,fri,'move',63.2338),middle);
 const redirected=weekTransitionPose(middle,fri,'move',174.3571);
 for(let i=0;i<4;i++)assert.ok(redirected[i]>=Math.min(middle[i],fri[i])&&redirected[i]<=Math.max(middle[i],fri[i]));
 assert.deepEqual(weekTransitionPose(middle,fri,'move',weekDuration('move')),fri);
});

// Native 60 fps frames, 2026-12-11 (04fd5a17 same-row rows, 239b26b1/8d804aa0 event details); see calweek REFERENCE sections 2 and 4.
test('same-row row slide and event details motion keep the measured native frames',()=>{
 assert.ok(Math.abs(frameMs-1000/60)<1e-9);
 assert.deepEqual(rowSlide,[88,64,47,35,25,19,14,10,7,5,4,3,2,2,1,1,1,0]);
 assert.deepEqual(detailsDrop,[0,1,1,2,3,5,8,17,17,25,53,113,165]);
 assert.deepEqual(commandsLeave,[0,-5,-6,-9]);
 assert.equal(detailsDelay,13);
 // The measured rise: 241,185,141,108,(missing frame),64,49,(missing),29,22,17,13,10,8,6,(4),... settling to 0.
 for(const [frame,px] of [[0,241],[1,185],[2,141],[3,108],[5,64],[6,49],[8,29],[9,22],[10,17],[11,13],[12,10],[13,8],[14,6]])assert.equal(detailsRise[frame],px,`rise frame ${frame}`);
 assert.equal(detailsRise.at(-1),0);
 for(const table of [rowSlide,detailsRise])for(let i=1;i<table.length;i++)assert.ok(table[i]<=table[i-1],'decelerating');
 for(let i=1;i<detailsDrop.length;i++)assert.ok(detailsDrop[i]>=detailsDrop[i-1],'accelerating drop never retreats');
 // ~283ms row slide, ~300ms page rise.
 assert.ok(Math.abs((rowSlide.length-1)*frameMs-283)<2);
 assert.ok(Math.abs((detailsRise.length-1)*frameMs-300)<2);
});
