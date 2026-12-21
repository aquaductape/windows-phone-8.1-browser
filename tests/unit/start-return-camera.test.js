import test from 'node:test';
import assert from 'node:assert/strict';
import back,{home} from '../../src/start-return-data.js';
import {interpolateSample} from '../../src/motion-math.js';
const point=([,,a,c,e,g],x,y)=>[(a*x+c)/(1+g*x),400+e*(y-400)/(1+g*x)];

test('incoming colored-face cameras keep physical orientation and never acquire the old impossible cosine spikes',()=>{
 for(const[name,rows]of Object.entries({back,home})){
  assert.equal(interpolateSample(rows,14)[1],0);assert.equal(interpolateSample(rows,27.759)[1],.6011);
  assert.ok(interpolateSample(rows,34.7)[1]<1);assert.equal(interpolateSample(rows,41.669)[1],1);
  let previous=Math.PI/2;
  for(const row of rows){
   const[,,a,,e,g]=row,c=(a-240*g)/e,s=1600*g/e,angle=Math.abs(Math.atan2(s,c));
   assert.ok(c>=-.001&&c<=1.001);assert.ok(Math.abs(c*c+s*s-1)<.001);
   assert.ok(name==='home'?g>=-1e-8:g<=1e-8);assert.ok(angle<=previous+.0003);previous=angle;
  }
 }
});

test('late incoming camera motion follows bounded colored edges instead of jumping between degenerate glyph fits',()=>{
 for(const rows of[back,home]){
  let worst=0;
  for(let time=208.356;time<300;time+=2){
   const a=interpolateSample(rows,time),b=interpolateSample(rows,time+13.887);
   for(const x of[24,234,246,345,357,456])for(const y of[56,155,278,389,488,500,710]){
    const p=point(a,x,y),q=point(b,x,y);worst=Math.max(worst,Math.hypot(p[0]-q[0],p[1]-q[1]));
   }
  }
  assert.ok(worst<5,`late native edge displacement ${worst}px`);
 }
});
