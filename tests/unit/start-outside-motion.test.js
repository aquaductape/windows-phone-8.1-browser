import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {outsideExitPose,outsideExitDuration,outsideSelectedRect,playStartOutsideExit} from '../../src/start-outside-motion.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/outside-dismiss-profile.json',import.meta.url)));
const from={x:35.1,y:79.9,width:210,height:210},to={x:24,y:56,width:210,height:210};

test('outside exit retains independent native Calendar growth/alpha and bright Phone shrink/regrow',()=>{
 assert.equal(outsideExitDuration,source.durationAfterCutMs);
 for(const sample of source.samples){
  const pose=outsideExitPose(sample.elapsedAfterCutMs),[,p,a]=pose,g=.9+.1*p,b=25/27+(2/27)*p;
  const width=210*g*b,x=240+(24-240)*g+105*(1-b)*g,y=pose[6];
  const expected=sample.calendarBounds;
  for(const[actual,want]of [[x,expected[0]],[y,expected[1]],[width,expected[2]],[width,expected[3]]])assert.ok(Math.abs(actual-want)<2,`frame${sample.frame}: ${actual}, source${want}`);
  assert.ok(Math.abs((.6+.4*a)*255-sample.calendarRGB[2])<1.1);
  const phone=outsideSelectedRect(from,to,pose);
  phone.forEach((value,i)=>assert.ok(Math.abs(value-sample.phoneOpaqueBounds[i])<1.6,`Phone${sample.frame}.${i}: ${value}, source${sample.phoneOpaqueBounds[i]}`));
 }
 assert.deepEqual(outsideSelectedRect(from,to,outsideExitPose(0)),[35.1,79.9,210,210]);
 assert.deepEqual(outsideSelectedRect(from,to,outsideExitPose(1000)),[24,56,210,210]);
 assert.ok(outsideSelectedRect(from,to,outsideExitPose(49.7737))[2]<206);
});

test('outside animation cancellation owns every layer and reduced-motion listener',()=>{
 const originalMedia=Object.getOwnPropertyDescriptor(globalThis,'matchMedia'),originalStyle=Object.getOwnPropertyDescriptor(globalThis,'getComputedStyle');
 const media=new EventTarget();media.matches=false;let adds=0,removes=0;
 media.addEventListener=(...args)=>{adds++;EventTarget.prototype.addEventListener.call(media,...args)};media.removeEventListener=(...args)=>{removes++;EventTarget.prototype.removeEventListener.call(media,...args)};
 Object.defineProperty(globalThis,'matchMedia',{configurable:true,value:()=>media});Object.defineProperty(globalThis,'getComputedStyle',{configurable:true,value:()=>({transformOrigin:'216px 344px'})});
 const animations=[],element=rect=>({style:{transformOrigin:'0 50%'},getBoundingClientRect:()=>rect,animate(keyframes,options){const animation={keyframes,options,finished:new Promise(()=>{}),cancel(){this.canceled=true},pause(){this.paused=true}};animations.push(animation);return animation}});
 try{
  assert.doesNotThrow(()=>playStartOutsideExit([]));
  const grid=element({left:24,top:56}),selected=element(to),background=element({});grid.closest=()=>({clientWidth:480});
  const player=playStartOutsideExit([[grid,.9,1,0,0],[selected,10/9,1,0,0],[background,25/27,.6,8,-4]],{grid,selected,from,frame:49.7737});
  assert.equal(animations.length,3);assert.equal(adds,1);assert.ok(animations.every(a=>a.paused));
  assert.ok(animations[1].keyframes.some(row=>row.transform.startsWith('matrix(')));
  assert.ok(animations[2].keyframes.every(row=>row.translate==='0 0'),'idle translation disappears at the outside cut');
  media.matches=true;media.dispatchEvent(new Event('change'));player.cancel();assert.equal(removes,1);assert.ok(animations.every(a=>a.canceled));assert.equal(background.style.transformOrigin,'0 50%');assert.equal(selected.style.transformOrigin,'0 50%');
 }finally{if(originalMedia)Object.defineProperty(globalThis,'matchMedia',originalMedia);else delete globalThis.matchMedia;if(originalStyle)Object.defineProperty(globalThis,'getComputedStyle',originalStyle);else delete globalThis.getComputedStyle}
});
