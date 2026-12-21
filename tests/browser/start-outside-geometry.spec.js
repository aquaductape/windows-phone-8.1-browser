import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/outside-dismiss-profile.json',import.meta.url)));
async function prepare(page){
 await boot(page);
 const box=await page.locator('.native-start-phone').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.locator('.native-start')).toHaveAttribute('data-presented','true');
 await page.waitForTimeout(450);await page.mouse.up();await page.waitForTimeout(150);
 await page.evaluate(async()=>{
  const{captureStartEdit}=await import('/src/start-edit-motion.js');
  const start=document.querySelector('.native-start'),grid=start.querySelector('.native-start-grid'),selected=grid.querySelector('.native-start-selected'),from=selected.getBoundingClientRect(),snapshot=captureStartEdit(grid);
  grid.getAnimations({subtree:true}).forEach(a=>a.cancel());start.dataset.presented='false';selected.classList.remove('native-start-selected');grid.querySelectorAll('[data-tile-control]').forEach(el=>{el.style.visibility='hidden'});
  window.outsideProbe={grid,selected,from,snapshot};
 });
}

test('outside exit retains native independent selected Phone and background Calendar geometry',async({page},info)=>{
 await prepare(page);
 for(const sample of source.samples.filter(row=>[6407,6414,6421,6435].includes(row.frame))){
  await page.evaluate(async frame=>{const{playStartOutsideExit}=await import('/src/start-outside-motion.js'),state=window.outsideProbe;state.player?.cancel();state.player=playStartOutsideExit(state.snapshot,{...state,frame})},sample.elapsedAfterCutMs);
  for(const[id,expected]of [['phone',sample.phoneOpaqueBounds],['calendar',sample.calendarBounds]]){
   const box=await page.locator(`.native-start-${id}`).boundingBox();
   for(const[i,key]of ['x','y','width','height'].entries())expect(Math.abs(box[key]-expected[i]),`native${sample.frame} ${id}.${key}: ${box[key]}, source${expected[i]}`).toBeLessThanOrEqual(2);
  }
  const opacity=await page.locator('.native-start-calendar').evaluate(el=>Number(getComputedStyle(el).opacity));
  expect(Math.abs(opacity*255-sample.calendarRGB[2])).toBeLessThanOrEqual(1.1);
  await expect(page.locator('.native-start-phone')).toHaveCSS('opacity','1');
 }
 await info.attach('original-outside-curve',{body:JSON.stringify({cut:source.presentationCutBoundsAfterReleaseMs,duration:source.durationAfterCutMs,frames:source.samples.map(x=>[x.frame,x.elapsedAfterCutMs,x.phoneOpaqueBounds,x.calendarBounds])}),contentType:'application/json'});
 await page.evaluate(()=>window.outsideProbe.player.cancel());
});

test('outside exit cancellation and reduced motion remove all owned planes without a late restart',async({page})=>{
 await prepare(page);
 await page.evaluate(async()=>{const{playStartOutsideExit}=await import('/src/start-outside-motion.js'),state=window.outsideProbe;state.player=playStartOutsideExit(state.snapshot,{...state,frame:49.7737})});
 expect((await page.locator('.native-start-phone').boundingBox()).width).toBeLessThan(206);
 await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(250);
 for(const[id,y]of [['phone',56],['calendar',500]]){const box=await page.locator(`.native-start-${id}`).boundingBox();expect(box.x).toBeCloseTo(24,1);expect(box.y).toBeCloseTo(y,1);expect(box.width).toBeCloseTo(210,1)}
 await page.evaluate(()=>window.outsideProbe.player.cancel());
});
