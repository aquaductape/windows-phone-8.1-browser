import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {contextEntry,contextExit,playAppContext} from '../../src/app-context-motion.js';
test('context withdrawal and unfolding use original native pixel heights, alpha and PTS',()=>{
 const observed=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/app-context-measurements.json',import.meta.url),'utf8')),rows=observed.rows.slice(1,17);
 assert.equal(contextEntry.length,rows.length);
 for(let i=0;i<rows.length;i++){
  const [time,alpha,menu]=contextEntry[i];
  assert.ok(Math.abs(time-(rows[i].time_ms-rows[0].time_ms))<.02);
  assert.ok(Math.abs(alpha*255-rows[i].people_rgb[2])<.001);
  assert.ok(Math.abs(menu*112-rows[i].menu_height)<.001);
 }
 assert.deepEqual(contextEntry.at(-1),[520.93,.6,1]);
});
test('Back hides the menu first and uses a separately measured accelerating backdrop return',()=>{
 const observed=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/app-context-exit-measurements.json',import.meta.url),'utf8')),rows=observed.exit_rows;
 assert.equal(contextExit.length,rows.length);
 for(let i=0;i<rows.length;i++){
  const[time,left]=contextExit[i],row=rows[i];
  assert.ok(Math.abs(time-row.time_ms+observed.first_menu_hidden_ms)<.02);
  assert.equal(row.menu_height,0);
  assert.ok(Math.abs((1-.4*left)*255-row.background_rgb[2])<.001);
 }
 const affine=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/app-context-affine.json',import.meta.url),'utf8'));
 assert.ok(affine.inliers>100&&affine.median_residual<.3);
 assert.ok(Math.abs(affine.scale-.95)<.0002);
});

function harness(){
 const saved={matchMedia:globalThis.matchMedia,getComputedStyle:globalThis.getComputedStyle},listeners=new Set(),animations=[];
 const media={matches:false,addEventListener(_type,fn){listeners.add(fn)},removeEventListener(_type,fn){listeners.delete(fn)}};
 globalThis.matchMedia=()=>media;globalThis.getComputedStyle=element=>element.computed;
 const element=computed=>({style:{},computed,animate(frames,options){let resolve;const finished=new Promise(done=>{resolve=done}),animation={frames,options,finished,canceled:false,cancel(){this.canceled=true},finish:resolve};animations.push(animation);return animation}});
 const surface=element({transform:'matrix(0.975, 0, 0, 0.975, 0, 0)',opacity:'.8'}),menu=element({transform:'none',opacity:'1'});
 return{surface,menu,media,listeners,animations,restore(){Object.assign(globalThis,saved)}};
}
test('Back during partial entry snapshots the current pose, hides the menu and completes once',async()=>{
 const h=harness();try{
  let completions=0;const motion=playAppContext(h.surface,h.menu);
  assert.equal(h.animations[0].frames.at(-1).transform,'scale(0.95)');
  motion.close(()=>completions++);const closing=h.animations.at(-1);
  assert.ok(h.animations[0].canceled&&h.animations[1].canceled);
  assert.equal(h.menu.style.visibility,'hidden');
  assert.equal(closing.frames[0].transform,'scale(0.975)');assert.equal(closing.frames[0].opacity,.8);
  assert.deepEqual(closing.frames.at(-1),{offset:1,transform:'scale(1)',opacity:1});
  motion.close(()=>completions++);assert.equal(h.animations.length,3);
  closing.finish();await Promise.resolve();assert.equal(completions,1);
  h.media.matches=true;h.listeners.forEach(fn=>fn());assert.equal(completions,1);
  motion();assert.equal(h.listeners.size,0);
 }finally{h.restore()}
});
test('navigation cancels even an already queued context-close completion',async()=>{
 const h=harness();try{
  let completions=0;const motion=playAppContext(h.surface,h.menu);motion.close(()=>completions++);
  h.animations.at(-1).finish();motion();await Promise.resolve();assert.equal(completions,0);
  assert.ok(h.animations.every(animation=>animation.canceled));assert.equal(h.listeners.size,0);
 }finally{h.restore()}
});
