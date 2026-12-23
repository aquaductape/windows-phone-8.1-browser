import {test,expect,boot,apps,navigationButton} from './phone.js';

test('native AppList launch holds the selected Calculator and reaches its black interval before entry',async({page})=>{
 await page.clock.install();await boot(page);await apps(page);
 await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await page.getByRole('button',{name:'Calculator',exact:true}).click();
 await page.clock.runFor(345);
 await expect(page.locator('.utility-calculator')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Calculator',exact:true})).toBeVisible();
 await page.clock.runFor(210);
 await expect(page.locator('.utility-calculator')).toHaveCount(0);
 const opacity=await page.locator('.native-app-item[aria-label="Calculator"]').evaluate(el=>Number(getComputedStyle(el).opacity));
 expect(opacity).toBe(0);
 await page.clock.runFor(90);
 await expect(page.locator('.utility-calculator')).toBeVisible();
 const transform=await page.locator('.page-calculator').evaluate(el=>el.style.transform);
 expect(transform).toMatch(/^matrix3d/);
 await page.clock.runFor(260);
 await expect(page.locator('.page-calculator')).toHaveCSS('opacity','1');
 const key=await page.locator('.calculator-keys button').first().boundingBox();expect(key.x).toBeCloseTo(6,0);expect(key.y).toBeCloseTo(230,0);
});

for(const [time,left,top,width,height]of [[479.6,64,427,60,65],[493.5,36,428,54,67]]){
 test(`native selected row at ${time}ms has the measured icon bounds`,async({page})=>{
  await boot(page,`/?inspect=apps-launch&time=${time}`);
  const tile=page.locator('.native-app-item[aria-label="Calculator"] .native-app-tile');
  await expect.poll(()=>tile.evaluate(el=>el.closest('button').style.transform)).toContain('matrix3d');
  const box=await tile.boundingBox();for(const [key,value]of Object.entries({x:left,y:top,width,height}))expect(Math.abs(box[key]-value)).toBeLessThan(2);
 });
}

test('the final ordinary letter keeps its independently measured narrow turning plane',async({page})=>{
 await boot(page,'/?inspect=apps-launch&time=340.7');
 const letter=page.getByRole('button',{name:'Jump to A',exact:true});
 await expect.poll(()=>letter.evaluate(el=>el.style.transform)).toContain('matrix3d');
 const box=await letter.boundingBox();for(const [key,value]of Object.entries({x:44,y:50,width:55,height:67}))expect(Math.abs(box[key]-value)).toBeLessThan(2);
});

test('the Start button cancels both the native launch delay and its pending entry',async({page})=>{
 await page.clock.install();await boot(page);await apps(page);await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await page.getByRole('button',{name:'Calculator',exact:true}).click();await page.clock.runFor(400);await navigationButton(page,'Start').click();await page.clock.runFor(1300);
 await expect(page.locator('.home-session')).toBeVisible();await expect(page.locator('.utility-calculator')).toHaveCount(0);
 await expect(page.locator('.content')).not.toHaveAttribute('inert');
});
