import {readFileSync} from 'node:fs';
import {test,expect,boot,navigationButton} from './phone.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-presentation.json',import.meta.url)));
async function controlledHold(page){
 await page.addInitScript(()=>{for(const type of ['pointerdown','pointermove','pointerup'])window.addEventListener(type,event=>Object.defineProperty(event,'timeStamp',{value:performance.now()}),true)});
 await page.clock.install();await boot(page);await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 const box=await page.locator('.native-start-phone').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
}
async function normalPresentation(page){
 await expect(page.locator('.native-start')).toHaveAttribute('data-presented','false');
 await expect(page.locator('.native-start-edit-control')).toHaveCount(0);
 await expect(page.locator('.native-start-selected')).toHaveCount(0);
 await expect(page.locator('.native-start-grid')).toHaveCSS('transform','none');
 await expect(page.locator('.native-start-messages')).toHaveCSS('opacity','1');
}
test('logical hold captures at1000ms while the original A54 release checkpoint retains normal presentation',async({page})=>{
 await controlledHold(page);await page.clock.runFor(1001);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true');await normalPresentation(page);
 await page.clock.runFor(source.drifting.releaseAfterDownMs-1001);await page.mouse.up();
 await page.clock.runFor(source.drifting.firstAfterReleaseAfterDownMs-source.drifting.releaseAfterDownMs);await normalPresentation(page);
 await expect(page.locator('.page-phone')).toHaveCount(0);
 await page.clock.runFor(source.drifting.firstControlsAfterDownMs-source.drifting.firstAfterReleaseAfterDownMs+1);
 await expect(page.locator('.native-start')).toHaveAttribute('data-presented','true');
 await expect(page.getByRole('button',{name:'Resize Phone',exact:true})).toBeVisible();await expect(page.locator('.page-phone')).toHaveCount(0);
 const idle=()=>page.locator('.native-start-messages').evaluate(el=>el.getAnimations().some(a=>a.effect.getKeyframes().some(frame=>'translate'in frame)));
 await page.clock.runFor(360);expect(await idle()).toBe(false);
 await page.clock.runFor(80);expect(await idle()).toBe(true);
});
test('Back during the presentation lead cancels both controls and delayed entry',async({page})=>{
 await controlledHold(page);await page.clock.runFor(1001);await normalPresentation(page);
 await page.keyboard.press('Escape');await page.mouse.up();await page.clock.runFor(700);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');await normalPresentation(page);
 await expect(page.locator('.page-phone')).toHaveCount(0);
});
test('navigation during the presentation lead cannot commit stale Start visuals',async({page})=>{
 await controlledHold(page);await page.clock.runFor(1001);await normalPresentation(page);
 await navigationButton(page,'Search').dispatchEvent('click');await page.mouse.up();await page.clock.runFor(900);
 await expect(page.locator('.home-session')).toBeHidden();await normalPresentation(page);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
});

test('real browser presentation retains the measured source lead after logical capture',async({page},info)=>{
 await boot(page);
 await page.evaluate(()=>{
  window.__startOnset={};window.addEventListener('pointerdown',event=>{window.__startOnset.down=event.timeStamp},{once:true});
  const start=document.querySelector('.native-start');new MutationObserver(()=>{
   if(start.dataset.editing==='true')window.__startOnset.logical??=performance.now();
   if(start.dataset.presented==='true'){window.__startOnset.presented??=performance.now();requestAnimationFrame(()=>{window.__startOnset.paint??=performance.now()})}
  }).observe(start,{attributes:true,attributeFilter:['data-editing','data-presented']});
 });
 const box=await page.locator('.native-start-phone').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.locator('.native-start')).toHaveAttribute('data-presented','true');await page.mouse.up();
 const actual=await page.evaluate(()=>window.__startOnset);
 expect(actual.presented-actual.down).toBeGreaterThanOrEqual(source.logicalHoldMs+source.presentationLeadMs-1);
 expect(actual.presented-actual.down).toBeLessThan(source.drifting.firstControlsAfterDownMs+50);
 expect(actual.presented-actual.logical).toBeGreaterThan(25);
 await info.attach('native-source-and-real-presentation',{body:JSON.stringify({source,actual},null,2),contentType:'application/json'});
});
