import test from 'node:test';
import assert from 'node:assert/strict';
import {flush} from 'solid-js';
import {photoShift} from '../../src/start-background.js';

test('the photo drifts up a third of the Start scroll (native samples 80->27, 160->53, 146->49, 66->22, 6->2)',()=>{
 for(const [scroll,shift] of [[0,0],[6,2],[66,22],[80,27],[146,49],[160,53],[226,75]])assert.equal(Math.round(photoShift(scroll,226)),shift,`scroll ${scroll}`);
 assert.equal(photoShift(90,226),30);
});

test('the shift is clamped to the scroll range: overscroll and spring do not move the photo further',()=>{
 assert.equal(photoShift(233,226),photoShift(226,226));assert.equal(Math.round(photoShift(233,226)),75);
 assert.equal(photoShift(900,226),226/3);
 assert.equal(photoShift(-40,226),0,'pulled down past the top');
 assert.equal(photoShift(50,0),0,'content that does not scroll');
});

test('the background is restored from localStorage as a blob URL, replaced, persisted and removed',async()=>{
 const jpeg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/';
 const store=new Map(),original=globalThis.localStorage;
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)}});
 try{
  store.set('phone.startBackground',jpeg);
  const library=await import('../../src/start-background.js?restored');
  assert.match(library.startBackground(),/^blob:/,'restored on load');
  const first=library.startBackground();
  library.setStartBackground(jpeg+'AA');flush();
  assert.match(library.startBackground(),/^blob:/);assert.notEqual(library.startBackground(),first);
  assert.equal(store.get('phone.startBackground'),jpeg+'AA','persisted as the 480x960 data URL');
  library.setStartBackground();flush();
  assert.equal(library.startBackground(),undefined);assert.equal(store.has('phone.startBackground'),false,'remove clears storage');
  library.setStartBackground('data:image/jpeg;base64,***');flush();
  assert.equal(library.startBackground(),undefined,'an unreadable value leaves no background');
 }finally{
  if(original===undefined)delete globalThis.localStorage;else Object.defineProperty(globalThis,'localStorage',{configurable:true,value:original});
 }
});

test('without localStorage nothing is restored and setting still works for the session',async()=>{
 const original=globalThis.localStorage;
 Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new Error('denied')}});
 try{
  const library=await import('../../src/start-background.js?blocked');
  assert.equal(library.startBackground(),undefined);
  library.setStartBackground('data:image/jpeg;base64,AAAA');flush();
  assert.match(library.startBackground(),/^blob:/);
 }finally{
  if(original===undefined)delete globalThis.localStorage;else Object.defineProperty(globalThis,'localStorage',{configurable:true,value:original});
 }
});
