import {test,expect,boot,launch,navigationButton} from './phone.js';
import {installCalendarClock,contact,advance} from './calendar-clock.js';
import {readScreenshot} from './png-ink.js';
import {monthStart,monthDuration} from '../../src/calendar-grid.js';

// 2026-12-12 re-exploration: Day opening, Month transitions (native 697237a2, 17348eb0), the Week mini month, collapsed Week subjects,
// Year digits and the NEW EVENT page from Year (e2af9269).
const events=[{id:1,subject:'Cg hermit',location:'',date:'2026-11-11',allDay:true,time:[12,0,0],chosen:{},occurs:0,calendar:'Calendar - Microsoft account',private:false,description:'',attendees:[]}];
const tops=locator=>locator.evaluateAll(els=>els.map(el=>el.getBoundingClientRect().top));
async function open(page,when,items=events){
 await page.addInitScript(items=>{if(!sessionStorage.getItem('seeded')){localStorage.setItem('phone.calendar.events',JSON.stringify(items));sessionStorage.setItem('seeded','1')}},items);
 await page.clock.setFixedTime(when);await page.emulateMedia({reducedMotion:'reduce'});
 await boot(page);await launch(page,'Calendar','.native-calendar');
}
const view=async(page,name)=>{await page.getByRole('button',{name:'Choose calendar view'}).click();await page.getByRole('button',{name,exact:true}).click()};

test('Day opens on today at 12 AM at 1:09 AM, with the native header and pivot (native/day-today.png)',async({page})=>{
 await open(page,new Date(2026,11,12,1,9));await view(page,'day');
 await expect(page.locator('.calendar-header>p')).toHaveText('SATURDAY, DECEMBER 12, 2026');
 await expect(page.locator('.calendar-heading-item.selected')).toHaveText('today');
 await expect(page.locator('.calendar-heading-item').nth(2)).toHaveText('tomorrow');
 expect(await page.locator('.calendar-day-scroll').evaluate(el=>el.scrollTop)).toBe(0);
 // native: the 12 AM line is y199-200 and the following hour lines are 67.2 px apart (266 333 401 468 535 602 669)
 const hours=await tops(page.locator('.calendar-hour'));
 expect(hours[0]).toBeCloseTo(199,0);expect(hours[1]).toBeCloseTo(266.2,0);expect(hours[7]).toBeCloseTo(669.4,0);
 await expect(page.locator('.calendar-hour>span').first()).toHaveText('12 AM');
});

test('Day opens four hours above the current time (5:03 PM shows 1 PM first, XDE frame 450)',async({page})=>{
 await open(page,new Date(2026,11,12,17,3));await view(page,'day');
 expect(await page.locator('.calendar-day-scroll').evaluate(el=>el.scrollTop)).toBeCloseTo(877,0);
 const hours=await tops(page.locator('.calendar-hour'));
 // frame 450: the 2 PM top line is y262-263 and the 8 PM line y665-666
 expect(hours[14]).toBeCloseTo(262.8,0);expect(hours[20]).toBeCloseTo(666,0);
});

async function month(page){
 await open(page,new Date(2026,11,12,13,0));await view(page,'month');
 await expect(page.locator('.calendar-month-row')).toHaveCount(5);
 await page.emulateMedia({reducedMotion:'no-preference'});await installCalendarClock(page);
}
const cell=(page,index)=>page.locator('.calendar-month-row>button').nth(index);
const panelBox=async panel=>panel.evaluate(el=>({top:el.getBoundingClientRect().top,visible:parseFloat(el.style.getPropertyValue('--visible')),shown:el.style.visibility!=='hidden',text:el.textContent}));

