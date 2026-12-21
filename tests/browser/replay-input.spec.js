import {test,expect} from './phone.js';
import {recordedMouseEvent} from '../replay/input.js';

test('captured pointer coordinates remain unclamped beyond both viewport edges',async({page})=>{
 await page.setViewportSize({width:608,height:884});
 await page.setContent(`<style>body{margin:0}#surface{width:480px;height:800px;margin-left:64px}</style><div id="surface"></div>`);
 await page.evaluate(()=>{
  window.received=[];
  document.querySelector('#surface').addEventListener('pointerdown',event=>event.currentTarget.setPointerCapture(event.pointerId));
  for(const type of ['pointerdown','pointermove','pointerup'])window.addEventListener(type,event=>window.received.push({type,x:event.clientX,y:event.clientY}),true);
 });
 const cdp=await page.context().newCDPSession(page);
 try{
  for(const [type,x,y]of [['mousePressed',200,424],['mouseMoved',200,450],['mouseMoved',654,935],['mouseReleased',654,935]])
   await cdp.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,pointerType:'mouse'});
  expect(await page.evaluate(()=>window.received)).toEqual([
   {type:'pointerdown',x:200,y:424},{type:'pointermove',x:200,y:450},{type:'pointermove',x:654,y:935},{type:'pointerup',x:654,y:935}
  ]);
  expect(await page.evaluate(()=>innerHeight)).toBe(884);
 }finally{await cdp.detach()}
});

test('queued CDP input preserves the recorded1003.2004ms event span despite handler delivery delay',async({page})=>{
 await page.setContent('<div style="position:fixed;inset:0"></div>');
 await page.evaluate(()=>{
  window.received=[];
  for(const type of ['pointerdown','pointerup'])window.addEventListener(type,event=>{
   window.received.push({type,eventTimeStamp:event.timeStamp,receiptTimeStamp:performance.now()});
   if(type==='pointerdown'){const until=performance.now()+120;while(performance.now()<until){}}
  },true);
 });
 // Both source times precede delivery, as with queued input; never stretch the
 // actual dispatch to make its receipt duration match the original contact.
 await page.waitForTimeout(1150);
 const epochOrigin=await page.evaluate(()=>performance.timeOrigin+20),duration=1003.2004;
 const cdp=await page.context().newCDPSession(page);
 try{
  for(const [type,atMs]of [['mousePressed',0],['mouseReleased',duration]]){
   const event={type,atMs,point:[150,150,atMs],button:'left'};
   await cdp.send('Input.dispatchMouseEvent',recordedMouseEvent(event,{x:0,y:0,width:480,height:800},{width:480,height:800},epochOrigin));
  }
  const received=await page.evaluate(()=>window.received);
  expect(received.map(event=>event.type)).toEqual(['pointerdown','pointerup']);
  // Chromium exposes these eventTimeStamps at observed0.1ms precision. Bound
  // both endpoint roundings plus floating arithmetic; this checks preserved
  // event time, not dispatch/delivery/render parity or the receipt span below.
  expect(Math.abs(received[1].eventTimeStamp-received[0].eventTimeStamp-duration)).toBeLessThanOrEqual(2*.1+1e-6);
  const receiptSpan=received[1].receiptTimeStamp-received[0].receiptTimeStamp;
  await test.info().attach('queued-event-timing',{body:Buffer.from(JSON.stringify({sourceSpanMs:duration,eventSpanMs:received[1].eventTimeStamp-received[0].eventTimeStamp,receiptSpanMs:receiptSpan,received},null,2)),contentType:'application/json'});
  expect(receiptSpan).toBeGreaterThanOrEqual(115);expect(receiptSpan).toBeLessThan(700);
  expect(Math.abs(receiptSpan-duration)).toBeGreaterThan(250);
 }finally{await cdp.detach()}
});
