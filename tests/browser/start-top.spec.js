import {test,expect,boot,navigationButton,settled} from './phone.js';

const scroll=page=>page.locator('.home-pane-start').evaluate(element=>element.scrollTop);
test('physical Start on Start follows its native delayed top return',async({page})=>{
 await page.clock.install();await boot(page);await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await page.locator('.home-pane-start').evaluate(element=>{element.scrollTop=226});
 await navigationButton(page,'Start').click();await page.clock.runFor(80);expect(await scroll(page)).toBe(226);
 await page.clock.runFor(140);expect(await scroll(page)).toBeGreaterThan(40);expect(await scroll(page)).toBeLessThan(110);
 await page.clock.runFor(250);expect(await scroll(page)).toBe(0);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
});

test('physical Start returning from an app preserves Start’s previous scroll position',async({page})=>{
 await boot(page);await page.locator('.home-pane-start').evaluate(element=>{element.scrollTop=226});
 await page.getByRole('button',{name:'Music',exact:true}).click();await expect(page.locator('.page-music')).toBeVisible();await settled(page);
 await navigationButton(page,'Start').click();await settled(page);await expect(page.locator('.home-pane-start')).toBeVisible();
 expect(await scroll(page)).toBe(226);
});