test('Month rows follow the original frames: open, same-week switch, move to another week with scroll, close',async({page})=>{
 test.setTimeout(60000);
 await month(page);
 const rows=page.locator('.calendar-month-row');
 // The Fri 11 event is a 15x1 accent dash 10 px under the cell's top line (native 00214_1486.3: y531 x390-404).
 const dash=await page.locator('.calendar-month-row').nth(1).locator('button').nth(5).locator('small').evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height,c:getComputedStyle(el).backgroundColor}});
 expect(Math.abs(dash.x-390)).toBeLessThan(1);expect(dash.w).toBeCloseTo(15,0);expect(dash.h).toBeCloseTo(1,0);expect(Math.abs(dash.y-277)).toBeLessThan(1);expect(dash.c).toBe('rgb(62, 101, 255)');
 // Open Mon 30: first native frame has row 2 at 267+254*.2362=327, then 373 408 434 455 471 ... (697237a2, original frame times)
 await contact(page,cell(page,1));
 for(const [ms,y] of [[0,327],[13.9,373],[27.8,408],[55.6,455],[90.3,483],[145.9,508],[257,520]]){
  await advance(page,monthStart.open+ms);
  expect(Math.abs((await tops(rows))[1]-y),`${ms} ms after the first frame (native row ${y})`).toBeLessThan(1.2);
 }
 await advance(page,monthDuration('open')+20);
 expect(await tops(rows)).toEqual([198,521,590,659,728]);
 // the note is fully opaque and sits at the panel top + 23 (native "no events" y294)
 const note=page.locator('.calendar-month-events').first();
 await expect(note).toHaveText('no events');
 expect((await note.evaluate(el=>getComputedStyle(el).opacity))).toBe('1');
 // Same-week switch (Mon 30 -> Wed 2): nothing moves, the missing border follows at once.
 await contact(page,cell(page,3));await advance(page,monthStart.move+10);
 expect(await tops(rows)).toEqual([198,521,590,659,728]);
 await expect(page.locator('.calendar-month-row>button.selected')).toHaveCount(1);
 await expect(cell(page,3)).toHaveClass(/selected/);
 // Move to Wed 23 (third week): rows scroll by exactly one week, never two, and the last row ends at the app bar.
 await contact(page,cell(page,24));
 await advance(page,monthStart.move);
 // native 17348eb0 first frame: weeks at y 182 445 514 583 712, old note y274 (panel top 250), new note y675 (panel top 652)
 const first=await tops(rows);[182,445,514,583,712].forEach((y,i)=>expect(first[i],`week ${i}`).toBeCloseTo(y,0));
 const panels=page.locator('.calendar-month-events');
 await expect(panels).toHaveCount(2);
 const [oldPanel,newPanel]=[await panelBox(panels.nth(0)),await panelBox(panels.nth(1))];
 expect(oldPanel.top+oldPanel.visible).toBeCloseTo(first[1],0);// each note is cut at the next week's top, never drawn over the grid
 expect(newPanel.top+newPanel.visible).toBeCloseTo(first[4],0);
 await expect(page.locator('.calendar-month-row>button.selected')).toHaveCount(2);// the old week keeps its gap until its panel is gone
 await advance(page,monthStart.move+55.6);
 const mid=await tops(rows);[147,282,351,420,677].forEach((y,i)=>{expect(Math.abs(mid[i]-y),`mid ${i}`).toBeLessThan(1.2)});
 const [o2,n2]=[await panelBox(panels.nth(0)),await panelBox(panels.nth(1))];
 expect(o2.top+o2.visible).toBeCloseTo(mid[1],0);expect(n2.top+n2.visible).toBeCloseTo(mid[4],0);
 await advance(page,monthDuration('move')+20);
 // native final: weeks at y129 198 267 336, panel 405-659, last week 659-728
 expect(await tops(rows)).toEqual([129,198,267,336,659]);
 await expect(panels).toHaveCount(1);
 await expect(page.locator('.calendar-month-row>button.selected')).toHaveCount(1);
 // Close: the same curve backwards, the gap stays until the rows have arrived.
 await contact(page,cell(page,24));await advance(page,monthStart.close+13.9);
 await expect(page.locator('.calendar-month-row>button.selected')).toHaveCount(1);
 await advance(page,monthDuration('close')+20);
 expect(await tops(rows)).toEqual([198,267,336,405,474]);
 await expect(page.locator('.calendar-month-row>button.selected')).toHaveCount(0);
});

