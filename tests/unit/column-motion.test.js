import test from 'node:test';
import assert from 'node:assert/strict';
import {columnExitSequence,columnEntrySequence} from '../../src/column-motion.js';
import {interpolateSample} from '../../src/motion-math.js';

test('column Back keeps the measured header plane while the first row waits its native stagger',()=>{
 const [first,last,tracks,rate]=columnExitSequence([{header:true,top:32},{header:false,top:196},{header:false,top:284}]);
 assert.equal(first,0);assert.equal(rate,1000);
 assert.equal(interpolateSample(tracks[0],125.0287)[4],36.676125);
 assert.equal(interpolateSample(tracks[1],83.3623)[4],0);
 assert.equal(interpolateSample(tracks[1],64+83.3623)[4],5.230675332);
 assert.equal(interpolateSample(tracks[2],99+83.3623)[4],5.230675332);
 assert.equal(last,265.7318);
});
test('all list planes end hidden and the inferred edge-on endpoint has finite projection',()=>{
 const [,duration,tracks]=columnExitSequence([{header:true,top:32},{header:false,top:724}]);
 for(const rows of Object.values(tracks)){
  const last=interpolateSample(rows,duration);assert.equal(last[1],0);
  for(const value of last)assert.ok(Number.isFinite(value));
 }
 assert.equal(duration,440.7318);
});

test('returning to a column list uses separate native header/body arrivals and all planes finish at rest',()=>{
 const [,duration,tracks,rate]=columnEntrySequence([{header:true,top:32},{header:false,top:196},{header:false,top:284},{header:false,top:724}]);
 assert.equal(rate,1000);
 for(const rows of Object.values(tracks))assert.equal(interpolateSample(rows,0)[1],0);
 assert.equal(interpolateSample(tracks[0],21)[1],1);
 assert.equal(interpolateSample(tracks[2],40)[1],0);
 assert.ok(interpolateSample(tracks[1],40)[1]>0);
 for(const rows of Object.values(tracks))assert.deepEqual(interpolateSample(rows,duration).slice(1),[1,1,0,0,0,1,0,0,0]);
 assert.ok(duration>350&&duration<370);
});
