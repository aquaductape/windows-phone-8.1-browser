import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import paths,{idleDuration} from '../../src/start-idle-data.js';
const observed=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/idle-measurements.json',import.meta.url),'utf8'));
function interpolate(path,time){
 const next=path.findIndex(point=>point[0]>=time);if(next<=0)return path[0].slice(1);
 const a=path[next-1],b=path[next],p=(time-a[0])/(b[0]-a[0]);return[a[1]+(b[1]-a[1])*p,a[2]+(b[2]-a[2])*p];
}
test('compressed idle paths stay within0.8native pixels of independent recorded tile centres',()=>{
 assert.equal(Object.keys(paths).length,9);
 for(const[id,path]of Object.entries(paths)){
  const[,,,,,column,row,width,height]=observed.configs[id];
  const cx=240+.9*(24+111*column+(111*width-12)/2-240),cy=400+.9*(56+111*row+(111*height-12)/2-400);
  for(const sample of observed.rows){
   const[x,y]=interpolate(path,sample.time_ms-observed.rows[0].time_ms),box=sample[id];
   assert.ok(Math.hypot(cx+x-box[0]-box[2]/2,cy+y-box[1]-box[3]/2)<.8,`${id} atframe${sample.frame}`);
  }
 }
});
test('inferred loop closure is continuous with bounded position and subpixel velocity change',()=>{
 for(const[id,path]of Object.entries(paths)){
  const a=path[0],b=path[1],c=path.at(-2),d=path.at(-1);
  assert.equal(a[0],0);assert.equal(d[0],idleDuration);assert.deepEqual(d.slice(1),a.slice(1));
  const speedError=Math.hypot(...[1,2].map(i=>(b[i]-a[i])/(b[0]-a[0])-(d[i]-c[i])/(d[0]-c[0])));
  assert.ok(speedError<.004,`${id} closure changes less than0.067px per60Hz frame`);
  const measured=path.filter(point=>point[0]<=observed.observed_ms+.1);
  for(const point of path)for(const axis of[1,2])assert.ok(point[axis]>=Math.min(...measured.map(row=>row[axis]))-3&&point[axis]<=Math.max(...measured.map(row=>row[axis]))+3);
 }
});
