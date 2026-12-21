import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {phoneSuspendSequence,phoneSuspendTiming,playPhoneSuspendExit} from '../../src/phone-suspend-motion.js';
import {interpolateSample} from '../../src/motion-math.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-phone-suspend.json',import.meta.url)));
const point=(r,x,y)=>[(r[2]*x+r[3]*y+r[4])/(r[8]*x+r[9]*y+1),(r[5]*x+r[6]*y+r[7])/(r[8]*x+r[9]*y+1)];

test('Phone suspend shares one native header/body plane while its footer translates independently',()=>{
 for(const sample of source.headerBody.filter(r=>r.headerInliers>20)){
  const row=interpolateSample(phoneSuspendSequence[2].body,sample.afterUpMs),h=sample.headerH;
  for(const[x,y]of[[24,56],[420,140],[24,205],[420,350]]){
   const expected=[(h[0][0]*x+h[0][1]*y+h[0][2])/(h[2][0]*x+1),(h[1][0]*x+h[1][1]*y+h[1][2])/(h[2][0]*x+1)];
   assert.ok(Math.hypot(...point(row,x,y).map((v,i)=>v-expected[i]))<.01);
  }
 }
 for(const sample of source.samples.filter(s=>s.afterUpMs>=0)){
  const bar=interpolateSample(phoneSuspendSequence[2].bar,sample.afterUpMs);
  if(sample.footerTop!==null)assert.equal(728+bar[7],sample.footerTop);
 }
});

test('Phone final fade retains its outgoing plane without reversing toward the resting page',()=>{
 const body=phoneSuspendSequence[2].body,last=body.at(-1),visible=body.at(-2);
 assert.equal(last[1],0);assert.equal(visible[1],1);assert.deepEqual(last.slice(2),visible.slice(2));
 for(const time of [186,187,188])assert.deepEqual(interpolateSample(body,time).slice(2),visible.slice(2));
});

test('Phone command buttons retain their measured gray fade and relative motion rather than disappearing at onset',()=>{
 for(const sample of source.footerCorrelation.filter(s=>s.frame>=1167&&s.frame<=1178)){
  const row=interpolateSample(phoneSuspendSequence[2].commands,sample.afterUpMs),bar=interpolateSample(phoneSuspendSequence[2].bar,sample.afterUpMs);
  assert.ok(Math.abs(row[1]-sample.commandAlpha)<.00001);assert.ok(Math.abs(row[7]+bar[7]-sample.commandGlobalY)<.001);
  assert.ok(row[1]>0&&row[1]<1);assert.ok(row[7]<0);
 }
 assert.equal(phoneSuspendTiming.entry,source.entryEpochMs);
 assert.equal(interpolateSample(phoneSuspendSequence[2].body,source.onsetInterval[0])[2],1);
 assert.equal(interpolateSample(phoneSuspendSequence[2].body,source.emptyInterval[0])[1],1);
 assert.equal(interpolateSample(phoneSuspendSequence[2].body,source.emptyInterval[1])[1],0);
});

function environment(reduced=false){
 let now=0,id=0;const pending=new Map(),saved=new Map(),media=new EventTarget(),listeners=new Set();media.matches=reduced;
 media.addEventListener=(...a)=>{listeners.add(a[1]);EventTarget.prototype.addEventListener.call(media,...a)};media.removeEventListener=(...a)=>{listeners.delete(a[1]);EventTarget.prototype.removeEventListener.call(media,...a)};
 const element=(y,height)=>({style:{display:'',transition:'',transform:'scale(.99)',opacity:'.9',transformOrigin:'50% 0',willChange:'',overflow:'clip'},getBoundingClientRect:()=>({left:0,top:y,width:480,height})});
 const header=element(32,130),body=element(194,180),footer=element(728,72),commands=element(740,48),elements=[header,body,footer,commands];
 const display={getBoundingClientRect:()=>({left:0,top:0})},phone={getBoundingClientRect:()=>({width:480}),querySelector:()=>display};
 const root={querySelector:s=>s==='.native-phone>footer'?footer:phone,querySelectorAll:s=>s.includes('header')?[header,body]:s.endsWith('footer>div')?[commands]:[footer]};
 for(const[name,value]of Object.entries({performance:{now:()=>now},matchMedia:()=>media,requestAnimationFrame:fn=>{pending.set(++id,fn);return id},cancelAnimationFrame:key=>pending.delete(key)})){saved.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true})}
 return{root,header,footer,elements,pending,media,get listeners(){return listeners.size},step(ms){now=ms;const work=[...pending.values()];pending.clear();work.forEach(fn=>fn(ms))},cleanup(){for(const[name,descriptor]of saved){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name]}}};
}

for(const mode of ['cancel','reduce-at-start','reduce-during'])test(`Phone clipping and playback ownership restore cleanly after ${mode}`,async()=>{
 const env=environment(mode==='reduce-at-start');
 try{
  const original=env.elements.map(el=>({...el.style})),stop=playPhoneSuspendExit(env.root);assert.equal(env.footer.style.overflow,'hidden');
  if(mode!=='reduce-at-start')env.step(130);
  if(mode==='reduce-during'){env.media.matches=true;env.media.dispatchEvent(new Event('change'))}
  if(mode!=='cancel'){await stop.finished;assert.equal(env.header.style.opacity,'0');assert.equal(env.pending.size,0)}
  stop();await stop.finished;env.step(1000);assert.deepEqual(env.elements.map(el=>({...el.style})),original);assert.equal(env.pending.size,0);assert.equal(env.listeners,0);stop();
 }finally{env.cleanup()}
});
