import {test,expect,boot,navigationButton} from './phone.js';
import {setup} from '../replay/observed-setup.mjs';

test('native0b closing a centered recent app reveals its previous neighbor before the Start card',async({page})=>{
 await boot(page);await setup(page,{recordingId:'0b1b7deef408472f93a8861d2c32649b'});
 const back=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(back.x+back.width/2,back.y+back.height/2);await page.mouse.down();
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
 await page.mouse.move(157,485);await page.mouse.down();await page.mouse.move(334,479,{steps:12});await page.mouse.up();
 const preview=name=>page.getByRole('button',{name:`Return to ${name}`,exact:true});
 const x=async name=>Math.round((await preview(name).boundingBox()).x);
 await expect.poll(()=>x('Calendar')).toBe(110);
 await page.getByRole('button',{name:'Close Calendar',exact:true}).click();
 // Native frame2708: previous Battery Saver x110..369, Start beginsx385.
 await expect.poll(()=>x('Battery Saver')).toBe(110);
 expect(await x('Start')).toBe(385);
 await page.getByRole('button',{name:'Close Battery Saver',exact:true}).click();
 // Native frame2928 is still an isolated Start card, rather than live Start.
 await expect.poll(()=>x('Start')).toBe(110);
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Close Start',exact:true})).toHaveCount(0);
 await preview('Start').click();
 await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
});

test('a preview tap during card closing is retained when reduced motion completes the shift',async({page})=>{
 await page.clock.install();await boot(page);await setup(page,{recordingId:'0b1b7deef408472f93a8861d2c32649b'});
 const back=await navigationButton(page,'Back').boundingBox();await page.mouse.move(back.x+back.width/2,back.y+back.height/2);await page.mouse.down();await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
 await page.mouse.move(157,485);await page.mouse.down();await page.mouse.move(334,479,{steps:12});await page.mouse.up();
 const calendar=page.getByRole('button',{name:'Return to Calendar',exact:true});await expect.poll(()=>calendar.boundingBox().then(b=>Math.round(b.x))).toBe(110);
 await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));await page.clock.runFor(1);await page.getByRole('button',{name:'Close Calendar',exact:true}).click();await page.clock.runFor(150);
 await expect(calendar).toHaveCount(0);
 // Start remains partially visible atx385 while Battery Saver is still shifting.
 expect(await page.evaluate(()=>document.elementFromPoint(430,400)?.closest('.task-preview')?.getAttribute('aria-label'))).toBe('Return to Start');
 await page.mouse.click(430,400);await page.emulateMedia({reducedMotion:'reduce'});await page.clock.runFor(1);
 await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 await page.clock.runFor(1000);await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
});
