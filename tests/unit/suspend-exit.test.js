import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import sequence,{suspendExitTiming} from '../../src/suspend-exit-data.js';
import {interpolateSample} from '../../src/motion-math.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/theme-resume-audit/suspend-exit-source.json',import.meta.url)));
const project=(r,x,y)=>[(r[2]*x+r[3]*y+r[4])/(r[8]*x+r[9]*y+1),(r[5]*x+r[6]*y+r[7])/(r[8]*x+r[9]*y+1)];
test('one suspended Theme plane predicts independently captured header/photo geometry',()=>{
 for(const sample of source.observations.filter(x=>x.headerPredictedPhotoQuad)){
  const row=interpolateSample(sequence[2].page,sample.afterUpMs);
  [[24,570],[184,570],[184,730],[24,730]].forEach(([x,y],i)=>{
   const predicted=project(row,x,y),expected=sample.headerPredictedPhotoQuad[i];
   assert.ok(Math.hypot(predicted[0]-expected[0],predicted[1]-expected[1])<.8,`source${sample.frame} corner${i}`);
   const pixelError=Math.min(...sample.photo.polygon.map(([px,py])=>Math.hypot(predicted[0]-px,predicted[1]-py)));
   assert.ok(pixelError<=2,`independent gray-photo source${sample.frame} corner${i}: ${pixelError}`);
  });
 }
});
test('suspend onset and disappearance respect both literal source intervals',()=>{
 assert.equal(interpolateSample(sequence[2].page,98.1488)[2],1);
 for(const interval of source.emptyIntervals){
  assert.equal(interpolateSample(sequence[2].page,interval.lastVisible)[1],1);
  assert.equal(interpolateSample(sequence[2].page,interval.firstEmpty)[1],0);
 }
 assert.ok(suspendExitTiming.empty>188.4375&&suspendExitTiming.empty<189.437);
});
