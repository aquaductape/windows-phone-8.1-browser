import {test,expect,boot} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

// 04a84d7c, steps 3–10. Full-size handle travel consumes 25 px before
// following, while the compact quick-action detent follows one-to-one.
test('the Action Center handle can rest at the quick actions and be pulled again',async({page})=>{
 await boot(page);
 const panel=page.getByRole('dialog',{name:'Action center',exact:true});
 const height=()=>panel.evaluate(el=>el.offsetHeight);
 async function drag(from,to){
  await page.mouse.move(240,from);await page.mouse.down();
  await page.mouse.move(240,to,{steps:10});
 }
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await expect.poll(height).toBe(800);
 await drag(787,290);await expect.poll(height).toBe(328);await page.mouse.up();
 await expect.poll(height).toBe(284);
 await drag(271,327);await expect.poll(height).toBe(340);await page.mouse.up();
 await expect.poll(height).toBe(284);
 await drag(267,169);await expect.poll(height).toBe(186);await page.mouse.up();
 await expect(panel).toBeHidden();
 await drag(10,270);await page.mouse.up();await expect.poll(height).toBe(284);
});

test('held Settings fields follow contact and a drag cancels their picker',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');
 const choice=page.locator('.setting-choice').nth(1),bounds=await choice.boundingBox();
 const x=bounds.x+24,y=bounds.y+bounds.height/2;
 await page.mouse.move(x,y);await page.mouse.down();
 await expect(choice).toHaveCSS('background-color','rgb(62, 101, 255)');
 const left=await choice.evaluate(el=>getComputedStyle(el).transform);
 await page.mouse.move(x+10,y-20);
 await page.mouse.move(x+45,y-20,{steps:6});
 await page.mouse.move(x+320,y,{steps:12});
 expect(await choice.evaluate(el=>getComputedStyle(el).transform)).not.toBe(left);
 await page.mouse.move(x+320,y+70);await expect(choice).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await page.mouse.move(x+90,y);await page.mouse.up();
 expect(await page.locator('.native-settings-scroll').evaluate(el=>el.scrollTop)).toBe(0);
 await expect(page.getByRole('dialog',{name:'ACCENTS'})).toHaveCount(0);
 await choice.click();await expect(page.getByRole('dialog',{name:'ACCENTS'})).toBeVisible();
});

test('the Theme flick brings Show more Tiles under the next recorded contact',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');
 // At the end of step 24 the photo starts at y370, 200 px above its rest.
 const scroll=page.locator('.native-settings-scroll');
 await scroll.evaluate(el=>el.scrollTop=200);
 // Original positions sampled every 30 ms from step 25, including the last move.
 await replayPointerPath(page,[[0,177,556],[30,178,550],[60,180,528],[90,180,503],[120,178,472],
  [150,172,436],[180,168,404],[210,165,376],[240,163,350],[270,163,327],[300,163,308],[343,163,285],[344,163,285]]);
 const button=page.getByRole('switch',{name:'Show more Tiles'});
 await expect.poll(async()=>Math.abs((await button.boundingBox()).y-373)).toBeLessThanOrEqual(3);
 await expect.poll(()=>page.evaluate(()=>document.elementFromPoint(401,394)?.closest('button')?.getAttribute('role'))).toBe('switch');
});

test('Choose photo flashes the accent color until scrolling takes the contact',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');
 const button=page.getByRole('button',{name:'choose photo'}),bounds=await button.boundingBox();
 const x=bounds.x+41,y=bounds.y+bounds.height/2;
 await page.mouse.move(x,y);await page.mouse.down();
 await expect(button).toHaveCSS('background-color','rgb(62, 101, 255)');
 await page.mouse.move(x,y-54,{steps:8});
 await expect(button).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await page.mouse.up();await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the Show more Tiles thumb tracks and reverses before committing on release',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');
 const button=page.getByRole('switch',{name:'Show more Tiles'}),thumb=button.locator('i');
 await page.locator('.native-settings-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
 const bounds=await button.boundingBox(),start=(await thumb.boundingBox()).x,x=bounds.x+18,y=bounds.y+11;
 await expect(button).not.toBeChecked();
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+12,y);
 expect((await thumb.boundingBox()).x).toBeCloseTo(start,0);
 await page.mouse.move(x+50,y,{steps:8});await expect.poll(async()=>(await thumb.boundingBox()).x-start).toBeCloseTo(30,0);
 await expect(button).not.toBeChecked();await page.mouse.up();await expect(button).toBeChecked();
 await page.mouse.move(bounds.x+bounds.width-5,y);await page.mouse.down();await page.mouse.move(bounds.x-50,y,{steps:6});
 await expect.poll(async()=>(await thumb.boundingBox()).x).toBeCloseTo(start,0);
 await page.mouse.move(bounds.x-10,y,{steps:4});
 await page.waitForTimeout(80);
 expect((await thumb.boundingBox()).x).toBeCloseTo(start,0);
 await page.mouse.up();await expect(button).not.toBeChecked();
 await button.click();await expect(button).toBeChecked();
});
