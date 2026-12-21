import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {editEntry,editExit,unpinGhost,unpinReflow,unpinDelay} from '../../src/start-edit-motion.js';
const fixture=name=>JSON.parse(readFileSync(new URL(`../fixtures/measurements/start-customization/${name}-measurements.json`,import.meta.url),'utf8'));
test('edit entry tracks independent native pixel bounds, alpha and original timestamps',()=>{
 const observed=fixture('hold-entry'),samples=observed.rows.filter((_,i)=>i%4===0);
 assert.equal(editEntry.length,samples.length+1);
 for(let i=0;i<samples.length;i++){
  const row=samples[i],[ms,grid,tile,held,alpha]=editEntry[i],[x,y,width,height]=row.calendar_box;
  assert.ok(Math.abs(ms-(row.time_ms-observed.first_controls_ms))<.002);
  assert.ok(Math.abs(grid*tile*210-width)<.001,`native Calendar width at ${ms}ms`);
  assert.ok(Math.abs(grid*held*210-row.phone_box[2])<.001,`native held Phone width at ${ms}ms`);
  assert.ok(Math.abs(240+(129-240)*grid-(x+width/2))<2);
  assert.ok(Math.abs(400+(605-400)*grid-(y+height/2))<2);
  assert.ok(Math.abs(alpha*255-row.dimmed_rgb[2])<.001);
 }
 assert.deepEqual(editEntry.at(-1),[400,.9,.925926,1.14,.6]);
});
test('Back release follows independently measured growth, opacity and rational PTS',()=>{
 const observed=fixture('back-exit');assert.equal(editExit.length,observed.rows.length);
 for(let i=0;i<editExit.length;i++){
  const [ms,growth,alpha]=editExit[i],row=observed.rows[i];
  assert.ok(Math.abs(ms-(row.time_ms-observed.rows[0].time_ms))<.02);
  assert.ok(Math.abs((175+35*growth)-(row.calendar_box[2]+row.calendar_box[3])/2)<.001);
  assert.ok(Math.abs((.6+.4*alpha)*255-row.rgb[2])<.001);
 }
});
test('unpin shrinks and fades the real tile before native leading-band reflow',()=>{
 const ghost=fixture('unpin-ghost').rows,reflow=fixture('unpin-reflow').rows.slice(1,-2);
 assert.equal(unpinGhost.length,ghost.length);assert.equal(unpinReflow.length,reflow.length);
 for(let i=0;i<ghost.length;i++){
  const[time,scale,alpha]=unpinGhost[i],row=ghost[i];
  assert.ok(Math.abs(time-row.time_ms+ghost[0].time_ms)<.02);
  assert.ok(Math.abs(scale*210-(row.phone_box?.[2]??105))<.001);
  assert.ok(Math.abs(alpha*255-row.background_rgb[2])<.001);
 }
 assert.ok(Math.abs(unpinDelay-reflow[0].time_ms+ghost[0].time_ms)<.02);
 for(let i=0;i<reflow.length;i++){
  const[time,left]=unpinReflow[i],row=reflow[i];
  assert.ok(Math.abs(time-row.time_ms+reflow[0].time_ms)<.02);
  assert.ok(Math.abs(94+left*199-row.message_box[1])<.001);
 }
});
