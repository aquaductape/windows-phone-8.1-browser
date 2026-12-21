import test from 'node:test';
import assert from 'node:assert/strict';
import {callLog,speedDial,logCall,placeCall,addSpeedDial,removeSpeedDial,callStamp,kindWord,setCallLog} from '../../src/calls.js';
import {flush} from 'solid-js';

test('call stamps read like the native history: weekday, 12-hour time and an a/p suffix',()=>{
  assert.equal(callStamp(new Date(2026,11,11,2,17).getTime()),'Fri 2:17a');
  assert.equal(callStamp(new Date(2026,11,12,14,5).getTime()),'Sat 2:05p');
  assert.equal(callStamp(new Date(2026,11,13,0,0).getTime()),'Sun 12:00a');
  assert.equal(callStamp(new Date(2026,11,14,12,30).getTime()),'Mon 12:30p');
  assert.equal(kindWord('mobile 2'),'Mobile 2');assert.equal(kindWord(undefined),'');
});

test('every placed call gets its own route identity so a finished call is never reused',()=>{
  const opened=[];
  placeCall((name,detail)=>opened.push([name,detail]),{name:'Ada',number:'555-0100',kind:'mobile'});
  placeCall((name,detail)=>opened.push([name,detail]),{name:'Ada',number:'555-0100',kind:'mobile'});
  assert.deepEqual(opened.map(([name])=>name),['call','call']);
  assert.notEqual(opened[0][1].id,opened[1][1].id);
  assert.deepEqual({...opened[0][1],id:undefined},{name:'Ada',number:'555-0100',kind:'mobile',id:undefined});
});

test('the log keeps the newest call first and delete all empties it; speed dial ignores duplicates',()=>{
  logCall({id:'a',name:'Ada',number:'1',kind:'mobile'});logCall({id:'b',name:'Bo',number:'2'});flush();
  assert.deepEqual(callLog().map(call=>call.id),['b','a']);
  assert.equal(callLog()[0].direction,'Outgoing');
  setCallLog([]);flush();assert.equal(callLog().length,0);
  addSpeedDial({contactId:'x',name:'Ada',number:'1',kind:'mobile'});addSpeedDial({contactId:'x',name:'Ada',number:'1',kind:'mobile'});
  addSpeedDial({contactId:'x',name:'Ada',number:'2',kind:'work'});flush();
  assert.deepEqual(speedDial().map(entry=>entry.number),['1','2']);
  removeSpeedDial(speedDial()[0]);flush();assert.deepEqual(speedDial().map(entry=>entry.number),['2']);
});
