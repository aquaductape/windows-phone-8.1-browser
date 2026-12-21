import test from 'node:test';
import assert from 'node:assert/strict';
import {replayPointerPath} from '../browser/replay-pointer-path.js';

test('recorded drag packets preserve button ownership, all points and contact duration',async()=>{
 const calls=[];let sessions=0;
 const client={async send(method,params){calls.push({method,...params})}};
 const page={context(){return{async newCDPSession(){sessions++;return client}}}};
 const points=[[0,40,80],[3.5,41,81],[6.5,43,84],[9,44,85]];
 await replayPointerPath(page,points);
 assert.deepEqual(calls.map(({type,x,y,button,buttons})=>[type,x,y,button,buttons]),[
  ['mouseMoved',40,80,'none',0],['mousePressed',40,80,'left',1],
  ['mouseMoved',41,81,'left',1],['mouseMoved',43,84,'left',1],['mouseReleased',44,85,'left',0]
 ]);
 assert.ok(Math.abs((calls.at(-1).timestamp-calls[1].timestamp)*1000-9)<.001);
 await replayPointerPath(page,[[0,1,2],[1,1,2]]);assert.equal(sessions,1);
});

test('a late wake drains equal-deadline moves before release while every CDP acknowledgement remains pending',async()=>{
 let time=0,firstWake=true;const calls=[],acknowledge=[];
 const client={send(method,params){
  calls.push({...params,issuedAt:time});
  if(params.button==='none'){time+=25;return Promise.resolve()}
  return new Promise(resolve=>acknowledge.push(resolve));
 }};
 const page={context:()=>({newCDPSession:async()=>client})};
 const points=[[0,40,80],[3.5,41,81],[6.5,43,84],[6.5,43,84],[9,44,85]],original=structuredClone(points);
 const running=replayPointerPath(page,points,{clock:()=>time,wallClock:()=>1700000000000+time,
  sleep:async milliseconds=>{time+=milliseconds+(firstWake?50:0);firstWake=false}});
 // The cursor setup RPC is awaited outside the contact, but no contact packet
 // may await an earlier packet's acknowledgement or reschedule its timestamp.
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls.map(({type,x,y})=>[type,x,y]),[
  ['mouseMoved',40,80],['mousePressed',40,80],['mouseMoved',41,81],
  ['mouseMoved',43,84],['mouseMoved',43,84],['mouseReleased',44,85]
 ]);
 assert.deepEqual(calls.slice(1).map(c=>c.issuedAt),[25,78.5,78.5,78.5,78.5]);
 assert.deepEqual(calls.slice(1).map(c=>c.timestamp),points.map(p=>(1700000000025+p[0])/1000));
 assert.equal(acknowledge.length,points.length);acknowledge.forEach(resolve=>resolve());
 assert.equal(await running,50);assert.deepEqual(points,original);
});
