import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {interpolateSample} from '../../src/motion-math.js';
import {themeResumeTiming,themeResumeTracks} from '../../src/theme-resume-data.js';
import {playThemeResume} from '../../src/theme-resume-motion.js';
const native=JSON.parse(readFileSync(new URL('../fixtures/measurements/theme-resume-audit/independent-quads.json',import.meta.url)));
const timeline=JSON.parse(readFileSync(new URL('../fixtures/measurements/theme-resume-audit/timeline-checkpoints.json',import.meta.url)));
const project=(row,x,y)=>{const[,,a,b,c,d,e,f,g,h]=row,w=g*x+h*y+1;return[(a*x+b*y+c)/w,(d*x+e*y+f)/w]};

test('Theme resume uses one plane matching independently measured Start and photo color corners',()=>{
 for(const sample of native.samples){
  const time=sample.elapsedAfterReleaseMs-(sample.phase==='entry'?themeResumeTiming.cut:0),pose=interpolateSample(themeResumeTracks[sample.phase],time);
  const[x,y,w,h]=sample.sourceRect;
  [[x,y],[x+w,y],[x+w,y+h],[x,y+h]].forEach(([px,py],i)=>{
   const actual=project(pose,px,py),expected=sample.measuredPixelCenterQuad[i];
   assert.ok(Math.hypot(actual[0]-expected[0],actual[1]-expected[1])<2.2,`native${sample.frame} corner${i}`);
  });
 }
});

test('warm Theme preserves the observed black hold and completes all controls before750ms',()=>{
 const source=(group,role)=>timeline.samples.find(row=>row.group===group&&row.role===role);
 const firstBlack=source('ba7','first-black'),lastBlack=source('ba7','last-black');
 assert.equal(firstBlack.nonBlackPixelsBelowTray32,0);assert.equal(lastBlack.nonBlackPixelsBelowTray32,0);
 assert.equal(themeResumeTiming.cut,lastBlack.elapsedAfterReleaseMs);
 assert.equal(themeResumeTiming.cut+themeResumeTiming.entry,source('ba7','theme-rest-checkpoint').elapsedAfterReleaseMs);
 assert.equal(interpolateSample(themeResumeTracks.exit,firstBlack.elapsedAfterReleaseMs)[1],0);
 assert.equal(interpolateSample(themeResumeTracks.exit,themeResumeTiming.cut)[1],0);
 assert.equal(interpolateSample(themeResumeTracks.entry,0)[1],0);
 assert.deepEqual(interpolateSample(themeResumeTracks.entry,themeResumeTiming.entry).slice(1),[1,1,0,0,0,1,0,0,0]);
 assert.equal(themeResumeTiming.scrolledCut,source('ba25','first-identity-theme').elapsedAfterReleaseMs);
 assert.deepEqual(source('ba11','empty-light-sample').solidRgbBelowTray32,[255,255,255]);
});

test('the observed scrolled resume appears at rest without scheduling a column or page entry',async()=>{
 const stop=playThemeResume('entry',null,{scrolled:true});assert.equal(stop.duration,0);await stop.finished;stop();
});
