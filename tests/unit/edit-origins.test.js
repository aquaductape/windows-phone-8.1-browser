import test from 'node:test';
import assert from 'node:assert/strict';
import {ownEditOrigins} from '../../src/edit-origins.js';
import {playStartEditExit,editExit} from '../../src/start-edit-motion.js';

test('edit origins center the native shrink without losing the feather origin on cleanup',()=>{
 const tile={style:{transformOrigin:'0px 105px',transform:'rotate(2deg)'}},restore=ownEditOrigins([tile]);
 assert.equal(tile.style.transformOrigin,'center');
 // Source canonical Calendar has x53,y497,width175 (0b6407), not left-anchored45.6.
 const grid=.9,tileScale=25/27;
 assert.ok(Math.abs(240+(24-240)*grid+105*(1-tileScale)*grid-53)<.5);
 assert.ok(Math.abs(400+(500-400)*grid+105*(1-tileScale)*grid-497)<.01);
 restore();assert.equal(tile.style.transformOrigin,'0px 105px');assert.equal(tile.style.transform,'rotate(2deg)');
 tile.style.transformOrigin='50% 0';restore();assert.equal(tile.style.transformOrigin,'50% 0','stale cleanup runs only once');
});

test('Back owns only non-grid origins and restores them on both completion and cancellation',async()=>{
 function fixture(){
  const animations=[],resolves=[],element=origin=>({style:{transformOrigin:origin},animate(keyframes,options){const animation={keyframes,options,cancels:0,finished:new Promise(resolve=>resolves.push(resolve)),cancel(){this.cancels++}};animations.push(animation);return animation}});
  const grid=element('216px 344px'),tile=element('0px 105px');
  return{grid,tile,animations,resolves,player:playStartEditExit([[grid,.9,1,0,0],[tile,25/27,.6,4,-3]],grid)};
 }
 const a=fixture();assert.equal(a.grid.style.transformOrigin,'216px 344px');assert.equal(a.tile.style.transformOrigin,'center');
 for(const animation of a.animations){assert.equal(animation.options.duration,243.09);assert.equal(animation.keyframes.length,editExit.length)}
 a.player.cancel();assert.equal(a.tile.style.transformOrigin,'0px 105px');a.tile.style.transformOrigin='50% 0';
 a.resolves.forEach(fn=>fn());await new Promise(resolve=>setImmediate(resolve));assert.equal(a.tile.style.transformOrigin,'50% 0');assert.ok(a.animations.every(x=>x.cancels===1));
 const b=fixture();b.resolves.forEach(fn=>fn());await new Promise(resolve=>setImmediate(resolve));assert.equal(b.tile.style.transformOrigin,'0px 105px');assert.ok(b.animations.every(x=>x.cancels===1));
});
