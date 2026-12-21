import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import data from '../../src/settings-forward-exit-data.js';
import {forwardColumnExitSequence} from '../../src/column-motion.js';
import {interpolateSample} from '../../src/motion-math.js';

const evidence=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-settings-forward-audit/forward-exit-checkpoints.json',import.meta.url),'utf8'));
const nativePlanes=[{header:true,top:32},...Array.from({length:7},(_,i)=>({header:false,top:193+i*88}))];
const defaultTracks=forwardColumnExitSequence(nativePlanes)[2];
const rowsFor=plane=>defaultTracks[plane==='header'?0:Number(plane.slice(3))+1];

test('Settings forward exit preserves independently matched native header and row points',t=>{
 let maximum=0,points=0;
 for(const measure of evidence.measurements){
  const h=interpolateSample(rowsFor(measure.plane),measure.ms).slice(2);
  for(const[x,y,u,v]of measure.points){
   const denominator=h[6]*x+h[7]*y+1;
   const error=Math.hypot((h[0]*x+h[1]*y+h[2])/denominator-u,(h[3]*x+h[4]*y+h[5])/denominator-v);
   maximum=Math.max(maximum,error);points++;
   assert.ok(error<2,`source frame${measure.frame}, ${measure.plane}: ${error}px`);
  }
 }
 assert.ok(points>1000);
 t.diagnostic(`${points} original matched points; maximum residual ${maximum.toFixed(3)} native px`);
});

test('each forward plane disappears at its native sample and stays hidden through the blank interval',()=>{
 const all=Object.values(defaultTracks);
 for(const rows of all){
  for(let i=1;i<rows.length;i++)assert.ok(rows[i][0]>rows[i-1][0]);
  const firstHidden=rows.find(row=>row[1]===0);
  assert.ok(firstHidden);
  assert.equal(interpolateSample(rows,firstHidden[0]-1)[1],1);
  assert.equal(interpolateSample(rows,568.6653)[1],0);
  for(const row of rows)for(const value of row)assert.ok(Number.isFinite(value));
 }
 assert.equal(data.header.find(row=>row[1]===0)[0],214.4358);
 assert.equal(data.rows.at(-1).find(row=>row[1]===0)[0],443.6508);
});

test('forward controller maps independent source tracks to the existing reusable column renderer',()=>{
 const planes=[{header:true,top:32},...Array.from({length:7},(_,i)=>({header:false,top:193+i*88}))];
 const[first,last,tracks,rate]=forwardColumnExitSequence(planes);
 assert.equal(first,0);assert.equal(last,568.6653);assert.equal(rate,1000);
 assert.equal(tracks[0],data.header);
 assert.deepEqual(tracks[1][0].slice(2),data.press.pose);
 assert.deepEqual(data.rows[0][0].slice(2),[1,0,0,0,1,0,0,0]);
 for(let i=1;i<7;i++)assert.equal(tracks[i+1],data.rows[i]);
 // Native departure turns left; Back's measured master turns right.
 const header=interpolateSample(tracks[0],158.8761);
 assert.ok(header[4]<-10&&header[4]>-12);
});

test('Ringtones moves the shared press onto its actual row and leaves the first row still',()=>{
 const native=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-settings-forward-audit/ringtones-pressed-check.json',import.meta.url),'utf8'));
 const tracks=forwardColumnExitSequence(nativePlanes,{selectedIndex:1,press:'delayed'})[2];
 assert.deepEqual(interpolateSample(tracks[1],45).slice(1),[1,1,0,0,0,1,0,0,0]);
 assert.deepEqual(interpolateSample(tracks[2],17.6448).slice(1),[1,1,0,0,0,1,0,0,0]);
 const h=interpolateSample(tracks[2],31.522).slice(2);
 let maximum=0;
 for(const[x,y,u,v]of native.points){const k=h[6]*x+h[7]*y+1;maximum=Math.max(maximum,Math.hypot((h[0]*x+h[1]*y+h[2])/k-u,(h[3]*x+h[4]*y+h[5])/k-v))}
 assert.ok(maximum<2,`shared pressed pose residual ${maximum}px`);
 assert.deepEqual(interpolateSample(tracks[2],87.0739).slice(1),[1,1,0,0,0,1,0,0,0]);
});
