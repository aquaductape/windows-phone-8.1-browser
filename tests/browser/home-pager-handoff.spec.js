import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-replays.json',import.meta.url)));
const sample=id=>source.cases.find(item=>item.recordingId.startsWith('54e4')&&item.step===id);

test('native54 step6 scrolls Start when it begins644ms into the preceding horizontal settle',async({page},info)=>{
 await boot(page);
 const pane=page.locator('.home-pane-start');
 // Native post4/post5 is~204px. Step5's right pan must return to Start.
 await pane.evaluate(element=>{element.scrollTop=204});
 await page.evaluate(()=>{
  window.__handoff=[];
  for(const type of ['pointerdown','pointerup'])window.addEventListener(type,event=>{
   window.__handoff.push({type,time:performance.now(),pane:event.target.closest?.('[data-home-page]')?.dataset.homePage,buttons:event.buttons});
   if(type==='pointerup')window.__handoffRelease=performance.now();
  },true);
 });
 await replayPointerPath(page,sample('step-0005').points);
 // Source release13600.24ms → next down14244.30ms. Wait from actual browser
 // receipt, rather than adding RPC completion time to the native644.06ms gap.
 await page.evaluate(async()=>{const delay=644.06-(performance.now()-window.__handoffRelease);if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay))});
 await replayPointerPath(page,sample('step-0006').points);
 await page.waitForTimeout(sample('step-0006').checkpoint.timeAfterReleaseMs);
 const observed=await page.evaluate(()=>({contacts:window.__handoff,inert:document.querySelector('.home-pane-start').inert,scroll:document.querySelector('.home-pane-start').scrollTop,transform:document.querySelector('.home-track').style.transform}));
 await info.attach('native54-step5-to-step6',{body:JSON.stringify(observed),contentType:'application/json'});
 const gap=observed.contacts[2].time-observed.contacts[1].time;
 expect(Math.abs(gap-644.06),JSON.stringify(observed)).toBeLessThan(40);
 expect(observed.contacts[2].buttons).toBe(1);
 expect(observed.contacts[2].pane,JSON.stringify(observed)).toBe('start');
 expect(Math.abs(observed.scroll-226),JSON.stringify(observed)).toBeLessThanOrEqual(4);
 await expect(pane).toHaveAttribute('aria-hidden','false');
 await expect(page.locator('.route-session[data-active="true"]')).toHaveCount(0);
});
