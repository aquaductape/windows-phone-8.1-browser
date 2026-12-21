import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playStartFeather} from '../../src/start-feather.js';
// Frozen poses schedule no animation, but cancellation still uses the browser API.
globalThis.cancelAnimationFrame=()=>{};

const boxes={phone:[24,56,210,210],messages:[246,56,99,99],browser:[357,56,99,99],mail:[246,167,99,99],store:[357,167,99,99],people:[24,278,210,210],music:[246,278,99,99],games:[357,278,99,99],office:[246,389,99,99],onenote:[357,389,99,99],calendar:[24,500,210,210],kidcorner:[246,500,210,210],photos:[24,722,432,210]};
function fixture(custom={}){
  const tiles=Object.entries({...boxes,...custom}).map(([name,[left,top,width,height]])=>({name,style:{},matches:()=>false,classList:{contains:token=>token===`native-start-${name}`},getBoundingClientRect:()=>({left,top,width,height,right:left+width,bottom:top+height})}));
  const display={getBoundingClientRect:()=>({left:0,top:0,right:480,bottom:800})};
  const phone={getBoundingClientRect:()=>({width:480}),querySelector:()=>display};
  const root={querySelector:()=>phone,querySelectorAll:()=>tiles};
  return {root,tiles};
}
function bounds(tile){
  const m=tile.style.transform.slice(9,-1).split(',').map(Number),r=tile.getBoundingClientRect();
  const q=[[0,0],[r.width,0],[r.width,r.height],[0,r.height]].map(([x,y])=>{
    const w=m[3]*x+m[7]*y+1;
    return [r.left+(m[0]*x+m[4]*y+m[12])/w,r.top+(m[1]*x+m[5]*y+m[13])/w];
  });
  return [Math.min(...q.map(p=>p[0])),Math.min(...q.map(p=>p[1])),Math.max(...q.map(p=>p[0])),Math.max(...q.map(p=>p[1]))];
}

test('every clicked tile leaves last, including tiles formerly routed through the People fallback',()=>{
  for(const name of Object.keys(boxes)){
    const env=fixture(),preview=playStartFeather(name,{root:env.root,time:0}),time=preview.duration-50;
    preview();
    const stop=playStartFeather(name,{root:env.root,time});
    for(const tile of env.tiles)assert.equal(tile.style.opacity,tile.name===name?'1':'0',`${name} launch/${tile.name}`);
    stop();
  }
});

test('reordering and resizing a tile preserves selected-last behavior with the current DOM geometry',()=>{
  const env=fixture({phone:[246,500,99,99],music:[24,56,210,210]});
  const stop=playStartFeather('music',{root:env.root,time:510});
  assert.equal(env.tiles.find(t=>t.name==='music').style.opacity,'1');
  assert.equal(env.tiles.find(t=>t.name==='phone').style.opacity,'0');
  assert.ok(bounds(env.tiles.find(t=>t.name==='music')).every(Number.isFinite));stop();
});

test('fresh native Phone155 silhouette is reproduced within pixel-edge measurement bounds',()=>{
  // Recording05297612... frame155, original PTS1076.5435ms; touch-up681.2151ms.
  // Literal native blue-pixel bbox: x6..201 inclusive, y40..264 inclusive.
  const env=fixture(),stop=playStartFeather('music',{root:env.root,time:395.3284});
  const actual=bounds(env.tiles.find(t=>t.name==='phone'));
  for(const [i,expected]of [6,40,202,265].entries())assert.ok(Math.abs(actual[i]-expected)<3,`${actual[i]} vs ${expected}`);
  stop();
});

test('ordinary outgoing tiles never fade out and reappear during a launch',()=>{
  const env=fixture();
  const hidden=new Set();
  for(let time=0;time<=570;time+=7){
    const stop=playStartFeather('music',{root:env.root,time});
    for(const tile of env.tiles){
      if(hidden.has(tile.name))assert.equal(tile.style.opacity,'0',`${tile.name} reappeared at ${time}ms`);
      if(tile.style.opacity==='0')hidden.add(tile.name);
    }
    stop();
  }
  assert.equal(hidden.size,env.tiles.length);
});

test('return duration accounts for the actual visible diagonal after tile customization',()=>{
  const env=fixture({photos:[460,790,99,99],phone:[0,32,99,99]});
  const stop=playStartFeather('back',{root:env.root,time:0});
  assert.ok(stop.duration>550);
  assert.ok(Math.abs(stop.duration-(350+(460*22+(790-32)*25)/111))<.01);
  stop();
});

test('an empty Start surface returns its All apps affordance without a missing reference plane',()=>{
 const env=fixture();env.root.querySelectorAll=()=>[];
 const stop=playStartFeather('home',{root:env.root,time:0});assert.equal(stop.duration,40);stop();
});
