import {test,expect,boot,navigationButton} from './phone.js';

test('centered held edit origins retain native canonical Calendar bounds and Back restores them',async({page})=>{
 await boot(page);const box=await page.locator('.native-start-phone').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.locator('.native-start')).toHaveAttribute('data-presented','true');await page.waitForTimeout(450);await page.mouse.up();await page.waitForTimeout(150);
 await page.evaluate(async()=>{
  const{ownEditOrigins}=await import('/src/edit-origins.js'),grid=document.querySelector('.native-start-grid');
  // Idle is an independent translated layer; canonical geometry excludes its phase.
  grid.getAnimations({subtree:true}).filter(a=>a.effect.getKeyframes().some(frame=>'translate'in frame)).forEach(a=>a.cancel());
  const elements=[...grid.querySelectorAll('.native-start-slot,.native-start-tile')];window.editOriginsBefore=elements.map(el=>el.style.transformOrigin);window.restoreEditOrigins=ownEditOrigins(elements);
 });
 const calendar=await page.locator('.native-start-calendar').boundingBox();expect(calendar.x).toBeCloseTo(52.6,1);expect(calendar.y).toBeCloseTo(497,1);expect(calendar.width).toBeCloseTo(175,1);
 await page.evaluate(()=>window.restoreEditOrigins());
 expect(await page.locator('.native-start-grid').evaluate(grid=>[...grid.querySelectorAll('.native-start-slot,.native-start-tile')].every((el,i)=>el.style.transformOrigin===window.editOriginsBefore[i]))).toBe(true);
 await navigationButton(page,'Back').click();await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');await page.waitForTimeout(300);
 const normal=await page.locator('.native-start-calendar').boundingBox();expect(normal.x).toBeCloseTo(24,1);expect(normal.y).toBeCloseTo(500,1);expect(normal.width).toBeCloseTo(210,1);
});
