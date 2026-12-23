import {readFileSync} from 'node:fs';
import {test,expect,boot,settled,navigationButton} from './phone.js';
import {readScreenshot} from './png-ink.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/theme-resume-audit/independent-quads.json',import.meta.url)));
const lightBackdrop=JSON.parse(readFileSync(new URL('../fixtures/measurements/theme-resume-audit/light-backdrop.json',import.meta.url)));

test('global Start departure and whole Theme arrival retain native Phone/photo bounds',async({page})=>{
 for(const phase of ['exit','entry']){
  await boot(page,phase==='exit'?'/':'/?inspect=settings&view=theme');
  for(const sample of source.samples.filter(row=>row.phase===phase)){
   await page.evaluate(async({phase,time})=>{
    window.resumeProbe?.();const {playThemeResume,themeResumeTiming}=await import('/src/theme-resume-motion.js');
    window.resumeProbe=playThemeResume(phase,document,{frame:time-(phase==='entry'?themeResumeTiming.cut:0)});
   },{phase,time:sample.elapsedAfterReleaseMs});
   const box=await page.locator(phase==='exit'?'.native-start-phone':'.setting-start-photo>div').boundingBox();
   const expected=sample.opaquePixelBounds;
   [box.x,box.y,box.width,box.height].forEach((value,i)=>expect(Math.abs(value-expected[i]),`Original native${sample.frame} bound${i}`).toBeLessThanOrEqual(3));
  }
  await page.evaluate(()=>window.resumeProbe?.());
 }
});

for(const scrolled of [false,true])test(`the Back button resumes ${scrolled?'scrolled':'top'} Theme with all controls at native rest`,async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');
 const session=page.locator('.route-session[data-active="true"]'),scroll=session.locator('.native-settings-scroll');
 if(scrolled)await scroll.evaluate(el=>{el.scrollTop=el.scrollHeight});
 const original=await session.locator('.native-settings').elementHandle();
 await navigationButton(page,'Start').click();await expect(page.locator('.home-session')).toBeVisible();await settled(page);
 await navigationButton(page,'Back').click();await expect(session.locator('.native-setting-theme')).toBeVisible();await settled(page);
 expect(await original.evaluate(el=>el===document.querySelector('.route-session[data-active="true"] .native-settings'))).toBe(true);
 expect(await scroll.evaluate(el=>el.scrollTop)).toBe(0);
 const photo=await session.locator('.setting-start-photo').evaluate(el=>({opacity:getComputedStyle(el).opacity,transform:getComputedStyle(el).transform}));
 expect(photo).toEqual({opacity:'1',transform:'none'});
 await expect(page.locator('.setting-start-photo>div')).toHaveCSS('opacity','1');
});

for(const interruptedAt of [50,550])test(`the Start button cancels Theme resume at${interruptedAt}ms without a stale later arrival`,async({page})=>{
 await page.clock.install();await boot(page,'/?inspect=settings&view=theme');
 await navigationButton(page,'Start').click();await page.clock.runFor(1200);await settled(page);
 await navigationButton(page,'Back').click();await page.clock.runFor(interruptedAt);
 await navigationButton(page,'Start').click();await page.clock.runFor(1500);
 await expect(page.locator('.home-session')).toBeVisible();
 await expect(page.locator('.route-session[data-active="true"] .native-setting-theme')).toHaveCount(0);
 await settled(page);
});

test('light Theme resume retains the native white empty hold beneath its stationary tray',async({page})=>{
 await page.clock.install();await boot(page,'/?inspect=settings&view=theme');
 await page.locator('.setting-choice').first().click();
 await page.getByRole('dialog',{name:'BACKGROUND',exact:true}).getByRole('button',{name:'light',exact:true}).click();
 await page.clock.runFor(350);
 await navigationButton(page,'Start').click();await page.clock.runFor(1200);await settled(page);
 await navigationButton(page,'Back').click();await page.clock.runFor(300);
 const image=readScreenshot(await page.locator('.display').screenshot()),offset=(400*image.width+240)*image.channels;
 expect([...image.pixels.subarray(offset,offset+3)]).toEqual(lightBackdrop.rgb);
 // Home is hidden after the cut; the incoming white page leaves its right
 // edge uncovered, which must retain the source's white stationary backdrop.
 await page.clock.runFor(250);
 await expect(page.locator('.home-session')).toBeHidden();
 const incoming=readScreenshot(await page.locator('.display').screenshot()),edge=(400*incoming.width+479)*incoming.channels;
 expect([...incoming.pixels.subarray(edge,edge+3)]).toEqual(lightBackdrop.rgb);
 await page.clock.runFor(350);await settled(page);
});
