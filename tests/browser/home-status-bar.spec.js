import {test,expect,boot,settled} from './phone.js';

// d9407193 and ecd43fa9: tiles pass under a see-through status bar for the whole swipe, either way, and the app list
// starts below the bar, so its rows never reach it.
test('the status bar stays see-through while swiping between a scrolled Start and the app list',async({page})=>{
 await boot(page);
 await page.locator('.home-pane-start').evaluate(el=>{el.scrollTop=160});await settled(page);
 await page.evaluate(()=>{
  window.bars=new Set();const bar=document.querySelector('.display>.status-bar');
  const sample=()=>{bars.add(getComputedStyle(bar).backgroundColor);requestAnimationFrame(sample)};sample();
 });
 const swipe=async(from,to)=>{
  await page.mouse.move(from,500);await page.mouse.down();await page.mouse.move((from+to)/2,500,{steps:8});await page.waitForTimeout(150);
  await page.mouse.move(to,500,{steps:8});await page.mouse.up();
 };
 await swipe(440,60);await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');await settled(page);
 const list=page.locator('.home-pane-apps');await list.hover();await page.mouse.wheel(0,150);await page.waitForTimeout(400);
 expect((await list.boundingBox()).y-(await page.locator('.display').boundingBox()).y).toBe(32);
 await swipe(60,440);await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');await settled(page);
 expect(await page.evaluate(()=>[...bars])).toEqual(['rgba(0, 0, 0, 0)']);
});
