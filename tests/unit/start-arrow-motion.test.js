import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {arrowOutside,playStartArrowExit} from '../../src/start-arrow-motion.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-all-apps.json',import.meta.url)));
test('outside arrow cut and global plane retain independent native mask bounds',()=>{
 assert.ok(source.outsideCutBoundsAfterUpMs[0]<56.54+arrowOutside[2][0]&&56.54+arrowOutside[2][0]<source.outsideCutBoundsAfterUpMs[1]);
 const rest=source.samples.find(row=>row.frame===5229).bounds,center=[240,400,240,400];
 for(const sample of source.outside.filter(row=>row.bounds)){
  const pose=arrowOutside.find(row=>Math.abs(row[0]-(sample.afterUpMs-56.54))<.001);assert.ok(pose,`source${sample.frame} original elapsed`);
  rest.forEach((edge,i)=>assert.ok(Math.abs(center[i]+(edge-center[i])*pose[1]-sample.bounds[i])<=1,`source${sample.frame} edge${i}`));
 }
});
test('arrow owns its global origin, cancellation and live reduced-motion listener',()=>{
 const original=globalThis.matchMedia,listeners=new Set(),media={matches:false,addEventListener(_,fn){listeners.add(fn)},removeEventListener(_,fn){listeners.delete(fn)}};globalThis.matchMedia=()=>media;
 try{
  let effect;const arrow={style:{transformOrigin:'11px 22px'},getBoundingClientRect:()=>({left:426,top:692}),animate(poses,timing){return effect={poses,timing,currentTime:0,finished:new Promise(()=>{}),pause(){},cancel(){this.canceled=true}}}},display={getBoundingClientRect:()=>({left:0,top:0,width:480,height:800})};
  const player=playStartArrowExit(arrow,display,{outside:true,frame:20});assert.equal(arrow.style.transformOrigin,'-186px -292px');assert.equal(effect.currentTime,20);assert.equal(listeners.size,1);
  media.matches=true;for(const listener of [...listeners])listener();assert.equal(effect.canceled,true);assert.equal(arrow.style.transformOrigin,'11px 22px');assert.equal(listeners.size,0);player.cancel();assert.equal(arrow.style.transformOrigin,'11px 22px');
 }finally{globalThis.matchMedia=original}
});
