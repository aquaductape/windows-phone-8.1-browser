import {readFileSync} from 'node:fs';
import {test,expect,boot,settled,navigationButton} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-phone-suspend.json',import.meta.url)));
async function phone(page){await boot(page);await page.getByRole('button',{name:'Phone',exact:true}).click();await expect(page.locator('.native-phone')).toBeVisible();await settled(page)}
function footerPixels(image){
 const{pixels,width,channels}=image;let top=null,max=0;const at=(x,y)=>pixels.subarray((y*width+x)*channels,(y*width+x)*channels+3);
 for(let y=728;y<800;y++){
  const p=at(20,y);if(top===null&&p.every(v=>v===31))top=y;
  for(let x=80;x<410;x++){const c=at(x,y);if(c[0]===c[1]&&c[1]===c[2])max=Math.max(max,c[0])}
 }
 let dots=null;try{const b=whiteInk(image,{x:420,y:728,width:60,height:72},220);dots=[b.left,b.top,b.right,b.bottom]}catch{}
 return{top,max,dots};
}

test('frozen Phone suspension matches independent native body, bar, command fade and ellipsis rasters',async({page},info)=>{
 await phone(page);const results=[];
 for(const sample of source.samples){
  await page.evaluate(async time=>{window.phoneSuspendProbe?.();const{playPhoneSuspendExit}=await import('/src/phone-suspend-motion.js');window.phoneSuspendProbe=playPhoneSuspendExit(document.querySelector('.route-session[data-active="true"]'),{frame:time})},sample.afterUpMs);
  const image=readScreenshot(await page.locator('.display').screenshot()),actual=footerPixels(image);
  expect(actual.top,`source${sample.frame} gray bar`).toBe(sample.footerTop);expect(Math.abs(actual.max-sample.commandMaxGray),`source${sample.frame} command gray`).toBeLessThanOrEqual(2);
  expect(Boolean(actual.dots),`source${sample.frame} ellipsis visibility`).toBe(Boolean(sample.ellipsisWhiteBounds));
  if(actual.dots)for(let i=0;i<4;i++)expect(Math.abs(actual.dots[i]-sample.ellipsisWhiteBounds[i]),`source${sample.frame} ellipsis ink${i}`).toBeLessThanOrEqual(2);
  const rasters=[];
  if(sample.frame<=1176)for(const region of sample.raster){
   const[x,y,width,height]=region.rect,ink=whiteInk(image,{x,y,width,height},region.threshold),bounds=[ink.left,ink.top,ink.right,ink.bottom];
   // The native label is the carrier "Fake GSM Network"; the browser shows "Phone" by decision, so its right edge and the ascender-driven top differ.
   bounds.forEach((v,i)=>{if(region.name==='carrier'&&(i===1||i===2))return;expect(Math.abs(v-region.bounds[i]),`source${sample.frame} ${region.name}.${i}`).toBeLessThanOrEqual(2)});
   rasters.push({name:region.name,actual:bounds,native:region.bounds});
  }
  results.push({frame:sample.frame,actual,native:{top:sample.footerTop,max:sample.commandMaxGray,dots:sample.ellipsisWhiteBounds},rasters});
 }
 await page.evaluate(()=>window.phoneSuspendProbe());await expect(page.locator('.native-phone>footer')).toHaveCSS('overflow','visible');
 await info.attach('native-Phone-suspend-rasters',{body:JSON.stringify(results,null,2),contentType:'application/json'});
});

test('the actual Start button keeps the native Phone hold, independent bar exit and empty interval',async({page})=>{
 await phone(page);await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 // Chromium's test clock advances in whole milliseconds. Keep the rest-pose
 // assertion inside the native old-frame interval ending at 95.6301 ms.
 const heldMs=Math.floor(source.onsetInterval[0]);
 await navigationButton(page,'Start').dispatchEvent('click');await page.clock.runFor(heldMs);
 expect((await page.locator('.native-phone>footer').boundingBox()).y).toBe(728);
 // Real60Hz delivery can retain the prior raster at the144Hz source sample.
 // Frozen cases above verify its exact pose; this actual-go check allows one
 // display frame and verifies the native bar's independent, unskewed motion.
 await page.clock.runFor(source.onsetInterval[1]-heldMs+1000/60);
 const bar=await page.locator('.native-phone>footer').boundingBox();expect(bar.y).toBeGreaterThanOrEqual(745);expect(bar.y).toBeLessThanOrEqual(775);expect(bar.width).toBe(480);
 await page.clock.runFor(source.emptyInterval[1]-source.onsetInterval[1]);
 await expect(page.locator('.native-phone>header')).toHaveCSS('opacity','0');await expect(page.locator('.home-session')).toBeHidden();
 await page.clock.runFor(1200);await expect(page.locator('.home-session')).toBeVisible();await expect(page.locator('.native-phone>footer')).toHaveCSS('overflow','visible');
});

test('new navigation cancels Phone suspension without leaving a clipped or transformed cached app',async({page})=>{
 await phone(page);await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await navigationButton(page,'Start').dispatchEvent('click');await page.clock.runFor(130);await navigationButton(page,'Search').dispatchEvent('click');await page.clock.runFor(1500);
 await expect(page.locator('.home-session')).toBeHidden();
 expect(await page.locator('.native-phone>footer').evaluate(el=>el.style.overflow)).toBe('');
 expect(await page.locator('.native-phone>header,.native-phone-empty,.native-phone>footer,.native-phone>footer>div').evaluateAll(es=>es.every(el=>!el.style.transform&&!el.style.opacity))).toBe(true);
});

test('live reduced motion finishes every Phone plane and releases shared playback before cancellation',async({page})=>{
 await phone(page);
 await page.evaluate(async()=>{const{playPhoneSuspendExit}=await import('/src/phone-suspend-motion.js');window.phoneSuspendProbe=playPhoneSuspendExit(document.querySelector('.route-session[data-active="true"]'))});
 await page.waitForTimeout(125);await page.emulateMedia({reducedMotion:'reduce'});
 await page.evaluate(()=>window.phoneSuspendProbe.finished);await expect(page.locator('.native-phone>header')).toHaveCSS('opacity','0');
 await page.evaluate(()=>window.phoneSuspendProbe());await expect(page.locator('.native-phone>footer')).toHaveCSS('overflow','visible');await expect(page.locator('.native-phone>header')).toHaveCSS('transform','none');
});
