import {test,expect,boot,navigationButton,settled} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

const activePane=page=>page.locator('.route-session[data-active=true] .people-pane[aria-hidden=false]');
const hold=(x,y,dx,dy)=>[[0,x,y],[160,x,y],[235,x+dx,y+dy],[440,x+dx,y+dy],[490,x,y],[560,x,y],[561,x,y]];
const translation=element=>element.evaluate(el=>new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);

test('People and Office retain the selected row through the recorded eight-pixel excursion',async({page})=>{
 await boot(page,'/?inspect=people&empty=1');
 await replayPointerPath(page,hold(32,216,8,1)); // 8c6edb1c, step 2
 await expect(page.getByText('ADD CONTACTS',{exact:true})).toBeVisible();
 await boot(page,'/?inspect=office&view=places');
 await expect.poll(()=>page.evaluate(()=>document.elementFromPoint(37,341)?.closest('button')?.querySelector('b')?.textContent)).toBe('phone');
 await replayPointerPath(page,hold(37,341,8,1)); // e613e1a3, step 1
 await expect(page.locator('.office-subview[data-view=phone]')).toBeVisible();
});

test('Family Room tilts, hands a long excursion to the panorama, and recovers on release',async({page})=>{
 await boot(page,'/?inspect=people&empty=1');
 await page.mouse.move(80,375);await page.mouse.down();await page.mouse.move(420,375,{steps:12});await page.mouse.up();
 await expect(activePane(page)).toHaveAttribute('aria-label','ROOMS');
 const track=page.locator('.people-panel-track'),tile=activePane(page).getByRole('button',{name:'Family Room'});
 // 5e5a6009, step 1. Observe the held layout directly. At 62 px the
 // native header is still at rest and the tile keeps its first tilt.
 await page.mouse.move(43,220);await page.mouse.down();await page.waitForTimeout(196);
 const pose=await tile.evaluate(el=>getComputedStyle(el).transform);
 expect(pose).not.toBe('none');
 await page.mouse.move(105,235);await page.waitForTimeout(150);
 expect(await translation(track)).toBeCloseTo(0,0);
 expect(await tile.evaluate(el=>getComputedStyle(el).transform)).toBe(pose);
 for(const [x,y,nativeX] of [[284,311,179],[408,329,303],[230,278,125]]){
  await page.mouse.move(x,y);await expect.poll(()=>translation(track)).toBeCloseTo(nativeX,0);
 }
 await page.waitForTimeout(210);await page.mouse.up();await expect.poll(()=>translation(track)).toBeCloseTo(0,0);
 await expect(activePane(page)).toHaveAttribute('aria-label','ROOMS');
 await replayPointerPath(page,hold(44,219,7,1));await expect(page.locator('.family-room-view')).toBeVisible();
 // c1fc01fa: the original tap barely clears the invite tile's top edge.
 // Missing this press makes the Back button exit Room instead of dismissing the prompt.
 await settled(page);
 await expect.poll(()=>page.evaluate(()=>document.elementFromPoint(31,377)?.closest('button')?.textContent)).toBe('invite someone');
 await replayPointerPath(page,hold(31,377,7,1));
 const prompt=page.getByRole('alertdialog',{name:'Microsoft account required'});
 await expect(prompt.getByRole('button',{name:'sign in',exact:true})).toBeVisible();
 await expect(prompt.getByRole('button',{name:'cancel',exact:true})).toBeVisible();
 // Frame after the recorded release: both buttons share y262 and the
 // card ends at y334; the native Room photograph is fully occluded.
 await expect.poll(()=>prompt.evaluate(el=>[
  ...Array.from(el.querySelectorAll('button'),button=>[button.getBoundingClientRect().x,button.getBoundingClientRect().y,button.offsetWidth].map(Math.round)),
  Math.round(el.getBoundingClientRect().bottom),getComputedStyle(el.parentElement).backgroundColor
 ])).toEqual([[24,262,204],[252,262,204],334,'rgb(0, 0, 0)']);
 await navigationButton(page,'Back').click();
 await expect(prompt).toBeHidden();
 await expect(page.locator('.family-room-view')).toBeVisible();
 // The six next-page gestures revisit the intro and Chat.
 for(const name of ['CHAT','CALENDAR','PHOTOS','NOTES','','CHAT']){
  await page.mouse.move(398,478);await page.mouse.down();await page.mouse.move(55,478,{steps:32});await page.mouse.up();
  await expect(activePane(page)).toHaveAttribute('aria-label',name);
 }
 await navigationButton(page,'Back').click();
 await expect(page.locator('.family-room-view')).toBeHidden();
});
