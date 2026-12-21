import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import packed from '../../src/settings-forward-exit-data.js';
import {forwardColumnExitSequence} from '../../src/column-motion.js';
import {interpolateSample} from '../../src/motion-math.js';

const original=JSON.parse(readFileSync(new URL('../fixtures/unquantized-settings-forward-exit.json',import.meta.url),'utf8'));
const point=(h,x,y)=>{const w=h[6]*x+h[7]*y+1;return[(h[0]*x+h[1]*y+h[2])/w,(h[3]*x+h[4]*y+h[5])/w]};
const grid=[];
for(let y=0;y<=800;y+=25)for(let x=0;x<=480;x+=15)grid.push([x,y]);
const projectedError=(a,b)=>{
 let maximum=0;
 for(const[x,y]of grid){const p=point(a,x,y),q=point(b,x,y),error=Math.hypot(p[0]-q[0],p[1]-q[1]);assert.ok(Number.isFinite(error));maximum=Math.max(maximum,error)}
 return maximum;
};

test('Settings forward compaction preserves timestamps/opacity and adds less than0.1px through all interpolated planes',t=>{
 const before=[original.header,...original.rows],after=[packed.header,...packed.rows];
 let maximum=0,samples=0;
 assert.equal(after.length,before.length);
 for(let table=0;table<before.length;table++){
  const a=before[table],b=after[table];assert.equal(b.length,a.length);
  for(let row=0;row<a.length;row++){
   assert.deepEqual(b[row].slice(0,2),a[row].slice(0,2));
   const next=Math.min(row+1,a.length-1);
   for(const fraction of [0,.25,.5,.75]){
    const mix=rows=>rows[row].slice(2).map((v,i)=>v+(rows[next][i+2]-v)*fraction);
    maximum=Math.max(maximum,projectedError(mix(a),mix(b)));samples+=grid.length;
   }
  }
 }
 assert.deepEqual(packed.press.immediate,original.press.immediate);
 assert.deepEqual(packed.press.delayed,original.press.delayed);
 assert.ok(maximum<=.1,`added projected error ${maximum}px`);
 t.diagnostic(`${samples} projected points; maximum added error ${maximum.toFixed(6)} native px`);
});

test('compacted shared press stays below0.1px after actual row anchoring and both timing profiles',t=>{
 // Independent 3×3 products establish the original global plane rather than
 // reproducing the controller's expanded conjugation formula.
 const multiply=(a,b)=>Array.from({length:3},(_,r)=>Array.from({length:3},(_,c)=>a[r].reduce((sum,n,k)=>sum+n*b[k][c],0)));
 const translation=(x,y)=>[[1,0,x],[0,1,y],[0,0,1]];
 const matrix=[original.press.pose.slice(0,3),original.press.pose.slice(3,6),[...original.press.pose.slice(6),1]];
 const planes=[{header:true,top:32},...Array.from({length:7},(_,i)=>({header:false,top:193+i*88}))];
 const identity=[1,0,0,0,1,0,0,0];let maximum=0,samples=0;
 for(let selectedIndex=0;selectedIndex<7;selectedIndex++)for(const press of ['immediate','delayed']){
  const rows=forwardColumnExitSequence(planes,{selectedIndex,press})[2][selectedIndex+1],dy=selectedIndex*88;
  let source=multiply(multiply(translation(0,dy),matrix),translation(0,-dy));
  if(press==='delayed')source=multiply(translation(-.25,-2),source);
  const pose=source.flat().slice(0,8).map(n=>n/source[2][2]),profile=original.press[press];
  for(let row=0;row<profile.length;row++)for(const fraction of [0,.25,.5,.75]){
   const a=profile[row],b=profile[Math.min(row+1,profile.length-1)],time=a[0]+(b[0]-a[0])*fraction,value=a[1]+(b[1]-a[1])*fraction;
   const expected=identity.map((n,i)=>n+(pose[i]-n)*value),actual=interpolateSample(rows,time).slice(2);
   maximum=Math.max(maximum,projectedError(expected,actual));samples+=grid.length;
  }
 }
 assert.ok(maximum<=.1,`added anchored press error ${maximum}px`);
 t.diagnostic(`${samples} anchored press points; maximum added error ${maximum.toFixed(6)} native px`);
});
