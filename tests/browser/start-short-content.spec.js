import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {test,expect,boot,navigationButton,settled} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

const source=JSON.parse(readFileSync(new URL('../replay/fixtures/ba3f24e38cee4f8ea1fbb983f4a9a233.json',import.meta.url)));

test('a Home drag landing on the visible-overflow outer wrapper cannot spring the entire phone page',async({page})=>{
 await boot(page);await page.evaluate(async()=>{const{setMoreTiles}=await import('/src/start-density.js');setMoreTiles(true)});
 await expect(page.locator('.native-start')).toHaveAttribute('data-more-tiles','true');
 const outer=page.locator('.scrollbox');await expect(outer).toHaveCSS('overflow-y','visible');
 // Reproduce BA24's outer-surface hit rather than relying on a child pane's
 // nested-scroll filtering. This changes hit testing only, not its layout.
 await page.locator('.home-pager').evaluate(el=>{el.style.pointerEvents='none'});
 expect(await page.evaluate(()=>document.elementFromPoint(289,732)?.closest('.home-pane-start')===null)).toBe(true);
 await page.mouse.move(289,732);await page.mouse.down();await page.mouse.move(304,422,{steps:12});
 expect((await page.locator('.native-start-phone').boundingBox()).y).toBe(56);
 expect(await outer.locator(':scope>.scroll-surface').evaluate(el=>el.style.translate)).toBe('');
 await page.mouse.up();await page.waitForTimeout(50);expect((await page.locator('.native-start-phone').boundingBox()).y).toBe(56);
});

test('compact Start that fits the glass remains stationary through both original native vertical contacts',async({page},info)=>{
 await boot(page,'/?inspect=settings&view=theme');
 await page.getByRole('switch',{name:'Show more Tiles',exact:true}).click();
 await navigationButton(page,'Start').click();await settled(page);
 expect(await page.locator('.home-pane-start').evaluate(el=>el.scrollHeight<=el.clientHeight)).toBe(true);
 await page.evaluate(()=>{
  window.shortStartSamples=[];let frame;
  function sample(){const el=document.querySelector('.native-start-phone');window.shortStartSamples.push(el.getBoundingClientRect().y);frame=requestAnimationFrame(sample)}
  frame=requestAnimationFrame(sample);window.stopShortStartSamples=()=>cancelAnimationFrame(frame);
 });
 const steps=source.steps.slice(21,24),epoch=performance.now()-steps[0].startMs;
 for(const step of steps){
  await page.waitForTimeout(Math.max(0,epoch+step.startMs-performance.now()));
  await replayPointerPath(page,step.points.map(([x,y,t])=>[t,x,y]));
  await page.waitForTimeout(Math.max(0,epoch+step.checkpoints.at(-1).videoTimeMs-performance.now()));
  await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 }
 await page.mouse.move(339,417);await page.mouse.wheel(0,-150);await page.waitForTimeout(50);
 const samples=await page.evaluate(()=>{window.stopShortStartSamples();return window.shortStartSamples});
 expect(samples.length).toBeGreaterThan(20);for(const y of samples)expect(Math.abs(y-56)).toBeLessThanOrEqual(.1);
 expect(await page.locator('.native-start').evaluate(el=>el.style.translate)).toBe('');
 await info.attach('literal-short-Start-pixels',{body:JSON.stringify({nativePhoneBlueY:[56,200],actualPhoneTopRange:[Math.min(...samples),Math.max(...samples)],sampleCount:samples.length}),contentType:'application/json'});
});
