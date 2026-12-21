import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import entry from '../../src/settings-entry-data.js';
import {interpolateSample} from '../../src/motion-math.js';

test('the compact Settings forward entry preserves independent original native projections',t=>{
 const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-replay/settings-forward-entry-fit.json',import.meta.url)));
 const cut=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-replay/settings-forward-entry.json',import.meta.url))).cutAfterUpMs;
 let worst=0;
 for(const pose of source){
  const packed=interpolateSample(entry[2].page,pose.afterUpMs-cut).slice(2);
  const project=(h,x,y)=>[(h[0]*x+h[1]*y+h[2])/(h[6]*x+h[7]*y+1),(h[3]*x+h[4]*y+h[5])/(h[6]*x+h[7]*y+1)];
  for(const[x,y]of [[24,55],[400,147],[24,359],[456,407],[24,570],[184,730]]){
   const a=project(pose.H,x,y),b=project(packed,x,y);worst=Math.max(worst,Math.hypot(a[0]-b[0],a[1]-b[1]));
  }
 }
 assert.ok(worst<1.5,`maximum native projection error ${worst}px`);t.diagnostic(`maximum native projection error ${worst.toFixed(4)}px`);
 assert.equal(entry[2].page[0][1],0);assert.deepEqual(entry[2].page.at(-1).slice(1),[1,1,0,0,0,1,0,0,0]);
});
