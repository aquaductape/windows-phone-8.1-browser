import test from 'node:test';
import assert from 'node:assert/strict';
import {alarmsEntrySequence,alarmsExitSequence,alarmsExitBlack} from '../../src/alarms-motion.js';
import {alarmsSwapSequence} from '../../src/alarms-swap.js';
import {interpolateSample} from '../../src/motion-math.js';

const y=(rows,time)=>interpolateSample(rows,time)[7];
const opacity=(rows,time)=>interpolateSample(rows,time)[1];

test('Alarms enters like the measured swivel: bar first, page one frame later, circle overshoots then settles',()=>{
 // alarms-launch 3180e7ee: bar offsets 47 34 21 16 8 7 4 2 1 1 0 per 60 Hz frame from the first bar frame; ring top 794 at +83 ms.
 const {body,bar,commands}=alarmsEntrySequence[2];
 [[0,47],[16.7,34],[33.3,21],[50,16],[66.7,8],[83.3,7],[100,4],[116.7,2],[166.7,0]].forEach(([time,offset])=>assert.ok(Math.abs(y(bar,time)-offset)<=3,`bar at ${time}`));
 assert.equal(opacity(body,5),0,'the page is not visible in the first bar frame');assert.equal(opacity(body,16.7),1);
 assert.ok(Math.abs(interpolateSample(body,16.7)[4]-54)<3,'the first page pose is the 55 px swivel');
 const absolute=time=>y(bar,time)+y(commands,time);
 assert.ok(absolute(83.3)>=40&&absolute(83.3)<=60);assert.ok(Math.abs(absolute(190)+10)<=1,'10 px overshoot');assert.equal(absolute(430.7),0);
});

test('all <-> new/edit sequences keep the measured page, bar and circle curves',()=>{
 // alarms-new 45773c5d: new page ALARMS y 531 433 355 293 243 204 173 148 128 112 at +55.6 .. +194.5 ms from the first bar motion.
 const rise=alarmsSwapSequence('rise');
 [[55.6,476],[76.4,378],[90.3,300],[104.2,238],[118.1,188],[132,149],[145.9,118],[166.7,93],[180.6,73],[194.5,57],[236.2,45],[257,27],[298.7,12],[347.3,4],[389,0]].forEach(([time,offset])=>assert.ok(Math.abs(y(rise[2].plane,time)-offset)<=5,`rise ${time}`));
 assert.ok(y(rise[2].plane,41.7)>=900,'the plane is below the display until 41.7 ms');
 assert.deepEqual([13.9,27.8,41.7].map(time=>Math.round(y(rise[2].old,time))),[25,41,57],'the old bar dips 25 41 57 px');
 assert.equal(opacity(rise[2].old,56),0);assert.equal(opacity(rise[2].bar,50),0);assert.equal(y(rise[2].bar,55.6),66);assert.ok(y(rise[2].bar,250)===0&&Math.abs(y(rise[2].bar,104.2)-24)<=1);
 const drop=alarmsSwapSequence('drop');
 [[13.9,2],[48.7,7],[90.3,24],[118.1,48],[153,96],[194.6,256],[229.3,490]].forEach(([time,offset])=>assert.ok(Math.abs(y(drop[2].ghost,time)-offset)<=12,`drop ${time}`));
 assert.ok(y(drop[2].ghost,250)>=900);
 // the ring peaks at -10 px about 125 ms after it first shows (+54 px)
 for(const [name,sequence,first] of [['rise',rise,145.9],['drop',drop,104.2]]){
  const {bar,commands}=sequence[2],absolute=time=>y(bar,time)+y(commands,time);
  assert.ok(Math.abs(absolute(first)-54)<1,name);assert.ok(Math.abs(absolute(first+139)+10)<1,name);assert.equal(absolute(sequence[1]),0);
 }
});

test('Back from all leaves as the fitted swivel and a 72 px bar dip, then black until the App list',()=>{
 // alarms-back 5c6cd5c6: the page's first moving frame has c=2.33 and the bar first moves 14 px at +27.8 ms.
 const {plane,bar}=alarmsExitSequence[2];
 assert.deepEqual(interpolateSample(plane,0).slice(1),[1,1,0,0,0,1,0,0,0],'the page rests until the first moving frame');
 assert.ok(Math.abs(interpolateSample(plane,13.9)[4]-2.33)<.3&&Math.abs(interpolateSample(plane,48.7)[4]-10.57)<.01&&Math.abs(interpolateSample(plane,90.4)[4]-59.65)<1,'native c: 2.33 10.57 59.65');
 assert.equal(opacity(plane,108),0,'edge-on and gone 108 ms after the call');
 assert.deepEqual([27.8,48.7,62.6,76.5,90.3,104.2].map(time=>Math.round(y(bar,time))),[14,31,46,60,67,71]);
 assert.ok(alarmsExitBlack>alarmsExitSequence[1]+120&&alarmsExitBlack<alarmsExitSequence[1]+170,'about 150 ms of black');
});
