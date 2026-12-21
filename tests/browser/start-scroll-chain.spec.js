import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

const samples=JSON.parse(readFileSync(new URL('../fixtures/native-start-replays.json',import.meta.url))).cases.slice(0,2);
test('a completed capped pull leaves the next native vertical contact usable',async({page},info)=>{
 await boot(page);
 await page.evaluate(()=>{
  document.querySelector('.home-pane-start').scrollTop=93;window.__scrollChain=[];
  for(const type of ['pointerdown','pointermove','pointerup','gotpointercapture','lostpointercapture','blur'])window.addEventListener(type,event=>{
   const pane=document.querySelector('.home-pane-start');if(!pane)return;
   window.__scrollChain.push({type,time:performance.now(),x:event.clientX,y:event.clientY,buttons:event.buttons,target:event.target.className,captured:pane.hasPointerCapture(event.pointerId),scroll:pane.scrollTop,translate:pane.firstElementChild.style.translate});
  },true);
 });
 for(const sample of samples){await replayPointerPath(page,sample.points);await page.waitForTimeout(sample.checkpoint.timeAfterReleaseMs)}
 const result=await page.evaluate(()=>({scroll:document.querySelector('.home-pane-start').scrollTop,events:window.__scrollChain}));
 await info.attach('received-native-scroll-chain',{body:JSON.stringify(result),contentType:'application/json'});
 expect(Math.abs(result.scroll-95),JSON.stringify({scroll:result.scroll,capture:result.events.filter(event=>event.type.includes('capture'))})).toBeLessThanOrEqual(4);
});