test('Week mini month uses the native grid, light digits and the 24x17 today box (native/week-dec21.png)',async({page})=>{
 await open(page,new Date(2026,11,12,13,0));
 const mini=await page.evaluate(()=>{
  const buttons=[...document.querySelectorAll('.calendar-week-mini .calendar-mini-days>button')],r=buttons.map(b=>b.getBoundingClientRect()),cur=document.querySelector('.calendar-week-mini .current'),after=getComputedStyle(cur,'::after');
  return {col:r[1].left-r[0].left,row:r[7].top-r[0].top,left:r[0].left,weight:getComputedStyle(buttons[0]).fontWeight,size:getComputedStyle(buttons[0]).fontSize,tabular:getComputedStyle(buttons[0]).fontVariantNumeric,box:[after.width,after.height],caption:getComputedStyle(document.querySelector('.calendar-week-mini .calendar-mini-caption')).fontSize};
 });
 expect(mini.col).toBeCloseTo(33.33,1);expect(mini.row).toBeCloseTo(16.8,1);expect(mini.left).toBeCloseTo(241.8,0);
 expect(mini.weight).toBe('300');expect(mini.size).toBe('14px');expect(mini.caption).toBe('14px');expect(mini.tabular).toContain('tabular-nums');
 expect(mini.box).toEqual(['24px','17px']);
});

test('Collapsed Week cells list their subjects in the accent colour; an open day switches them to "n events"',async({page})=>{
 await open(page,new Date(2026,11,12,13,0));
 const fri=page.locator('.calendar-week-day').nth(4);
 await expect(fri.locator('.calendar-week-subjects')).toHaveText('Cg hermit');
 await expect(fri.locator('.calendar-week-subjects')).toHaveCSS('color','rgb(62, 101, 255)');
 // native calendar-launch 0223: glyph box x9-76, y514-529
 const box=await fri.locator('.calendar-week-subjects>span').evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.left,top:r.top}});
 expect(box.x).toBeCloseTo(9,0);
 await fri.click();
 await expect(fri.locator('small')).toHaveText('1 event');await expect(fri.locator('.calendar-week-subjects')).toHaveCount(0);
 await fri.click();
 await expect(fri.locator('.calendar-week-subjects')).toHaveText('Cg hermit');
});

test('Year shows a fourth clipped year and native 19 px rows of tabular light digits (native/year.png)',async({page})=>{
 await open(page,new Date(2026,11,12,13,0));await view(page,'year');
 await expect(page.locator('.calendar-heading-item')).toHaveText(['2025','2026','2027','2028','2029']);
 const grid=await page.evaluate(()=>{const b=[...document.querySelectorAll('.calendar-year-grid .calendar-mini-days>button')].filter(el=>getComputedStyle(el).visibility!=='hidden'),r=b.map(x=>x.getBoundingClientRect()),s=getComputedStyle(b[0]);return {pitch:r[8].top-r[1].top,col:r[1].left-r[0].left,weight:s.fontWeight,size:s.fontSize,tabular:s.fontVariantNumeric}});
 expect(grid.col).toBeCloseTo(20.5,1);expect(grid.weight).toBe('300');expect(grid.size).toBe('14px');expect(grid.tabular).toContain('tabular-nums');
 expect(grid.pitch).toBeCloseTo(19,1);
});

test('NEW EVENT from Year arrives ~330 ms after +, and Cancel/Back drop the page before the Year view returns (e2af9269)',async({page})=>{
 test.setTimeout(60000);
 await open(page,new Date(2026,11,12,13,0));await view(page,'year');
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.waitForTimeout(700);
 const form=page.locator('.calendar-form-page');
 const t0=Date.now();
 await page.getByRole('button',{name:'New event'}).click();
 await page.waitForTimeout(220);
 await expect(form).toHaveCount(0);// the old 167 ms timer showed the page by now
 await expect(form).toBeVisible({timeout:2000});
 const appeared=Date.now()-t0;expect(appeared).toBeGreaterThan(300);expect(appeared).toBeLessThan(900);
 await page.waitForTimeout(800);
 // Back: the page is still there 150 ms later (commands swap), drops, and Year is back by ~350 ms.
 const t1=Date.now();await navigationButton(page,'Back').click();
 await page.waitForTimeout(150);
 await expect(form).toBeVisible();
 await expect(page.locator('.calendar-year-grid')).toBeVisible({timeout:2000});
 expect(Date.now()-t1).toBeGreaterThan(300);
 await expect(form).toHaveCount(0);
 await expect(page.getByRole('button',{name:'New event'})).toBeVisible();
});

