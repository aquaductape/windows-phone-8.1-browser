import {readFileSync} from 'node:fs';
import {test,expect,boot,apps} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

const source=JSON.parse(readFileSync(new URL('../fixtures/native-horizontal-replays.json',import.meta.url)));
const offset=page=>page.locator('.home-track').evaluate(element=>-new DOMMatrixReadOnly(getComputedStyle(element).transform).m41);

for(const sample of source.cases){
 test(`original ${sample.recordingId.slice(0,4)} ${sample.step} ${sample.before}→${sample.after} path`,async({page},info)=>{
  await boot(page);
  if(sample.before==='apps'){
   await apps(page);
   // The recording reached Apps by a horizontal gesture, with Start at its top.
   await page.locator('.home-pane-start').evaluate(element=>{element.scrollTop=0});
  }
  const lateness=await replayPointerPath(page,sample.points);
  await info.attach('replay-timing',{body:JSON.stringify({points:sample.points.length,maxDispatchLatenessMs:lateness,nativeGuestDeliveryConfirmed:false}),contentType:'application/json'});
  await page.waitForTimeout(sample.nativeCheckpoint.timeAfterReleaseMs);
  expect(Math.abs(await offset(page)-sample.nativeCheckpoint.pagerOffset)).toBeLessThan(2);
  await expect(page.locator(`.home-pane-${sample.after}`)).toHaveAttribute('aria-hidden','false');
  expect(await page.evaluate(()=>window.getSelection().toString())).toBe('');
  expect(await page.locator('.home-pane-apps').evaluate(element=>element.scrollTop)).toBe(0);
 });
}
