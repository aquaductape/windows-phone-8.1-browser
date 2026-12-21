import {readFileSync} from 'node:fs';
import {test,expect,boot,launch} from './phone.js';
import {installCalendarClock,contact,advance} from './calendar-clock.js';
import {replayPointerPath} from './replay-pointer-path.js';
import {readScreenshot,whiteInk} from './png-ink.js';

const scenario=JSON.parse(readFileSync(new URL('../replay/fixtures/da739b92dd4a4c32a5be912b23740f7d.json',import.meta.url),'utf8'));
const ink=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-calendar-audit/checkpoint-ink.json',import.meta.url),'utf8'));
const rects=locator=>locator.evaluateAll(elements=>elements.map(el=>{const r=el.getBoundingClientRect();return{top:r.top,left:r.left,width:r.width,height:r.height}}));
const monthSelections=new Map([[13,[19,[-69,0,69,392,461]]],[14,[9,[0,69,392,461,530]]],[15,[5,[0,323,392,461,530]]],[16,[7,[0,323,392,461,530]]],[17,[18,[-69,0,69,392,461]]],[18,[15,[-69,0,69,392,461]]],[19,[10,[0,69,392,461,530]]],[20,[5,[0,323,392,461,530]]]]);
const weekSelections=new Map([[23,2],[24,3],[25,1],[26,6],[27,6],[28,5],[29,4],[30,4]]);

test('DA native contacts preserve Month selections, the Year drilldown, Week expansion and both Back actions',async({page},testInfo)=>{
 test.setTimeout(65000);
 // Native setup is Dec10,2026. Bootstrap the already-launched Calendar only;
 // the full recording runner separately owns Start scroll and cold launch.
 await page.clock.setFixedTime(new Date(2026,11,10,13,20));
 await boot(page);
 await launch(page,'Calendar','.native-calendar');
 const samples=[];
 for(let number=5;number<=32;number++)await test.step(`native step${number}`,async()=>{
  const step=scenario.steps[number-1],observation=step.checkpoints.find(cp=>cp.stage==='post_input_observation'),path=step.points.map(([x,y,ms])=>[ms,x,y]);
  await replayPointerPath(page,path);
  // Retain the observation offset after each original contact. Idle gaps are
  // omitted here; the full replay artifact retains the absolute input clock.
  await page.waitForTimeout(Math.max(0,observation.videoTimeMs-step.endMs));
  const heading=page.locator('.calendar-heading-item.selected');
  if(number>=5&&number<=7){
   await expect(heading).toHaveText('this week');
   await expect(page.locator('.calendar-expanded-events')).toBeVisible();
   expect((await rects(page.locator('.calendar-week-day')))[3].top).toBeCloseTo(265.5,1);
  }
  if(number===9||number===12){
   await expect(heading).toHaveText(number===9?'december':'november');
   await expect(page.locator('.calendar-header>p')).toHaveText('2026');
   expect((await rects(page.locator('.calendar-month-row'))).map(r=>r.top)).toEqual([198,267,336,405,474]);
   await expect(page.locator('.calendar-month-row>button')).toHaveCount(35);
   await page.screenshot({path:testInfo.outputPath(`native-${observation.frameIndex}.png`)});
  }
  if(number===11){
   await expect(heading).toHaveText('2026');
   await expect(page.locator('.calendar-body-year .calendar-mini-month')).toHaveCount(12);
   const image=readScreenshot(await page.screenshot({path:testInfo.outputPath(`native-${observation.frameIndex}.png`)}));
   // Source January caption x10,y161..67,177. DirectWrite and Chromium have
   // different one-pixel glyph antialiasing at this fractional native size.
   const caption=whiteInk(image,{x:0,y:154,width:160,height:28},120);
   for(const [edge,value] of Object.entries({left:10,top:161,right:67,bottom:177}))expect(Math.abs(caption[edge]-value)).toBeLessThanOrEqual(1);
  }
  if(monthSelections.has(number)){
   const [date,tops]=monthSelections.get(number);
   await expect(heading).toHaveText('november');
   await expect(page.locator('.calendar-month-row>button.selected>span')).toHaveText(String(date));
   const rows=await rects(page.locator('.calendar-month-row'));
   rows.forEach((r,i)=>expect(r.top).toBeCloseTo(198+tops[i],0));
  }
  if(number===22){await expect(heading).toHaveText('november 2');await expect(page.locator('.calendar-week-mini')).toBeVisible()}
  if(weekSelections.has(number)){
   const index=weekSelections.get(number),row=Math.floor(index/2),rows=await rects(page.locator('.calendar-week-day'));
   rows.forEach((r,i)=>expect(r.top).toBeCloseTo(198+Math.floor(i/2)*67.5+(Math.floor(i/2)>row?262:0),1));
   await expect(page.locator('.calendar-expanded-events')).toBeVisible();
  }
  if(number===31){await expect(page.locator('.calendar-expanded-events')).toHaveCount(0);await expect(page.locator('.calendar-week-mini')).toBeVisible();await expect(heading).toHaveText('november 2')}
  if(number===32)await expect(page.locator('.native-calendar')).toHaveCount(0);
  if(ink[observation.frameIndex]){
   const {region,threshold,bounds,pixelSha256}=ink[observation.frameIndex];
   expect(pixelSha256).toBe(observation.pixelSha256);
   const image=readScreenshot(await page.screenshot({path:testInfo.outputPath(`native-${observation.frameIndex}.png`)})),actual=whiteInk(image,region,threshold);
   for(const edge of ['top','left','right','bottom'])expect(actual[edge]).toBeCloseTo(bounds[edge],0);
   samples.push({frame:observation.frameIndex,region,native:bounds,browser:actual});
  }
 });
 await testInfo.attach('independent-native-ink-comparisons',{body:JSON.stringify(samples,null,2),contentType:'application/json'});
});

