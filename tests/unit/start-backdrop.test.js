import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {playStartBackdrop} from '../../src/start-backdrop.js';
import rows from '../../src/start-backdrop-data.js';
import {interpolateSample} from '../../src/motion-math.js';

function setup(reduced=false){
 const globals=new Map(),frames=new Map();let next=0,now=0;
 const native={style:{background:'rgb(0, 0, 0)'}};
 const start={style:{background:'',zIndex:''},querySelector:()=>native};
 const indicator={style:{opacity:'.5'}};
 const apps={style:{left:'100%',zIndex:'',pointerEvents:'',transition:'',transform:'',opacity:'',transformOrigin:'',willChange:'',display:''},inert:true,scrollTop:2110,aria:'true',getAttribute(){return this.aria},setAttribute(_,value){this.aria=value},removeAttribute(){this.aria=null},querySelector:()=>indicator,getBoundingClientRect(){return{left:0,top:32,width:480,height:768}}};
 const phone={querySelector:()=>({getBoundingClientRect:()=>({left:0,top:0})}),getBoundingClientRect:()=>({width:480})};
 const root={querySelector:selector=>({'.home-pane-apps':apps,'.home-pane-start':start,'.phone':phone})[selector],querySelectorAll:()=>[apps]};
 for(const[name,value]of Object.entries({performance:{now:()=>now},matchMedia:()=>({matches:reduced}),requestAnimationFrame:fn=>{frames.set(++next,fn);return next},cancelAnimationFrame:id=>frames.delete(id)})){
  globals.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
 }
 const before={apps:{...apps.style},start:{...start.style},native:{...native.style},indicator:{...indicator.style}};
 return{root,apps,start,native,indicator,before,get pending(){return frames.size},tick(t){now=t;const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn(t))},cleanup(){for(const[name,descriptor]of globals){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name]}}};
}
function restored(env){
 for(const name of ['apps','start','native','indicator'])assert.deepEqual(env[name].style,env.before[name]);
 assert.equal(env.apps.scrollTop,2110);assert.equal(env.apps.inert,true);assert.equal(env.apps.aria,'true');assert.equal(env.pending,0);
}
test('backdrop uses the existing inert Apps pane and restores every owned style and saved scroll at finish',async()=>{
 const env=setup();try{
  const stop=playStartBackdrop(env.root);assert.equal(stop.duration,335);assert.equal(env.apps.style.left,'0px');assert.equal(env.apps.scrollTop,0);assert.equal(env.start.style.background,'transparent');assert.equal(env.native.style.background,'transparent');assert.equal(env.apps.inert,true);assert.equal(env.apps.aria,'true');
  env.tick(335);await stop.finished;restored(env);stop();restored(env);
 }finally{env.cleanup()}
});
test('a replacement cancels old frames before capturing its own styles; navigation cancellation cannot restore stale state',async()=>{
 const env=setup();try{
  const old=playStartBackdrop(env.root);env.tick(80);const current=playStartBackdrop(env.root,{frame:270.8686});await old.finished;
  assert.equal(env.apps.style.left,'0px');assert.equal(env.apps.scrollTop,0);old();assert.equal(env.apps.style.left,'0px');current();await current.finished;restored(env);env.tick(2000);restored(env);
 }finally{env.cleanup()}
});
test('the entry epoch consumes DOM-flush time, while a frozen inspection persists until explicit cancellation',async()=>{
 const env=setup();try{
  env.tick(50);const stop=playStartBackdrop(env.root,{startedAt:0,frame:298.6387});assert.equal(stop.duration,285);assert.equal(env.pending,0);assert.match(env.apps.style.transform,/matrix3d/);stop();await stop.finished;restored(env);
 }finally{env.cleanup()}
});
test('reduced motion leaves the existing Home panes untouched',async()=>{
 const env=setup(true);try{const stop=playStartBackdrop(env.root);assert.equal(stop.duration,0);await stop.finished;restored(env)}finally{env.cleanup()}
});

test('Games Back uses its observed faint translated plane and the same restoring owner',async()=>{
 const env=setup();try{
  const stop=playStartBackdrop(env.root,{mode:'games-back'});assert.equal(stop.duration,201.4346);
  assert.equal(env.apps.style.opacity,'0');env.tick(173.6184);assert.equal(env.apps.style.opacity,'0.10614');
  assert.match(env.apps.style.transform,/437\.5/);env.tick(187.5408);assert.equal(env.apps.style.opacity,'0.24367');
  env.tick(201.4346);await stop.finished;restored(env);
 }finally{env.cleanup()}
});
test('the early plane retains independently measured native62px app rectangle corners',()=>{
 const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-backdrop-audit/independent-geometry.json',import.meta.url)));
 for(const sample of source.rectangles.filter(s=>s.step===6)){
  const row=interpolateSample(rows,sample.afterUpMs-source.calibrationEpochMs),[,,a,b,c,d,e,f,g,h]=row;
  for(let i=0;i<4;i++){
   const[x,y]=sample.alarmTemplateQuad[i],den=g*x+h*y+1,actual=[(a*x+b*y+c)/den,(d*x+e*y+f)/den];
   for(let axis=0;axis<2;axis++)assert.ok(Math.abs(actual[axis]-sample.alarmNativeQuad[i][axis])<1.2,`native${sample.frame} corner${i}.${axis}`);
  }
 }
});
