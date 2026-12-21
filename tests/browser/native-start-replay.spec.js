import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-replays.json',import.meta.url)));
const cases=id=>source.cases.filter(item=>item.recordingId.startsWith(id));
const scroll=page=>page.locator('.home-pane-start').evaluate(element=>element.scrollTop);
function sourceUpdates(page){
 const updates=[];page.on('websocket',socket=>socket.on('framereceived',event=>{try{const value=JSON.parse(String(event.payload));if(['update','full-reload'].includes(value.type))updates.push(value)}catch{}}));return updates;
}
async function observeInput(page){
 await page.evaluate(()=>{
  window.__startPathContacts=[];let active;
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','gotpointercapture','lostpointercapture','blur'])window.addEventListener(type,event=>{
   const now=performance.now();
   if(type==='pointerdown'){active={downReceivedMs:now,downEventTimestamp:event.timeStamp,target:event.target.closest?.('[aria-label]')?.getAttribute('aria-label'),moves:0,samples:[],captures:[]};window.__startPathContacts.push(active)}
   else if(active&&type==='pointermove'){
    active.moves++;active.lastMoveReceivedMs=now;
    if(active.moves%10===0){const pane=document.querySelector('.home-pane-start');active.samples.push({x:event.clientX,y:event.clientY,scroll:pane.scrollTop,translate:pane.firstElementChild.style.translate,target:event.target.className})}
   }else if(active&&(type==='pointerup'||type==='pointercancel')){active.releaseType=type;active.upReceivedMs=now;active.durationReceivedMs=now-active.downReceivedMs;active=null}
   else if(active)active.captures.push({type,at:now,target:event.target.className});
  },true);
 });
}
async function replay(page,sample,info){
 const lateness=await replayPointerPath(page,sample.points);
 const received=await page.evaluate(()=>window.__startPathContacts?.at(-1));
 await info.attach(`${sample.recordingId.slice(0,4)}-${sample.step}-dispatch`,{body:JSON.stringify({originalPoints:sample.points.length,maxDispatchLatenessMs:lateness,received,quality:sample.quality,guestDeliveryConfirmed:false}),contentType:'application/json'});
 await page.waitForTimeout(sample.checkpoint.timeAfterReleaseMs);
}

test('original ten-gesture Start recording preserves slow hold, outside dismissal and final scroll',async({page},info)=>{
 test.setTimeout(60000);const updates=sourceUpdates(page);await boot(page);await observeInput(page);
 const pane=page.locator('.home-pane-start'),start=page.locator('.native-start');
 await pane.evaluate(element=>{element.scrollTop=93});
 const checkpoints=[];
 for(const[index,sample]of cases('54e4').entries()){
  await replay(page,sample,info);
  checkpoints.push({step:sample.step,scroll:await scroll(page),editing:await start.getAttribute('data-editing'),received:await page.evaluate(()=>window.__startPathContacts.at(-1))});
  expect(await page.evaluate(()=>getSelection().toString())).toBe('');
  await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
  await expect(page.locator('.page-phone,.page-photos,.page-kidcorner')).toHaveCount(0);
  const nativeScroll=[0,95,224,204,204,226,158,158,158,226][index];
  expect(Math.abs(await scroll(page)-nativeScroll),JSON.stringify({checkpoints,sourceUpdates:updates})).toBeLessThanOrEqual(4);
  if(index===7){await expect(start).toHaveAttribute('data-editing','true');await expect(page.locator('.native-start-kidcorner')).toHaveAttribute('aria-pressed','true')}
  else await expect(start).toHaveAttribute('data-editing','false');
 }
 await info.attach('native-start-checkpoints',{body:JSON.stringify(checkpoints),contentType:'application/json'});
 expect(Math.abs(await scroll(page)-226),JSON.stringify(checkpoints)).toBeLessThanOrEqual(2);
 const calendar=await page.locator('.native-start-calendar').boundingBox();expect(Math.abs(calendar.y-274)).toBeLessThanOrEqual(2);
 expect(updates,'A native-path regression run must keep its source stable').toEqual([]);
});

test('original held Phone drag and resize cycle returns to its native anchors without a page launch',async({page},info)=>{
 test.setTimeout(40000);await boot(page);await observeInput(page);
 const samples=cases('0b1b').slice(1),start=page.locator('.native-start');
 await replay(page,samples[0],info);await expect(start).toHaveAttribute('data-editing','true');
 const drag=replayPointerPath(page,samples[1].points);
 await expect(start).toHaveAttribute('data-dragging','true',{timeout:3000});
 await expect(page.locator('.native-start-phone')).toHaveCSS('opacity','0.85');
 await expect(page.getByRole('button',{name:'Resize Phone',includeHidden:true})).toHaveCSS('visibility','hidden');
 await drag;await page.waitForTimeout(samples[1].checkpoint.timeAfterReleaseMs);
 expect(await page.evaluate(()=>getSelection().toString())).toBe('');
 const phone=page.locator('.native-start-phone');
 expect((await phone.boundingBox()).x).toBeCloseTo(35,0);expect((await phone.boundingBox()).y).toBeCloseTo(80,0);
 for(const[index,sample]of samples.slice(2).entries()){
  await replay(page,sample,info);
  if(index<3)expect((await phone.boundingBox()).width).toBeCloseTo([99,432,210][index],0);
 }
 await expect(start).toHaveAttribute('data-editing','false');
 expect((await phone.boundingBox()).x).toBeCloseTo(24,0);expect((await phone.boundingBox()).y).toBeCloseTo(56,0);
 expect((await page.locator('.native-start-calendar').boundingBox()).y).toBeCloseTo(500,0);
 await expect(page.locator('.page-phone')).toHaveCount(0);
});

test('original top pull compresses the whole Start plane and releases to the native rest position',async({page})=>{
 await boot(page);await observeInput(page);const sample=cases('0b1b')[0];
 await page.evaluate(()=>{
  window.__pullSamples=[];
  const read=()=>{
   const phone=document.querySelector('.native-start-phone').getBoundingClientRect(),calendar=document.querySelector('.native-start-calendar').getBoundingClientRect(),pane=document.querySelector('.home-pane-start');
   window.__pullSamples.push({y:phone.y,height:phone.height,calendarY:calendar.y,paneHeight:pane.clientHeight,translate:pane.firstElementChild.style.translate,scale:pane.firstElementChild.style.scale});
   window.__pullFrame=requestAnimationFrame(read);
  };window.__pullFrame=requestAnimationFrame(read);
 });
 await replayPointerPath(page,sample.points);
 const observation=await page.evaluate(()=>{cancelAnimationFrame(window.__pullFrame);return{maximum:window.__pullSamples.reduce((a,b)=>a.y>b.y?a:b),input:window.__startPathContacts}});
 expect(Math.abs(observation.maximum.y-178),JSON.stringify(observation)).toBeLessThan(3);
 expect(Math.abs(observation.maximum.height-194)).toBeLessThan(3);expect(Math.abs(observation.maximum.calendarY-590)).toBeLessThan(3);
 await page.waitForTimeout(sample.checkpoint.timeAfterReleaseMs);
 await expect(page.locator('.home-pane-start>.scroll-surface')).toHaveCSS('translate','none');
 await expect(page.locator('.home-pane-start>.scroll-surface')).toHaveCSS('scale','none');
 expect((await page.locator('.native-start-phone').boundingBox()).y).toBeCloseTo(56,0);
});