// Round 2: the user's five events (Fri 11 all day, cat Sat 12 3:00 AM, dog Sun 13 12:00 PM, cat Thu 17 12:00 PM, bird Fri 18 12:00 PM, all 1 hour).
const timed=(id,subject,day,time)=>({id,subject,location:'',date:`2026-11-${day}`,allDay:false,time,chosen:{},occurs:0,calendar:'Calendar - Microsoft account',private:false,description:'',attendees:[]});
const five=[...events,timed(2,'cat',12,[3,0,0]),timed(3,'dog',13,[12,0,1]),timed(4,'cat',17,[12,0,1]),timed(5,'bird',18,[12,0,1])];
const dayCell=(page,date)=>page.locator('.calendar-month-row>button:not(.outside)').filter({has:page.locator('span',{hasText:new RegExp(`^${date}$`)})});
// Click from inside the page and read the new Web Animation before it can finish.
const clickAnimation=(locator,target,read)=>locator.evaluate(async(el,{target,read})=>{
 el.click();await new Promise(r=>setTimeout(r,0));
 const node=document.querySelector(target),a=node.getAnimations()[0];if(!a)return null;
 return read==='slide'?(ms=>{a.pause();a.currentTime=ms;return new DOMMatrix(getComputedStyle(node).transform).m41})&&[0,27.8,76.4,222.2].map(ms=>{a.pause();a.currentTime=ms;return new DOMMatrix(getComputedStyle(node).transform).m41})
  :a.effect.getKeyframes().map(k=>+(+k.opacity).toFixed(2));
},{target,read});

for(const height of [1142,1226])test(`a tall browser display keeps every Month row in place when a day opens (Sun 13 on 480x${height})`,async({page})=>{
 await page.setViewportSize({width:480,height});
 await open(page,new Date(2026,11,12,13,0),five);await view(page,'month');
 const rows=page.locator('.calendar-month-row');
 await dayCell(page,'13').click();await page.waitForTimeout(900);
 const tall=await tops(rows);
 // grid 198..(height-72): rows 69 px + panel 254 fit, so nothing scrolls away (the old fixed 530 px viewport moved the first week off by 69 px)
 expect(tall.slice(0,3)).toEqual([198,267,336]);
 // The open day's list follows the rows in the DOM; the last week must keep its bottom line (native collapsed grid, y543).
 expect(await rows.last().locator('button').first().evaluate(b=>getComputedStyle(b).borderBottomWidth)).toBe('1px');
 await page.setViewportSize({width:480,height:853});await page.waitForTimeout(500);
 expect((await tops(rows))[0],'the 800 px display needs the one-week scroll').toBe(129);
});

test('the expanded day lists its time and duration in the row, not as the 15x1 event dash',async({page})=>{
 await open(page,new Date(2026,11,12,13,0),five);await view(page,'month');
 await dayCell(page,'13').click();await page.waitForTimeout(900);
 const row=page.locator('.calendar-month-events .calendar-event-row');
 await expect(row.locator('b')).toHaveText('dog');await expect(row.locator('time')).toHaveText('12:00 PM');
 const small=await row.locator('small').evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {w:r.width,h:r.height,pos:s.position,bg:s.backgroundColor,color:s.color}});
 expect(small.pos).toBe('static');expect(small.h).toBeGreaterThan(10);expect(small.w).toBeGreaterThan(40);expect(small.bg).toBe('rgba(0, 0, 0, 0)');
 await expect(row.locator('small')).toHaveText('1 hour');
});

