import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startResizeMotion} from '../../src/start-resize-motion.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/resize-independent-bounds.json',import.meta.url)));
function valueAt(rows,time){
 for(let i=1;i<rows.length;i++)if(time<=rows[i][0]){const[a,x]=rows[i-1],[b,y]=rows[i];return x+(y-x)*(time-a)/(b-a)}
 return rows.at(-1)[1];
}
test('three resize profiles retain actual first-new and every independently measured face size',()=>{
 const previous={small:'medium',wide:'small',medium:'wide'};
 for(const sample of source.samples){
  const size=sample.size,value=valueAt(startResizeMotion[previous[size]],sample.elapsedAfterReleaseMs-70),[x,y,width,height]=sample.faceOpaqueBounds;
  const expected=size==='small'?[90.147-99*value/2,85.55,99*value,99*value]:size==='wide'?[240-432*value/2,80,432*value,210*value]:[35.102+value,80,210,210];
  for(let i=0;i<4;i++)assert.ok(Math.abs(expected[i]-[x,y,width,height][i])<=2,`native frame${sample.frame} bounds[${i}]`);
 }
 assert.equal(startResizeMotion.medium[0][1],1.5);assert.equal(startResizeMotion.small[0][1],.8);assert.equal(startResizeMotion.wide[0][1],40);
});
test('resize profiles have ordered original PTS and settle without a spurious scale or slide tail',()=>{
 for(const[from,rows]of Object.entries(startResizeMotion)){
  assert.equal(rows[0][0],0);for(let i=1;i<rows.length;i++)assert.ok(rows[i][0]>rows[i-1][0]);
  assert.equal(rows.at(-1)[1],from==='wide'?0:1);assert.ok(rows.at(-1)[0]>338&&rows.at(-1)[0]<354);
 }
});
