import {test,expect,boot,settled,navigationButton} from './phone.js';
import {readScreenshot} from './png-ink.js';

async function games(page){await boot(page);await page.getByRole('button',{name:'Games',exact:true}).click();await expect(page.locator('.native-games')).toBeVisible();await settled(page)}

test('actual Games Back preserves the native positive exit, empty hold and separate incoming clock',async({page})=>{
 await games(page);await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await navigationButton(page,'Back').dispatchEvent('click');await page.clock.runFor(70);
 const header=page.locator('.native-games>h1');
 expect(await header.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41)).toBe(0);
 await page.clock.runFor(65);expect(await header.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m14)).toBeGreaterThan(0);
 await expect(page.locator('[data-games-exit-tray]')).toHaveCount(1);
 await page.clock.runFor(185);await expect(page.locator('.home-session')).toBeHidden();
 const image=readScreenshot(await page.locator('.display').screenshot());
 let nonblack=0;for(let y=33;y<800;y++)for(let x=0;x<480;x++){const i=(y*image.width+x)*image.channels;if(image.pixels[i]||image.pixels[i+1]||image.pixels[i+2])nonblack++}
 expect(nonblack,'native frame2965 remains wholly black below its fixed tray atUp+320ms').toBe(0);
 await page.clock.runFor(30);await expect(page.locator('.home-session')).toBeVisible();
 const note=page.locator('.native-start-onenote');await expect(note).not.toHaveCSS('transform','none');
 await page.clock.runFor(1000);await settled(page);await expect(page.locator('[data-games-exit-tray],[data-games-exit-background]')).toHaveCount(0);
 await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','true');
});

test('new navigation cancels Games exit and restores its cached DOM without temporary layers',async({page})=>{
 await games(page);await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await navigationButton(page,'Back').dispatchEvent('click');await page.clock.runFor(140);await navigationButton(page,'Search').dispatchEvent('click');await page.clock.runFor(1500);
 await expect(page.locator('.home-session')).toBeHidden();await expect(page.locator('[data-games-exit-tray],[data-games-exit-background]')).toHaveCount(0);
 await expect(page.locator('.native-games')).toHaveCount(1);
 expect(await page.locator('.native-games').evaluateAll(es=>es.every(el=>!el.style.background&&!el.inert))).toBe(true);
});