test('same-week switches slide the new day\'s rows from its side of the previous selection (native ev-dir2)',async({page})=>{
 test.setTimeout(60000);
 await open(page,new Date(2026,11,12,13,0),five);await view(page,'month');await page.emulateMedia({reducedMotion:'no-preference'});
 await dayCell(page,'18').click();await page.waitForTimeout(800);
 let previous='18';
 for(const [to,side,subject] of [['17',-1,'cat'],['18',1,'bird'],['13',-1,'dog'],['18',1,'bird']]){
  // 18 -> 17 and 18 -> 13 come from the left, 17 -> 18 and 13 -> 18 from the right, wherever the new day is relative to the display centre.
  const offsets=await clickAnimation(dayCell(page,to),'.calendar-month-events','slide');
  expect(offsets,`${previous}->${to}`).not.toBeNull();
  // native offsets 88 47 18 0 (guest frames 0, 27.8, 76.4, 222.2 ms), mirrored for the left
  [88,47,18,0].forEach((x,i)=>expect(offsets[i],`${previous}->${to} sample ${i}`).toBeCloseTo(side*x,0));
  await expect(page.locator('.calendar-month-events .calendar-event-row b')).toHaveText(subject);
  previous=to;await page.waitForTimeout(500);
 }
 // The "no events" note does not slide.
 await dayCell(page,'16').click();await page.waitForTimeout(800);
 await dayCell(page,'15').click();
 await expect(page.locator('.calendar-month-events')).toHaveText('no events');
 expect(await page.locator('.calendar-month-events').evaluate(el=>el.getAnimations().length)).toBe(0);
});

test('event details put the date and the time range on two lines (native ev-dir2)',async({page})=>{
 await open(page,new Date(2026,11,12,13,0),five);await view(page,'month');
 await dayCell(page,'18').click();await page.waitForTimeout(900);
 await page.locator('.calendar-month-events .calendar-event-row').click();
 await expect(page.locator('.calendar-details')).toBeVisible({timeout:3000});
 const when=page.locator('.calendar-details-when');
 expect(await when.evaluate(el=>el.innerText)).toBe('Friday, December 18, 2026\n12:00 PM - 1:00 PM');
 const lines=await when.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);return [...new Set([...r.getClientRects()].map(x=>Math.round(x.top)))].length});
 expect(lines).toBe(2);
});

test('details and NEW EVENT name today and tomorrow (native 2026-12-12: "Today" 3:00 AM cat, "Tomorrow" 12:00 PM dog)',async({page})=>{
 await open(page,new Date(2026,11,12,1,0),five);await view(page,'month');
 const when=page.locator('.calendar-details-when');
 for(const [date,text] of [['12','Today\n3:00 AM - 4:00 AM'],['13','Tomorrow\n12:00 PM - 1:00 PM']]){
  await dayCell(page,date).click();await page.waitForTimeout(900);
  await page.locator('.calendar-month-events .calendar-event-row').click();
  await expect(page.locator('.calendar-details')).toBeVisible({timeout:3000});
  expect(await when.evaluate(el=>el.innerText)).toBe(text);
  await navigationButton(page,'Back').click();await expect(page.locator('.calendar-details')).toHaveCount(0,{timeout:3000});
 }
 // Sun 13 is still selected: the new event's Date field reads "tomorrow".
 await page.getByRole('button',{name:'New event'}).click();
 await expect(page.getByRole('button',{name:'Date'})).toHaveText('tomorrow',{timeout:3000});
});

test('details from Month fade the old commands first and release the row tilt as the page arrives (native ev-dir2)',async({page})=>{
 await open(page,new Date(2026,11,12,13,0),five);await view(page,'month');await page.emulateMedia({reducedMotion:'no-preference'});
 await dayCell(page,'18').click();await page.waitForTimeout(900);
 const row=page.locator('.calendar-month-events .calendar-event-row');
 const fade=await clickAnimation(row,'.calendar-commands','fade');
 expect(fade?.length,'a fade phase while the commands lift').toBeGreaterThan(2);expect(Math.min(...fade)).toBeLessThan(.6);
 expect(await row.evaluate(el=>getComputedStyle(el).transitionDelay)).toBe('0.181s');
 await expect(page.locator('.calendar-details')).toBeVisible({timeout:3000});
 await page.waitForTimeout(800);
 // Back: the page drops and the view returns after ~250 ms (not instantly), with the commands fading first.
 await navigationButton(page,'Back').click();
 await page.waitForTimeout(100);
 await expect(page.locator('.calendar-details')).toBeVisible();
 await expect(page.locator('.calendar-details')).toHaveCount(0,{timeout:1500});
 await expect(page.locator('.calendar-month-events .calendar-event-row')).toBeVisible();
});