test('Calendar Year drilldown and Month expansion retain their native hold, turn and release phases',async({page})=>{
 await page.clock.setFixedTime(new Date(2026,11,10,13,20));
 await page.emulateMedia({reducedMotion:'reduce'});
 await boot(page);
 await launch(page,'Calendar','.native-calendar');
 await page.getByRole('button',{name:'Choose calendar view'}).click();
 await page.getByRole('button',{name:'year',exact:true}).click();
 await page.locator('.calendar-year-grid').waitFor();
 await page.emulateMedia({reducedMotion:'no-preference'});
 await installCalendarClock(page);

 // Original contact 12, native (222,623), held 139.0745ms.
 await page.mouse.move(222,623);await page.mouse.down();await advance(page,139.0745);
 await expect(page.locator('.calendar-retiring')).toHaveCount(0);
 await page.evaluate(()=>window.calendarClock.begin());await page.mouse.up();
 await advance(page,100);
 const year=page.locator('.calendar-retiring');
 await expect(year.locator('.calendar-year-grid')).toBeVisible();
 await expect(year.locator('.calendar-view-menu')).toHaveCount(0);
 expect(await year.evaluate(el=>new DOMMatrixReadOnly(getComputedStyle(el).transform).m41)).toBe(0);
 await advance(page,218.66); // DA3186, last outgoing Year.
 await expect(year.locator('.calendar-year-grid')).toBeVisible();
 await advance(page,225.6139); // DA3187, first incoming Month.
 await expect(year).toHaveCount(0);
 await expect(page.locator('.calendar-month-grid')).toBeVisible();

 const fits=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-calendar-audit/year-to-month-homographies.json',import.meta.url),'utf8'));
 const corners=[[0,198],[480,198],[0,543],[480,543]];
 for(const row of fits.filter(row=>row.fits.month?.inliers>=80)){
  await advance(page,row.ms);
  const actual=await page.locator('.calendar-projection').evaluate((el,points)=>{
   const matrix=new DOMMatrixReadOnly(getComputedStyle(el).transform);
   return points.map(([x,y])=>{const p=matrix.transformPoint({x,y:y-32,z:0,w:1});return [p.x/p.w,32+p.y/p.w]});
  },corners);
  const [a,b,c,d,e,f,g,h,i]=row.fits.month.H.flat();
  for(const [j,[x,y]] of corners.entries()){
   const w=g*x+h*y+i;
   expect(Math.hypot(actual[j][0]-(a*x+b*y+c)/w,actual[j][1]-(d*x+e*y+f)/w),`DA${row.frame} corner ${x},${y}`).toBeLessThan(1.3);
  }
 }
 await advance(page,635.4018); // DA3246, first settled grid.
 await expect(page.locator('.calendar-projection')).toHaveCSS('transform','none');
 await expect(page.locator('.calendar-heading-item.selected')).toHaveText('november');
 await contact(page,page.locator('.calendar-month-row').nth(2).locator('button').nth(4));
 await advance(page,32);
 expect((await rects(page.locator('.calendar-month-row')))[4].top).toBeCloseTo(474,1);
 await advance(page,132);
 const moving=(await rects(page.locator('.calendar-month-row')))[4].top;
 expect(moving).toBeGreaterThan(580);expect(moving).toBeLessThan(620);
 await advance(page,432);
 expect((await rects(page.locator('.calendar-month-row')))[4].top).toBeCloseTo(659,1);
});
