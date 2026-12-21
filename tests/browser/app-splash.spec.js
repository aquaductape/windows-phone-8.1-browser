import {test,expect,boot,apps} from './phone.js';

// Native splash evidence (2026-12-12): Alarms cold 19ce14d1 and warm 3180e7ee/15a2c0b0 show none; Camera 859a38ed shows the
// viewfinder directly; Games cold cd7ad625 shows exactly one green frame (the first turnstile pose) before the grey hub.
async function watchSplash(page,selector,ms){
 await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 return {run:async()=>{const seen=[];for(let t=0;t<ms;t+=8){await page.clock.runFor(8);if(await page.locator(selector).count())seen.push(t)}return seen}};
}

test('Camera opens from the App list without a splash',async({page})=>{
 await boot(page);await apps(page);const watch=await watchSplash(page,'.splash,.progress-dots',1800);
 await page.getByRole('button',{name:'Camera',exact:true}).click();
 expect(await watch.run()).toEqual([]);
});

test('Games shows its green splash for a single display frame, then the hub continues the same turn',async({page})=>{
 await boot(page);const watch=await watchSplash(page,'.splash.app-games',1800);
 await page.getByRole('button',{name:'Games',exact:true}).click();
 const seen=await watch.run();
 expect(seen.length,'one 16.7 ms native frame, not the old 480 ms hold').toBeGreaterThan(0);expect(seen.length).toBeLessThanOrEqual(3);
 await expect(page.locator('.native-games')).toBeVisible();await expect(page.locator('.splash')).toHaveCount(0);
});