test('collapsed Week cells lead a timed event with its time (native week-events.png)',async({page})=>{
 await open(page,new Date(2026,11,12,1,9),five);
 for(const [index,time,subject,x] of [[5,'3:00 AM','cat',249],[6,'12:00 PM','dog',9]]){
  const cell=page.locator('.calendar-week-day').nth(index);
  await expect(cell.locator('.calendar-week-subjects time')).toHaveText(time);
  await expect(cell.locator('.calendar-week-subjects')).toContainText(subject);
  const box=await cell.locator('.calendar-week-subjects time').evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {x:r.left,color:s.color,weight:s.fontWeight}});
  expect(box.x).toBeCloseTo(x+1,0);expect(box.color).toBe('rgb(255, 255, 255)');expect(box.weight).toBe('300');
 }
 await expect(page.locator('.calendar-week-day').nth(4).locator('.calendar-week-subjects time')).toHaveCount(0);// all-day: subject only
});

test('the mini month draws full-intensity accent digits and a today box with the native 1 px offset',async({page})=>{
 await open(page,new Date(2026,11,12,1,9),five);
 const {pixels,width,channels}=readScreenshot(await page.screenshot());
 const at=(x,y)=>[0,1,2].map(i=>pixels[(y*width+x)*channels+i]);
 // native week-events.png: the box's top line passes (460,640) in the accent colour, and nothing is drawn above it
 expect(at(460,640)).toEqual([62,101,255]);expect(at(460,639)).toEqual([0,0,0]);expect(at(460,656)).toEqual([62,101,255]);
 let peak=[0,0,0];
 for(let y=643;y<656;y++)for(let x=280;x<440;x++){const p=at(x,y);if(p[2]>peak[2])peak=p}
 expect(peak[2],'native accent digits reach (62,101,255); Light stems stopped at (50,81,206)').toBeGreaterThanOrEqual(248);expect(peak[1]).toBeGreaterThanOrEqual(96);
});

test('a selected day in the last week opens its bottom edge, including another month\'s day (native November, Wed Dec 2)',async({page})=>{
 await open(page,new Date(2026,11,12,13,0),five);await view(page,'month');
 const border=locator=>locator.evaluate(b=>getComputedStyle(b).borderBottomWidth);
 // December: Thu 31 sits in the last week.
 await dayCell(page,'31').click();await page.waitForTimeout(900);
 expect(await border(dayCell(page,'31'))).toBe('0px');expect(await border(dayCell(page,'30'))).toBe('1px');
 // Swipe back to November and pick Wed Dec 2 from its last week, as on the phone.
 await page.mouse.move(100,500);await page.mouse.down();await page.mouse.move(250,500,{steps:5});await page.mouse.move(420,500,{steps:5});await page.mouse.up();
 await expect(page.locator('.calendar-heading-item.selected')).toHaveText('november');await page.waitForTimeout(600);
 const outside=page.locator('.calendar-month-row>button.outside').filter({has:page.locator('span',{hasText:/^2$/})}).first();
 await outside.click();await page.waitForTimeout(900);
 await expect(outside).toHaveClass(/selected/);
 expect(await border(outside),'native leaves the line under Dec 2 open (y474, x207-275)').toBe('0px');
 const neighbour=page.locator('.calendar-month-row>button.outside').filter({has:page.locator('span',{hasText:/^3$/})}).first();
 expect(await border(neighbour)).toBe('1px');
 await expect(page.locator('.calendar-month-events')).toHaveText('no events');
});
