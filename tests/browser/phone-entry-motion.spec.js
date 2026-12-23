import {readFileSync} from 'node:fs';
import {test,expect,boot,navigationButton} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

const native=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-phone-audit/checkpoint-1240.json',import.meta.url),'utf8'));

async function frozenStart(page){
 await page.clock.install();await boot(page);
 await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await page.getByRole('button',{name:'Phone',exact:true}).click();
}

test('Phone actual go selects native entry and its frozen checkpoint matches original body/bar/icon pixels',async({page},testInfo)=>{
 await frozenStart(page);
 await page.clock.runFor(native.elapsedAfterReleaseMs);
 await expect(page.locator('.native-phone')).toBeVisible();
 await expect(page.locator('.page-phone')).toHaveCSS('transform','none');
 await expect(page.locator('.native-phone>header')).not.toHaveCSS('transform','none');
 const bar=await page.locator('.native-phone>footer').boundingBox();
 expect(Math.abs(bar.y-native.barTop)).toBeLessThanOrEqual(1);
 const actual=await page.locator('.native-phone').evaluate(root=>({now:performance.now(),header:root.querySelector('header').style.transform,bar:root.querySelector('footer').style.transform,commands:root.querySelector('footer>div').style.transform}));
 const bodyX=await page.locator('.native-phone>header').evaluate(el=>new DOMMatrixReadOnly(el.style.transform).m41);
 // A real60Hz display can retain the previous raster at this144Hz source
 // checkpoint. Keep that actual-go phase check separate from exact frozen ink.
 expect(bodyX).toBeGreaterThan(6);expect(bodyX).toBeLessThan(14);
 await page.evaluate(async frame=>{
  const {playPhoneEntry}=await import('/src/phone-motion.js');
  window.__phoneFrozenCancel=playPhoneEntry(document.querySelector('.route-session[data-active="true"]'),{frame});
 },native.elapsedAfterFirstPhoneMs);
 const image=readScreenshot(await page.screenshot({path:testInfo.outputPath('native828-phone-1240.png')}));
 await testInfo.attach('phone-entry-runtime-pose',{body:JSON.stringify({actual,frozen:await page.locator('.native-phone').evaluate(root=>({header:root.querySelector('header').style.transform,bar:root.querySelector('footer').style.transform,commands:root.querySelector('footer>div').style.transform}))},null,2),contentType:'application/json'});
 for(const measured of native.ink){
  const ink=whiteInk(image,measured.region,measured.threshold);
  for(const edge of ['left','top','right','bottom'])expect(Math.abs(ink[edge]-measured.bounds[edge]),`${measured.name} ${edge}`).toBeLessThanOrEqual(2);
 }
 await page.evaluate(()=>{window.__phoneFrozenCancel();delete window.__phoneFrozenCancel});
 await page.clock.runFor(450);
 await expect(page.locator('.native-phone>header')).toHaveCSS('transform','none');
 await expect(page.locator('.native-phone>footer>div')).toHaveCSS('transform','none');
 await expect(page.locator('.content')).not.toHaveAttribute('inert');
});

test('Start interrupts Phone entry without leaving a transformed retained session',async({page})=>{
 await frozenStart(page);await page.clock.runFor(710);
 await expect(page.locator('.native-phone')).toBeVisible();
 await navigationButton(page,'Start').click();await page.clock.runFor(1500);
 await expect(page.locator('.home-session')).toBeVisible();
 await expect(page.locator('.content')).not.toHaveAttribute('inert');
 await expect(page.locator('.native-phone>header')).toHaveCSS('transform','none');
});
