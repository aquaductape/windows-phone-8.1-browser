import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {themeOvershootPose,themeOvershootDuration,themeOvershootLimit} from '../../src/theme-scroll-motion.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-theme-affine.json',import.meta.url)));

test('packed Theme affine poses preserve original toggle and preview edges throughout peak and tail',()=>{
 let maximum=0;
 for(const row of source.samples){const[s,t]=themeOvershootPose(row.localTimeMs);for(const[i,y]of source.referenceAnchors.entries()){const actual=source.nativeViewportTop+(y-source.nativeViewportTop)*s+t,error=Math.abs(actual-row.anchors[i]);maximum=Math.max(maximum,error);assert.ok(error<1.1,`native${row.frame} anchor${i}: ${actual}, source${row.anchors[i]}`)}}
 assert.ok(maximum>.1,'independent source pixel edges are not the fitted coefficients');
 const peak=source.samples.find(x=>x.frame===6784),[s,t]=themeOvershootPose(peak.localTimeMs);
 assert.ok(s<.98);assert.ok(Math.abs(378-(194+(378-194)*s+t))<=themeOvershootLimit);
 assert.deepEqual(themeOvershootPose(-1),[1,0]);assert.deepEqual(themeOvershootPose(themeOvershootDuration+1),[1,0]);
});
test('Theme excess-strength scaling stays within the measured plane and reaches a clean terminal pose',()=>{
 for(let ms=0;ms<=themeOvershootDuration;ms+=.5){const full=themeOvershootPose(ms),half=themeOvershootPose(ms,.5),zero=themeOvershootPose(ms,0);assert.ok(zero[0]===1&&zero[1]===0);assert.ok(Math.abs(half[0]-(1+(full[0]-1)*.5))<1e-12);assert.ok(Math.abs(half[1]-full[1]*.5)<1e-12);assert.ok(full[0]>=.9776&&full[0]<=1)}
 assert.deepEqual(themeOvershootPose(themeOvershootDuration),[1,0]);
});
