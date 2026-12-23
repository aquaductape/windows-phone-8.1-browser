import {test,expect,boot,launch,navigationButton} from './phone.js';
import {readScreenshot} from './png-ink.js';

// Native Calendar week view, 2026-12-11 (recordings 239b26b1 same-row/open/Back, 04fd5a17 same-row slide,
// 246094cd cross-row, 8d804aa0 right-column day). The demo date is Friday, Dec 11; Saturday is the right-hand cell.
// Per-60fps-frame offsets (native px) are literal copies of the measured source frames, not of src/calendar-week.js.
const SLIDE=[88,64,47,35,25,19,14,10,7,5,4,3,2,2,1,1,1,0];
const RISE=[241,185,141,108,84,64,49,38,29,22,17,13,10,8,6,4,2,1,0];
const DROP=[0,1,1,2,3,5,8,17,17,25,53,113,165];
const FRAME=1000/60;
const event=(id,subject,day,extra={})=>({id,subject,location:'',date:`2026-11-${day}`,allDay:true,time:[12,0,0],chosen:{},occurs:0,calendar:'Calendar - Microsoft account',private:false,description:'',attendees:[],...extra});
const friday=event(1,'Asdtghjnbvctgyui',11),saturday=event(2,'Saturday test',12);

async function calendar(page,events=[friday,saturday]){
 await page.clock.setFixedTime(new Date(2026,11,11,12));
 await page.addInitScript(items=>localStorage.setItem('phone.calendar.events',JSON.stringify(items)),events);
 await boot(page);await launch(page,'Calendar','.native-calendar');
}
const cell=(page,name)=>page.locator('.calendar-week-day').filter({hasText:name});
const activeRows=page=>page.locator('.calendar-expanded-events:not([aria-hidden])');
const button=(page,name)=>page.getByRole('button',{name,exact:true});

// Samples a probe function on every animation frame while the action runs.
async function trace(page,action,probe,wait=700){
 await page.evaluate(`window.__probe=${probe};window.__trace=[];window.__tracing=true;const t0=performance.now();const tick=()=>{window.__trace.push({t:performance.now()-t0,...window.__probe()});if(window.__tracing)requestAnimationFrame(tick)};requestAnimationFrame(tick)`);
 await action();await page.waitForTimeout(wait);
 return page.evaluate(()=>{window.__tracing=false;return window.__trace});
}
// Pauses the element's running animation and reads its transform at each source frame.
const framesOf=(page,selector,axis,count)=>page.evaluate(({selector,axis,count,frame})=>{
 const animation=document.querySelector(selector).getAnimations()[0];
 if(!animation)return null;
 animation.pause();
 return Array.from({length:count},(_,i)=>{animation.currentTime=i*frame;const m=new DOMMatrixReadOnly(getComputedStyle(document.querySelector(selector)).transform);return axis==='x'?m.m41:m.m42});
},{selector,axis,count,frame:FRAME});

// The bottom border pixel row of a week cell, read from a real screenshot.
async function bottomLine(page,name){
 const box=await cell(page,name).evaluate(c=>{const r=c.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),bottom:r.bottom}});
 const {pixels,width,channels}=readScreenshot(await page.screenshot());
 let bright=0;
 for(let y=Math.floor(box.bottom)-2;y<=Math.floor(box.bottom);y++)bright=Math.max(bright,pixels[(y*width+box.x)*channels]);
 return bright>150;
}
const clipOf=(page,name)=>cell(page,name).evaluate(c=>c.style.clipPath);

