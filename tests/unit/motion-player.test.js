import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playNativeSequence} from '../../src/motion-player.js';

function setup(reduced=false){
  const pending=new Map(),saved=new Map();let id=0,now=0,reads=0;
  const tile={style:{display:'',transition:'transform 100ms',transform:'scale(.97)',opacity:'',transformOrigin:'',willChange:''},getBoundingClientRect(){reads++;return {left:24,top:56,width:210,height:210};}};
  const display={getBoundingClientRect:()=>({left:0,top:0})};
  const phone={getBoundingClientRect:()=>({width:480}),querySelector:()=>display};
  const root={querySelector:()=>phone,querySelectorAll:selector=>selector==='.tile'?[tile]:[]};
  function replace(name,value){saved.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});}
  replace('requestAnimationFrame',fn=>{pending.set(++id,fn);return id;});
  replace('cancelAnimationFrame',id=>pending.delete(id));
  const media=new EventTarget(),listeners=new Set();media.matches=reduced;
  const add=media.addEventListener.bind(media),remove=media.removeEventListener.bind(media);
  media.addEventListener=(type,fn)=>{listeners.add(fn);add(type,fn)};
  media.removeEventListener=(type,fn)=>{listeners.delete(fn);remove(type,fn)};
  replace('matchMedia',()=>media);
  replace('performance',{now:()=>now});
  const sequence=[0,3,{tile:[[0,1,1,0,0,0,1,0,0,0],[3,0,.3,0,-60,.1,1,-10,-.0004,0]]}];
  return {root,tile,sequence,media,listeners,get reads(){return reads;},get pending(){return pending.size;},step(ms){now=ms;const tasks=[...pending.values()];pending.clear();tasks.forEach(fn=>fn(ms));},cleanup(){for(const [name,descriptor] of saved){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}}};
}

test('one timeline snapshots layout once, samples continuously, and keeps the terminal pose until cancellation',async()=>{
  const env=setup();
  try{
    const stop=playNativeSequence(env.sequence,()=>'.tile',{root:env.root});
    assert.equal(env.tile.style.transition,'none');
    assert.equal(env.reads,1);
    const initial=env.tile.style.transform;
    env.step(8.33);const first=env.tile.style.transform;
    env.step(16.67);const second=env.tile.style.transform;
    assert.notEqual(first,initial);assert.notEqual(second,first);
    env.step(100);await stop.finished;
    assert.equal(env.reads,1);assert.equal(env.pending,0);
    assert.equal(env.tile.style.opacity,'0');
    stop();assert.equal(env.tile.style.transform,'scale(.97)');assert.equal(env.tile.style.transition,'transform 100ms');
  }finally{env.cleanup();}
});

test('canceling an interrupted group settles its promise and prevents stale frame writes',async()=>{
  const env=setup();
  try{
    const stop=playNativeSequence(env.sequence,()=>'.tile',{root:env.root});
    env.step(16);stop();await stop.finished;
    const restored={...env.tile.style};env.step(1000);
    assert.deepEqual(env.tile.style,restored);assert.equal(env.pending,0);
    stop();assert.deepEqual(env.tile.style,restored);
  }finally{env.cleanup();}
});

test('reduced motion reaches the terminal state without scheduling a compositor loop',async()=>{
  const env=setup(true);
  try{
    const stop=playNativeSequence(env.sequence,()=>'.tile',{root:env.root});
    await stop.finished;assert.equal(env.pending,0);assert.equal(env.tile.style.opacity,'0');stop();
  }finally{env.cleanup();}
});

test('a live reduced-motion change finishes once and releases its frame and media listener',async()=>{
 const env=setup();
 try{
  const stop=playNativeSequence(env.sequence,()=>'.tile',{root:env.root});env.step(20);
  assert.equal(env.listeners.size,1);env.media.matches=true;env.media.dispatchEvent(new Event('change'));
  await stop.finished;assert.equal(env.pending,0);assert.equal(env.listeners.size,0);assert.equal(env.tile.style.opacity,'0');
  const final={...env.tile.style};env.step(1000);assert.deepEqual(env.tile.style,final);
  stop();assert.equal(env.tile.style.transform,'scale(.97)');assert.equal(env.listeners.size,0);
 }finally{env.cleanup()}
});

test('60Hz, 120Hz, and an interrupted display clock reach the same elapsed-time pose',()=>{
  const poses=[];
  for(const cadence of [1000/60,1000/120,83]){
    const env=setup();
    try{
      const stop=playNativeSequence(env.sequence,()=>'.tile',{root:env.root});
      for(let time=cadence;time<90;time+=cadence)env.step(time);
      env.step(90);poses.push(env.tile.style.transform);stop();
    }finally{env.cleanup();}
  }
  assert.equal(new Set(poses).size,1);
});

test('a DOM flush preserves the caller entry epoch and exposes only remaining duration',()=>{
 const delayed=setup();let delayedPose;
 try{
  delayed.step(20);const stop=playNativeSequence(delayed.sequence,()=>'.tile',{root:delayed.root,startedAt:0});
  assert.ok(Math.abs(stop.duration-80)<.001);assert.equal(delayed.tile.style.opacity,'0.8');
  delayed.step(50);delayedPose=delayed.tile.style.transform;delayed.step(100);assert.equal(delayed.pending,0);stop();
 }finally{delayed.cleanup()}
 const immediate=setup();
 try{const stop=playNativeSequence(immediate.sequence,()=>'.tile',{root:immediate.root});immediate.step(50);assert.equal(immediate.tile.style.transform,delayedPose);stop()}finally{immediate.cleanup()}
});
