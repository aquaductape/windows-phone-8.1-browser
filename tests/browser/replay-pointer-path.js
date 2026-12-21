import {performance} from 'node:perf_hooks';
import {scheduleAbsolute} from '../replay/scheduler.js';
const inputSessions=new WeakMap();

// Dispatch every original browserReplay point as a real Chromium mouse event.
// Absolute deadlines keep RPC completion from lengthening the recorded path.
// The final original point is mouse-up, never an extra mouse-move.
export async function replayPointerPath(page, points, {clock=()=>performance.now(),sleep,wallClock=Date.now}={}) {
  // A contact sequence is one pointer source, as in the full recording runner.
  if(!inputSessions.has(page))inputSessions.set(page,page.context().newCDPSession(page));
  const client=await inputSessions.get(page),[first,...rest]=points,last=rest.pop();
  // Cursor setup is outside the contact interval. In particular the native
  // 1003ms hold must not lose its3ms margin to an awaited setup RPC.
  await client.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:first[1],y:first[2],button:'none',buttons:0,pointerType:'mouse'});
  const epoch=wallClock(),started=clock(),late=[],pending=[],errors=[];
  // Retain the pressed button for movement, like Playwright's own Mouse. A
  // conflicting button:none/buttons:1 packet can implicitly drop capture.
  const send=(type,p)=>client.send('Input.dispatchMouseEvent',{type,x:p[1],y:p[2],button:'left',buttons:type==='mouseReleased'?0:1,clickCount:type==='mouseMoved'?0:1,pointerType:'mouse',timestamp:(epoch+p[0])/1000});
  const events=[['mousePressed',first],...rest.map(p=>['mouseMoved',p]),['mouseReleased',last]]
    .map(([type,point])=>({type,point,atMs:point[0]}));
  // One ordered drain handles late wakes and equal deadlines. Independent
  // per-packet timers can otherwise let release overtake a preceding move.
  await scheduleAbsolute(events,{origin:started,clock,sleep,dispatch({type,point,atMs},now){
    if(type!=='mousePressed')late.push(Math.max(0,now-atMs));
    pending.push(send(type,point).catch(error=>{errors.push(error)}));
  }});
  await Promise.all(pending);
  if(errors.length)throw errors[0];
  return Math.max(0,...late);
}
