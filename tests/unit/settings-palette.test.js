import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {paletteBandPose,playSettingsPalette} from '../../src/settings-palette-motion.js';
import {paletteDurations} from '../../src/settings-palette-data.js';

const native=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-palette-audit/independent-quads.json',import.meta.url)));
const project=(pose,x,y)=>{const[,,a,b,c,d,e,f,g,h]=pose,w=g*x+h*y+1;return[(a*x+b*y+c)/w,(d*x+e*y+f)/w]};

test('six-band projection matches independently extracted original native color quadrilaterals',()=>{
 for(const sample of native.samples){
  const pose=paletteBandPose(sample.bandIndex,sample.elapsedAfterContactReleaseMs,sample.scenarioStep===5);
  sample.sourcePixelCenters.forEach(([x,y],index)=>{
   const actual=project(pose,x,y-sample.bandIndex*144),expected=sample.measuredQuadPixelCenters[index];
   assert.ok(Math.hypot(actual[0]-expected[0],actual[1]-expected[1])<1.7,`Native frame${sample.frameIndex}, band${sample.bandIndex}, corner${index}`);
  });
 }
});

test('palette endpoints preserve five144px bands plus the measured80px bottom band',()=>{
 for(let band=0;band<6;band++){
  const height=band===5?80:144,pose=paletteBandPose(band,paletteDurations.entry);
  assert.equal(pose[1],1);
  for(const[x,y]of[[0,0],[480,height]])assert.deepEqual(project(pose,x,y),[x,band*144+y]);
  assert.equal(paletteBandPose(band,paletteDurations.exit,true)[1],0);
 }
});

function environment(reduced=false){
 const saved=new Map(),pending=new Map();let next=0;
 const replace=(name,value)=>{saved.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true})};
 class Element{
  style={display:'',transition:'',transform:'',opacity:'',transformOrigin:'',willChange:'',background:'',zIndex:''};dataset={};children=[];
  setAttribute(){}removeAttribute(){}cloneNode(){return new Element()}
  append(child){child.parent=this;this.children.push(child)}
  remove(){this.parent.children=this.parent.children.filter(el=>el!==this)}
  closest(selector){return selector==='.display'?display:selector==='.phone'?phone:null}
  querySelector(selector){return selector===':scope>.status-bar'?tray:null}
  querySelectorAll(selector){if(selector==='[id]')return[];const id=selector.match(/data-palette-band="(\d)"/)?.[1];return this.children.filter(el=>el.dataset.paletteBand===id)}
  getBoundingClientRect(){return{left:0,top:parseFloat(this.style.top)||0,width:480,height:parseFloat(this.style.height)||800}}
 }
 const display=new Element(),tray=new Element(),phone={clientWidth:480,querySelector:()=>display,getBoundingClientRect:()=>({width:480})},picker=new Element();
 picker.style.opacity='.8';tray.style.background='black';tray.style.zIndex='4';picker.getBoundingClientRect=()=>({left:0,top:32,width:480,height:768});
 replace('document',{createElement:()=>new Element(),querySelector:()=>phone});
 replace('requestAnimationFrame',fn=>{pending.set(++next,fn);return next});replace('cancelAnimationFrame',id=>pending.delete(id));
 replace('matchMedia',()=>({matches:reduced}));replace('getComputedStyle',()=>({fontFamily:'Segoe WP'}));replace('performance',{now:()=>0});
 return{display,tray,picker,pending,cleanup(){for(const[name,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name]}}};
}

test('interrupting a palette removes copies, restores live styles and cancels stale frame writes',async()=>{
 const env=environment();try{
  const stop=playSettingsPalette(env.picker),host=env.display.children[0],bands=host.children;
  assert.equal(bands.length,6);assert.equal(env.picker.style.opacity,'0');assert.equal(env.tray.style.background,'transparent');assert.equal(env.tray.style.zIndex,'31');
  const late=[...env.pending.values()];stop();await stop.finished;
  assert.equal(env.display.children.length,0);assert.equal(env.pending.size,0);assert.equal(env.picker.style.opacity,'.8');assert.equal(env.tray.style.background,'black');assert.equal(env.tray.style.zIndex,'4');
  const restored=bands.map(b=>({...b.style}));late.forEach(fn=>fn(1000));stop();assert.deepEqual(bands.map(b=>b.style),restored);
 }finally{env.cleanup()}
});

test('reduced motion leaves the semantic palette intact without copies or compositor callbacks',async()=>{
 const env=environment(true);try{const stop=playSettingsPalette(env.picker);await stop.finished;assert.equal(stop.duration,0);assert.equal(env.display.children.length,0);assert.equal(env.pending.size,0);assert.equal(env.picker.style.opacity,'.8')}finally{env.cleanup()}
});
