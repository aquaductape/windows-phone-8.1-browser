import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {appLaunchSample,appLaunchDuration,launchClocks,appListEntrySample,appListEntryDuration} from '../../src/app-launch-motion.js';
import {calculatorEntry} from '../../src/app-launch-data.js';
import {interpolateSample} from '../../src/motion-math.js';

test('packed AppList clocks preserve every measured tenth-millisecond and native displacement',()=>{
 const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-replay/calculator-launch-clocks.json',import.meta.url)));
 assert.deepEqual(launchClocks,source.map(row=>[row.end,row.samples]));
});

test('the selected app remains after the reverse-y departure and vanishes only at native black',()=>{
 const selected={visible:true,selected:true,top:427};
 for(const time of [0,63,202,341,480,521])assert.equal(appLaunchSample(time,selected)[1],1);
 for(const top of [57,131,205,279,353,501,575,649,723])assert.equal(appLaunchSample(480,{visible:true,top})[1],0);
 assert.equal(appLaunchSample(appLaunchDuration,selected)[1],0);
 assert.deepEqual(appLaunchSample(600,{visible:false}),[600,0,1,0,0,0,1,0,0,0]);
});

test('Calculator entry retains the independently measured native projective planes',t=>{
 const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-replay/calculator-entry.json',import.meta.url)));
 let worst=0;
 for(const pose of source.rows){
  const h=interpolateSample(calculatorEntry,pose.ms-source.rows[0].ms).slice(2);
  for(const [x,y]of [[6,230],[474,230],[474,794],[6,794],[455,120]]){
   const p=(H)=>[(H[0]*x+H[1]*y+H[2])/(H[6]*x+H[7]*y+1),(H[3]*x+H[4]*y+H[5])/(H[6]*x+H[7]*y+1)];
   const a=p(pose.H),b=p(h);worst=Math.max(worst,Math.hypot(a[0]-b[0],a[1]-b[1]));
  }
 }
 assert.ok(worst<2.5,`source plane residual ${worst} px`);t.diagnostic(`maximum source plane residual ${worst.toFixed(3)} native px`);
 assert.deepEqual(calculatorEntry.at(-1).slice(1),[1,1,0,0,0,1,0,0,0]);
});

// Alarms (3180e7ee0dff4d50aff71e8992552755) and Calendar (504916cdfb244ed9997e2a7c0f998d52) launches from the list's top,
// 60 Hz display frames after the tilt ends: slot 9 gone at +7, 7 at +8, 6 at +10, 5 at +11, 4 at +13, 3 at +14, 2 at +16,
// 'a' at +18, the pressed row at +28 (Alarms in slot 1, Calendar in slot 6), then 7 black frames.
test('every ordinary slot leaves bottom-first and the pressed row, wherever it sits, leaves last',()=>{
 const gone=(top,selected=false)=>{for(let time=0;time<=appLaunchDuration;time+=1)if(appLaunchSample(time,{visible:true,top,selected})[1]===0)return time;return Infinity};
 const rows=[57,131,205,279,353,427,501,575,649,723].map(top=>gone(top));
 for(let i=1;i<rows.length;i++)assert.ok(rows[i]<=rows[i-1],`slot ${i} leaves no later than slot ${i-1}: ${rows}`);
 assert.ok(rows[6]<rows[5]&&rows[5]<rows[4],'the fifth slot, an ordinary row, leaves between its neighbours rather than with the pressed row');
 for(const top of [131,501]){const pressed=gone(top,true);assert.ok(pressed>Math.max(...rows)+120,`pressed row at ${top} leaves after every other row (${pressed} ms)`)}
 assert.ok(rows[0]-rows[9]>150&&rows[0]-rows[9]<200,'a 181 ms stagger from the bottom to the top');
});

test('the App list comes back bottom-first, fading in while it turns in from the left',()=>{
 // alarms-back 5c6cd5c6e9544de89756c0d129771630: Cortana (slot 8) is the first row at +0 ms, Calendar +28, Alarms +153.
 const sample=(time,slot)=>appListEntrySample(time,{slot});
 assert.equal(sample(0,1)[1],0);assert.equal(sample(100,0)[1],0);assert.ok(sample(0,8)[1]>.8);assert.ok(sample(30,6)[1]>0&&sample(20,6)[1]===0);
 for(let slot=1;slot<=8;slot++)assert.ok(sample(160,slot)[1]>=sample(160,slot-1)[1],`slot ${slot} is no later than slot ${slot-1}`);
 const row=sample(0,8);assert.ok(row[4]<-50&&row[2]<.92,'a fresh row is 55-63 px left of its place and narrower');
 for(let slot=0;slot<=10;slot++){const last=sample(appListEntryDuration,slot);assert.deepEqual(last.slice(1),[1,1,0,0,0,1,0,0,0],`slot ${slot} rests at the identity plane`);}
});