for(const first of ['FRI','SAT']){
 const other=first==='FRI'?'SAT':'FRI';
 test(`switching between ${first} and ${other} keeps the closed neighbor's bottom line, however often (native 239b26b1 y401)`,async({page})=>{
  await calendar(page);
  const order=[first,other,first,other,first];
  for(const name of order){
   await cell(page,name).click();await page.waitForTimeout(550);// the 431ms expansion has finished
   const neighbor=name==='FRI'?'SAT':'FRI';
   // The open day is open at the bottom; its neighbor in the row always keeps its line and has no leftover clip.
   expect(await bottomLine(page,neighbor),`${neighbor} bottom line under open ${name}`).toBe(true);
   expect(await bottomLine(page,name),`open ${name} has no bottom line`).toBe(false);
   await expect.poll(()=>clipOf(page,neighbor),{message:`${neighbor} after opening ${name}`}).toBe('');
   await expect.poll(()=>clipOf(page,name)).toMatch(/^inset\(/);
  }
  // Closing leaves both cells whole as well.
  await cell(page,order.at(-1)).click();await page.waitForTimeout(550);
  await expect.poll(()=>clipOf(page,first)).toBe('');
  await expect.poll(()=>clipOf(page,other)).toBe('');
  expect(await bottomLine(page,first)).toBe(true);expect(await bottomLine(page,other)).toBe(true);
 });
}

test('a cross-row move and a Back leave no stale clip on the days that closed',async({page})=>{
 await calendar(page);
 for(const name of ['THU','SAT','MON','FRI'])await cell(page,name).click();
 await page.waitForTimeout(550);
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(1);
 for(const name of ['MON','TUE','WED','THU','SAT','SUN'])await expect.poll(()=>clipOf(page,name),{message:name}).toBe('');
 await navigationButton(page,'Back').click();await page.waitForTimeout(550);
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(0);
 for(const name of ['MON','TUE','WED','THU','FRI','SAT','SUN'])await expect.poll(()=>clipOf(page,name),{message:name}).toBe('');
});

// Native 04fd5a17 frame 120: "Asdtghjnbvctgyui" is whole, caps from y416, descenders to y436, left edge at x23.
// The rows start above and left of their list box and the descenders hang below it, so the list's clip may only
// bound the top, at the bottom of the day cell above it.
for(const name of ['FRI','SAT'])test(`${name}'s open event row is not clipped at its caps, descenders or left edge`,async({page})=>{
 await calendar(page);
 await cell(page,name).click();await page.waitForTimeout(550);
 const g=await page.evaluate(()=>{
  const list=document.querySelector('.calendar-expanded-events:not([aria-hidden])'),row=list.querySelector('.calendar-event-row');
  const day=[...document.querySelectorAll('.calendar-week-day')].find(c=>c.style.clipPath);
  const [t,r=t,b=t,l=r]=getComputedStyle(list).clipPath.match(/-?[\d.]+px/g).map(parseFloat);
  const box=list.getBoundingClientRect(),text=row.getBoundingClientRect(),cellBox=day.getBoundingClientRect();
  const cellCut=parseFloat(day.style.clipPath.match(/-?[\d.]+px/g)?.at(-1)||0);
  return {clip:{top:box.top+t,right:box.right-r,bottom:box.bottom-b,left:box.left+l},row:{top:text.top,right:text.right,bottom:text.bottom,left:text.left,height:text.height},cellBottom:cellBox.bottom-cellCut};
 });
 expect(g.clip.top,'clip top at or above the row').toBeLessThanOrEqual(g.row.top);
 expect(g.clip.left,'clip left at or left of the row').toBeLessThanOrEqual(g.row.left);
 expect(g.clip.right).toBeGreaterThanOrEqual(g.row.right);
 expect(g.clip.bottom,'descender room below the row').toBeGreaterThanOrEqual(g.row.bottom+g.row.height);
 // The top edge still follows the open day's visible bottom, so rows stay hidden under moving cells.
 expect(Math.abs(g.clip.top-g.cellBottom)).toBeLessThan(1);
});

test('rows slide in from the tapped cell when the open day changes within a row (native 04fd5a17 frames 69-88, 166-184)',async({page})=>{
 await calendar(page);
 const rows=`()=>{const r=document.querySelector('.calendar-expanded-events:not([aria-hidden]) .calendar-event-row');return{x:r?r.getBoundingClientRect().x:null,panels:document.querySelectorAll('.calendar-expanded-events').length}}`;
 // Opening from collapsed reveals the rows vertically in place, for either column.
 for(const name of ['FRI','SAT']){
  const opened=await trace(page,()=>cell(page,name).click(),rows,550);
  for(const sample of opened)if(sample.x!==null)expect(sample.x,`${name} opened from collapsed`).toBeCloseTo(23,0);
  expect(await activeRows(page).evaluate(e=>e.getAnimations().length),`${name} from collapsed does not slide`).toBe(0);
  await cell(page,name).click();await expect(page.locator('.calendar-expanded-events')).toHaveCount(0);await page.waitForTimeout(500);
 }
 await cell(page,'FRI').click();await page.waitForTimeout(550);
 // Tapping the right cell: the old rows vanish at once and the new ones start 88px to the right.
 await cell(page,'SAT').click();
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(1);
 expect(await framesOf(page,'.calendar-expanded-events:not([aria-hidden])','x',SLIDE.length)).toEqual(SLIDE.map(v=>expect.closeTo(v,0)));
 await page.waitForTimeout(500);
 expect((await activeRows(page).locator('.calendar-event-row').boundingBox()).x).toBeCloseTo(23,0);
 // Tapping the left cell mirrors it: 88px to the left, with the text clipped at the display edge.
 await cell(page,'FRI').click();
 await expect(page.locator('.calendar-expanded-events')).toHaveCount(1);
 expect(await framesOf(page,'.calendar-expanded-events:not([aria-hidden])','x',SLIDE.length)).toEqual(SLIDE.map(v=>expect.closeTo(-v,0)));
 await page.waitForTimeout(500);
 expect((await activeRows(page).locator('.calendar-event-row').boundingBox()).x).toBeCloseTo(23,0);
 // Real time: monotonic and settled within ~300ms, no opacity change.
 const real=await trace(page,()=>cell(page,'SAT').click(),rows);
 // The probe starts before the click: the slide begins at the first sample that left x23 (88px right of it).
 const all=real.map(r=>r.x).filter(x=>x!==null),xs=all.slice(all.findIndex(x=>x>23.5));
 expect(xs[0]).toBeGreaterThan(23+40);
 for(let i=1;i<xs.length;i++)expect(xs[i]).toBeLessThanOrEqual(xs[i-1]+.01);
 expect(xs.at(-1)).toBeCloseTo(23,0);
 expect(await activeRows(page).evaluate(e=>getComputedStyle(e).opacity)).toBe('1');
});

test('the "no events" note and cross-row moves do not slide',async({page})=>{
 await calendar(page);
 await cell(page,'MON').click();await page.waitForTimeout(550);
 await cell(page,'TUE').click();
 await expect(activeRows(page).getByText('no events')).toBeVisible();
 expect(await activeRows(page).evaluate(e=>e.getAnimations().length)).toBe(0);
 expect((await activeRows(page).getByText('no events').boundingBox()).x).toBeCloseTo(25,0);
 await page.waitForTimeout(550);
 // Wed/Thu -> Fri/Sat and Sat -> Thu change rows: the rows are revealed vertically at x23.
 await cell(page,'THU').click();await page.waitForTimeout(550);
 await cell(page,'SAT').click();
 expect(await activeRows(page).evaluate(e=>e.getAnimations().length)).toBe(0);
 await page.waitForTimeout(550);
 await cell(page,'FRI').click();
 expect(await activeRows(page).evaluate(e=>e.getAnimations().length)).toBe(1);
});

for(const [name,subject] of [['FRI','Asdtghjnbvctgyui'],['SAT','Saturday test']]){
 test(`opening ${name}'s event swaps the commands, rises the details page, and Back restores the same open day (native 239b26b1/8d804aa0)`,async({page})=>{
  await calendar(page);
  await cell(page,name).click();await page.waitForTimeout(550);
  const row=activeRows(page).locator('.calendar-event-row');
  const box=await row.boundingBox();
  const state=`()=>{const d=document.querySelector('.calendar-details');return{page:!!d,top:d?d.getBoundingClientRect().top:null,hidden:getComputedStyle(document.querySelector('.calendar-projection')).visibility==='hidden',command:document.querySelector('.calendar-command').getAttribute('aria-label')}}`;
  const rest=await row.evaluate(e=>getComputedStyle(e).transform);
  // Press near x90: the row tilts in and stays tilted while the finger is down (native seq 10.65).
  const ink=async()=>{
   const {pixels,width,channels}=readScreenshot(await page.screenshot());let left=999;
   for(let y=Math.floor(box.y);y<box.y+box.height;y++)for(let x=0;x<300;x++){const i=(y*width+x)*channels;if(pixels[i+2]>pixels[i]+80&&pixels[i+2]>150)left=Math.min(left,x)}
   return left;
  };
  const resting=await ink();
  await page.mouse.move(90,box.y+box.height/2);await page.mouse.down();await page.waitForTimeout(120);
  const pressed=await ink();
  expect(pressed-resting,'press tilt pushes the left edge in about 7px').toBeGreaterThanOrEqual(5);expect(pressed-resting).toBeLessThanOrEqual(9);
  expect(await row.evaluate(e=>getComputedStyle(e).transform)).not.toBe(rest);
  const samples=await trace(page,()=>page.mouse.up(),state,900);
  // The app bar swaps its commands while the week view is still on screen, then the view goes and the page rises.
  const swapped=samples.findIndex(s=>s.command==='Edit event'),shown=samples.findIndex(s=>s.page);
  expect(swapped,'commands swap').toBeGreaterThanOrEqual(0);expect(shown,'page appears').toBeGreaterThan(swapped);
  expect(samples[swapped].hidden,'week view still visible when the commands swap').toBe(false);
  expect(samples[shown].hidden,'week view is gone once the page appears').toBe(true);
  expect(samples[shown].t-samples[swapped].t,'commands lead the page by ~13 frames').toBeGreaterThan(120);
  const tops=samples.slice(shown).map(s=>s.top),top=tops.at(-1);
  expect(tops[0]-top,'first visible offset (native +241)').toBeGreaterThan(100);
  for(let i=1;i<tops.length;i++)expect(tops[i]).toBeLessThanOrEqual(tops[i-1]+.01);
  await expect(page.locator('.calendar-details')).toHaveCSS('transform','none');
  await expect(page.locator('.calendar-details h2')).toHaveText(subject);
  // The row's press ended: it is back at rest under the hidden week view.
  expect(await row.evaluate(e=>getComputedStyle(e).transform)).toBe(rest);
  // Back: the page drops accelerating, then the week returns at once with the same day open.
  await navigationButton(page,'Back').click();
  expect(await framesOf(page,'.calendar-details','y',DROP.length)).toEqual(DROP.map(v=>expect.closeTo(v,0)));
  await expect(page.locator('.calendar-details')).toHaveCount(0);
  await expect(page.locator('.calendar-projection')).toHaveCSS('visibility','visible');
  await expect(page.locator('.calendar-week-selected')).toContainText(name);
  await expect(activeRows(page).locator('.calendar-event-row b')).toHaveText(subject);
  expect((await row.boundingBox()).x).toBeCloseTo(23,0);
  await expect(button(page,'Today')).toBeVisible();
 });
}

test('the details page rises by the measured frames',async({page})=>{
 await calendar(page);
 await cell(page,'FRI').click();await page.waitForTimeout(550);
 await activeRows(page).locator('.calendar-event-row').click();
 await expect(page.locator('.calendar-details')).toBeVisible();
 expect(await framesOf(page,'.calendar-details','y',RISE.length)).toEqual(RISE.map(v=>expect.closeTo(v,0)));
});

test('Day and Month view event rows open the same details page and Back returns to the view',async({page})=>{
 await calendar(page,[event(3,'Dentist',11,{allDay:false,time:[2,0,1]})]);
 await cell(page,'FRI').click();await page.waitForTimeout(550);
 await button(page,'Choose calendar view').click();await button(page,'day').click();
 await page.locator('.calendar-day-event').click();
 await expect(page.locator('.calendar-details')).toBeVisible();
 expect((await framesOf(page,'.calendar-details','y',2))[0]).toBeCloseTo(241,0);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.calendar-details')).toHaveCount(0);
 await expect(page.locator('.calendar-day-event')).toBeVisible();
 await button(page,'Choose calendar view').click();await button(page,'month').click();await page.waitForTimeout(900);
 await page.locator('.calendar-month-row>button:not(.outside)').filter({has:page.locator('span',{hasText:/^11$/})}).click();
 await page.locator('.calendar-month-events .calendar-event-row').click();
 await expect(page.locator('.calendar-details')).toBeVisible();
 expect((await framesOf(page,'.calendar-details','y',2))[0]).toBeCloseTo(241,0);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.calendar-details')).toHaveCount(0);
 await expect(page.locator('.calendar-month-events .calendar-event-row')).toBeVisible();
});

test('Back during the commands swap cancels opening, and reduced motion opens and closes at once',async({page})=>{
 await calendar(page);
 await cell(page,'FRI').click();await page.waitForTimeout(550);
 await activeRows(page).locator('.calendar-event-row').click();
 await navigationButton(page,'Back').click();
 await page.waitForTimeout(700);
 await expect(page.locator('.calendar-details')).toHaveCount(0);
 await expect(button(page,'Today')).toBeVisible();await expect(page.locator('.calendar-week-selected')).toContainText('FRI');
 await page.emulateMedia({reducedMotion:'reduce'});
 await activeRows(page).locator('.calendar-event-row').click();
 await expect(page.locator('.calendar-details')).toBeVisible();
 expect(await page.locator('.calendar-details').evaluate(e=>e.getAnimations().length)).toBe(0);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.calendar-details')).toHaveCount(0);
 await expect(page.locator('.calendar-week-selected')).toContainText('FRI');
});
