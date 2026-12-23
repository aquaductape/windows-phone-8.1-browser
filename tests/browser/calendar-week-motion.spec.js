import {readFileSync} from 'node:fs';
import {test,expect,boot,launch,navigationButton} from './phone.js';
import {readScreenshot} from './png-ink.js';
import {installCalendarClock,contact,advance} from './calendar-clock.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-calendar-audit/week-source-lines.json',import.meta.url)));
const days=page=>page.locator('.calendar-week-day');
const rows=page=>days(page).evaluateAll(cells=>[0,2,4,6].map(i=>cells[i].getBoundingClientRect().top));

async function setup(page){
 await page.clock.setFixedTime(new Date(2026,11,10));await page.emulateMedia({reducedMotion:'reduce'});
 await boot(page);await launch(page,'Calendar','.native-calendar');
 const view=async name=>{await page.getByRole('button',{name:'Choose calendar view'}).click();await page.getByRole('button',{name,exact:true}).click()};
 await view('year');await page.locator('.calendar-year-grid .calendar-mini-caption').filter({hasText:'November'}).click();
 await page.locator('.calendar-month-row').nth(0).locator('button').nth(4).click();await view('week');
 await page.emulateMedia({reducedMotion:'no-preference'});
 await installCalendarClock(page);
}
async function sourcePose(page,kind,frame){
 const checkpoint=source.profiles[kind].find(row=>row.frame===frame),actual=await rows(page);
 const expected=kind==='move'?[198,...checkpoint.rightLines.slice(1,4)]:checkpoint.leftLines;
 actual.forEach((top,i)=>expect(Math.abs(top-expected[i]),`native${frame} row${i}`).toBeLessThanOrEqual(1.05));
}
function grayInk(image,y0,y1){
 const {pixels,width,channels}=image;let count=0,minY=800,maxY=0;
 for(let y=y0;y<y1;y++)for(let x=25;x<116;x++){
  const i=(y*width+x)*channels,a=pixels[i],b=pixels[i+1],c=pixels[i+2];
  if(a<55||a>205||Math.abs(a-b)>3||Math.abs(a-c)>3)continue;
  count++;minY=Math.min(minY,y);maxY=Math.max(maxY,y);
 }
 return{count,minY,maxY};
}
async function rightBorders(page,expected,frame){
 const {pixels,width,channels}=readScreenshot(await page.screenshot()),groups=[];
 for(let y=198;y<728;y++){
  const i=(y*width+470)*channels;
  if(Math.min(pixels[i],pixels[i+1],pixels[i+2])<=80)continue;
  const last=groups.at(-1);if(last&&last.at(-1)===y-1)last.push(y);else groups.push([y]);
 }
 const actual=groups.map(g=>g.reduce((a,b)=>a+b)/g.length);
 expect(actual.length,`native${frame} right border count`).toBe(expected.length);
 actual.forEach((y,i)=>expect(Math.abs(y-expected[i]),`native${frame} right border${i}`).toBeLessThanOrEqual(1.05));
}

test('Week preserves native open, relocation and physical Back holds and original intermediate row poses',async({page},testInfo)=>{
 await setup(page);
 await rightBorders(page,[198,331,463,596],4863);
 await contact(page,days(page).nth(2));
 await advance(page,83.453);await sourcePose(page,'open',4914);
 for(const frame of[4928,4932,4934,4969]){await advance(page,source.profiles.open.find(row=>row.frame===frame).ms);await sourcePose(page,'open',frame)}
 await advance(page,417.8599);
 await rightBorders(page,[198,266,333,595,663],5022);
 await contact(page,days(page).nth(1));await advance(page,432.3401);
 await rightBorders(page,[198,528,595,663],5263);
 await contact(page,days(page).nth(6));
 await advance(page,63.2338);await sourcePose(page,'move',5301);
 // Native5302 holds only the old Tuesday event. The new Sunday label must
 // remain clipped below its moving date cell, even inside the old empty gap.
 expect(grayInk(readScreenshot(await page.screenshot()),490,511).count).toBe(0);
 for(const frame of[5312,5318,5327]){await advance(page,source.profiles.move.find(row=>row.frame===frame).ms);await sourcePose(page,'move',frame)}
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(2);
 await expect(page.locator('.calendar-expanded-events[aria-hidden="true"]')).toHaveAttribute('inert','');
 const image=readScreenshot(await page.screenshot({path:testInfo.outputPath('native-5327-occlusion.png')}));
 // The original5327 contains BOTH old and new fragments, not a crossfade or
 // a new panel sliding down. Moving black day cells mask stationary labels.
 const old=grayInk(image,288,307),next=grayInk(image,490,511);
 expect(old.count).toBeGreaterThan(8);expect(old.maxY).toBeLessThanOrEqual(297);
 expect(next.count).toBeGreaterThan(25);expect(Math.abs(next.minY-497)).toBeLessThanOrEqual(1);expect(Math.abs(next.maxY-506)).toBeLessThanOrEqual(1);
 await rightBorders(page,[198,296,363,431,498],5327);
 await advance(page,432.3401);
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(1);
 await rightBorders(page,[198,266,333,401,468],5407);
 await contact(page,days(page).nth(4));await advance(page,432.3401);
 await rightBorders(page,[198,266,333,401,663],5760);
 await contact(page,navigationButton(page,'Back'));
 await advance(page,88.6184);await sourcePose(page,'close',6027);
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(1);
 await expect(page.locator('.calendar-expanded-events')).toHaveAttribute('aria-hidden','true');
 for(const frame of[6042,6048,6074]){await advance(page,source.profiles.close.find(row=>row.frame===frame).ms);await sourcePose(page,'close',frame)}
 await advance(page,423.0038);await expect(page.locator('.calendar-expanded-events')).toHaveCount(0);
 await rightBorders(page,[198,331,463,596],6136);
 await expect(page.locator('.calendar-week-mini')).toBeVisible();
});

test('Week interruption snapshots current poses, cancels retiring text, and reduced motion completes synchronously',async({page})=>{
 await setup(page);await contact(page,days(page).nth(1));await advance(page,417.8599);
 await contact(page,days(page).nth(6));await advance(page,97.96);
 const interrupted=await rows(page);
 await contact(page,days(page).nth(4));await advance(page,63.2338);
 expect(await rows(page)).toEqual(interrupted);
 await advance(page,432.3401);
 expect(await rows(page)).toEqual([198,265.5,333,662.5]);
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(1);
 // Back during an unfinished expansion must cancel that request and close
 // from its current geometry; no callback may restore the retired selection.
 await contact(page,days(page).nth(6));await advance(page,97.96);
 const beforeBack=await rows(page);await contact(page,navigationButton(page,'Back'));await advance(page,88.6184);
 expect(await rows(page)).toEqual(beforeBack);
 await advance(page,423.0038);expect(await rows(page)).toEqual([198,330.5,463,595.5]);
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(0);
 await page.emulateMedia({reducedMotion:'reduce'});
 await contact(page,days(page).nth(2));expect(await rows(page)).toEqual([198,265.5,595,662.5]);
 await contact(page,navigationButton(page,'Back'));expect(await rows(page)).toEqual([198,330.5,463,595.5]);
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(0);
 expect(await page.evaluate(()=>window.calendarClock.pending())).toBe(0);
});
