import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {phoneEntrySequence} from '../../src/phone-motion.js';
import {interpolateSample} from '../../src/motion-math.js';

const fits=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-phone-audit/entry-fits.json',import.meta.url),'utf8'));
const footer=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-phone-audit/footer-fit.json',import.meta.url),'utf8'));
const tracks=phoneEntrySequence[2];

test('Phone reuses the positive native plane within2px of independently measured header/body points',t=>{
 let maximum=0,count=0;
 for(const sample of fits){
  if(sample.frame<1222)continue;
  const h=interpolateSample(tracks.body,sample.msAfterFirst).slice(2);
  for(const name of ['header','body'])for(const[x,y,u,v]of sample.fits[name]?.points||[]){
   const k=h[6]*x+h[7]*y+1,error=Math.hypot((h[0]*x+h[1]*y+h[2])/k-u,(h[3]*x+h[4]*y+h[5])/k-v);
   maximum=Math.max(maximum,error);count++;
   assert.ok(error<2,`native828 frame${sample.frame} ${name}: ${error}px`);
  }
 }
 assert.ok(count>300);
 t.diagnostic(`${count} original Phone feature points; maximum residual ${maximum.toFixed(3)} native px`);
});

test('Phone app bar slides separately while its commands retain the measured overshoot and recovery',()=>{
 for(const sample of fits){
  if(sample.frame<1222)continue;
  assert.equal(interpolateSample(tracks.bar,sample.msAfterFirst)[7],sample.barTop-728);
 }
 for(const sample of footer){
  const bar=interpolateSample(tracks.bar,sample.msAfterFirst)[7],commands=interpolateSample(tracks.commands,sample.msAfterFirst)[7];
  assert.ok(Math.abs(bar+commands-sample.commandAbsoluteY)<.0001,`native footer frame${sample.frame}`);
 }
 assert.equal(interpolateSample(tracks.commands,194.4852)[7],-9.9);
 assert.deepEqual(interpolateSample(tracks.body,250.0415).slice(1),[1,1,0,0,0,1,0,0,0]);
 assert.equal(phoneEntrySequence[1],430.6555);
 for(const name of ['bar','commands'])assert.equal(interpolateSample(tracks[name],phoneEntrySequence[1])[7],0);
});
