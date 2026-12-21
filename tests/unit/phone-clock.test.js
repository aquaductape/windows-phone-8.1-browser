import test from 'node:test';
import assert from 'node:assert/strict';
import {formatPhoneTime,createMinuteClock} from '../../src/demo-date.js';

test('the native clock uses local 12-hour hours and padded minutes',()=>{
 for(const[hour,minute,expected]of[[0,0,'12:00'],[0,7,'12:07'],[9,59,'9:59'],[12,0,'12:00'],[13,4,'1:04'],[23,59,'11:59']])
  assert.equal(formatPhoneTime(new Date(2026,11,10,hour,minute)),expected);
});

function host(initial=new Date(2026,11,10,12,59,45).getTime()){
 let now=initial,next=0;
 const timers=new Map(),listeners=new Set(),published=[];
 const clock={Date:{now:()=>now},setTimeout(fn,delay){timers.set(++next,{fn,delay});return next},clearTimeout(id){timers.delete(id)},document:{addEventListener(type,fn){assert.equal(type,'visibilitychange');listeners.add(fn)},removeEventListener(type,fn){assert.equal(type,'visibilitychange');listeners.delete(fn)}}};
 return{timers,listeners,published,retain:createMinuteClock(value=>published.push(value),clock),setTime(value){now=value},fire(){const[id,{fn}]=[...timers][0];timers.delete(id);fn()},visible(){for(const fn of listeners)fn()}};
}
test('retained app trays share one aligned timer, with final-owner cleanup and no stale callbacks',()=>{
 const h=host(),releaseFirst=h.retain(),releaseLast=h.retain();
 assert.deepEqual(h.published,['12:59']);assert.equal(h.listeners.size,1);assert.equal(h.timers.size,1);
 assert.equal([...h.timers.values()][0].delay,15000);
 h.setTime(new Date(2026,11,10,13,0,0).getTime());h.fire();
 assert.deepEqual(h.published,['12:59','1:00']);assert.equal(h.timers.size,1);assert.equal([...h.timers.values()][0].delay,60000);
 releaseFirst();releaseFirst();assert.equal(h.timers.size,1);assert.equal(h.listeners.size,1);
 const stale=[...h.timers.values()][0].fn;
 releaseLast();releaseLast();assert.equal(h.timers.size,0);assert.equal(h.listeners.size,0);
 stale();assert.equal(h.timers.size,0);assert.deepEqual(h.published,['12:59','1:00']);
 const releaseAgain=h.retain();assert.equal(h.timers.size,1);assert.equal(h.listeners.size,1);releaseAgain();
});
test('returning from background resynchronizes immediately and invalidates the old minute callback',()=>{
 const h=host(),release=h.retain(),stale=[...h.timers.values()][0].fn;
 h.setTime(new Date(2026,11,10,17,3,12).getTime());h.visible();
 assert.deepEqual(h.published,['12:59','5:03']);assert.equal(h.timers.size,1);assert.equal([...h.timers.values()][0].delay,48000);
 stale();assert.equal(h.timers.size,1);assert.deepEqual(h.published,['12:59','5:03']);release();
});
