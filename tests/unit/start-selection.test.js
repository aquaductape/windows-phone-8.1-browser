import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectionHide,selectionShow,selectionMotion} from '../../src/start-selection-motion.js';
import {createStartPresentation} from '../../src/start-presentation.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-selection.json',import.meta.url)));
function pose(at){let i=1;while(i<selectionMotion.length-1&&selectionMotion[i][0]<at)i++;const a=selectionMotion[i-1],b=selectionMotion[i],p=Math.max(0,Math.min(1,(at-a[0])/(b[0]-a[0])));return a.map((v,k)=>k?v+(b[k]-v)*p:at)}
test('in-edit selection cuts fall inside independent native old/new control brackets',()=>{
 for(const[cut,bounds]of [[selectionHide,source.oldControlsCutBoundsMs],[selectionShow,source.newControlsCutBoundsMs]])assert.ok(bounds[0]<cut&&cut<bounds[1]);
 assert.ok(selectionMotion[1][0]>=source.newControlsCutBoundsMs[1]);
});
test('selected and retiring faces reproduce original independent component edges and flat RGB',()=>{
 for(const sample of source.samples.filter(row=>row.afterUp>=selectionShow)){
  const p=pose(sample.afterUp);
  for(const[name,center,size,scale,alpha]of [['kid',source.newCenter,144,p[1],p[2]],['mail',source.oldCenter,66,p[3],p[4]]]){
   const[x,y,w,h,r,g,b]=sample[name],edge=[center[0]-size*scale/2,center[1]-size*scale/2,center[0]+size*scale/2,center[1]+size*scale/2],native=[x,y,x+w,y+h];
   edge.forEach((value,i)=>assert.ok(Math.abs(value-native[i])<=2,`frame${sample.frame} ${name} edge${i}: ${value}/${native[i]}`));
   [62,101,255].forEach((value,i)=>assert.ok(Math.abs(value*alpha-[r,g,b][i])<=2,`frame${sample.frame} ${name} channel${i}`));
  }
  if(sample.controlMaxGray!==undefined)assert.ok(Math.abs(p[5]*255-sample.controlMaxGray)<=2,`frame${sample.frame} independent control fade`);
 }
});
test('release-owned presentation sequences cancel every stage and reject dispatched stale callbacks',()=>{
 let now=100,next=0;const jobs=new Map(),seen=[];
 const clock={performance:{now:()=>now},setTimeout(fn,wait){const id=++next;jobs.set(id,{fn(){jobs.delete(id);fn()},due:now+wait});return id},clearTimeout:id=>jobs.delete(id),cancelAnimationFrame(){}};
 const controller=createStartPresentation(clock),queue=id=>controller.steps([[selectionHide,()=>seen.push(id+' hide')],[selectionShow,()=>seen.push(id+' show')]],100);
 queue('old');const stale=[...jobs.values()].map(job=>job.fn);assert.deepEqual([...jobs.values()].map(job=>job.due),[114.5,149.22]);
 now=110;queue('new');for(const fn of stale)fn();assert.deepEqual(seen,[]);
 const current=[...jobs.values()];now=115;current[0].fn();assert.deepEqual(seen,['new hide']);controller.cancel();current[1].fn();assert.deepEqual(seen,['new hide']);assert.equal(jobs.size,0);
});
