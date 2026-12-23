import {test,expect,boot,launch,navigationButton} from './phone.js';

// Geometry comes from native recordings 1f179c51 (calendar2), ba0e47ba (calendar3) and cac15f5c (calendar4).
const near=(box,[x,y,w,h],slack=2)=>{for(const [i,v] of [box.x,box.y,box.width,box.height].entries())if(v!==undefined&&[x,y,w,h][i]!==null)expect(Math.abs(v-[x,y,w,h][i]),`${['x','y','w','h'][i]} ${v} vs ${[x,y,w,h][i]}`).toBeLessThanOrEqual(slack)};
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function newEvent(page){
  await boot(page);await launch(page,'Calendar','.native-calendar');
  await button(page,'New event').click();await expect(page.getByLabel('Subject')).toBeVisible();await page.waitForTimeout(500);
}
const rect=(page,sel)=>page.locator(sel).first().boundingBox();

test('NEW EVENT and its more details list keep the native field rhythm',async({page})=>{
  await newEvent(page);
  near(await page.getByLabel('Subject').boundingBox(),[23,148,434,47]);
  near(await page.getByLabel('Location').boundingBox(),[23,224,434,47]);
  near(await button(page,'Date').boundingBox(),[23,334,434,46]);
  near(await button(page,'Time').boundingBox(),[23,445,434,46]);
  near(await page.getByText('more details').boundingBox(),[23,533,152,46]);
  await expect(button(page,'Date')).toHaveText('today');await expect(button(page,'Time')).toHaveText('all day');
  await page.getByText('more details').click();
  await expect(page.getByText('more details')).toHaveCount(0);
  // All-day events show How long instead of Time; native tops step 107px, then 111 (Calendar), 118 (Status), 119 (Attendees).
  const tops=await Promise.all(['How long','Reminder','Occurs','Calendar','Status','Attendees'].map(async name=>(await button(page,name).boundingBox()).y));
  expect(tops.slice(1).map((y,i)=>Math.round(y-tops[i]))).toEqual([107,107,111,118,119]);
  await expect(button(page,'How long')).toHaveText('all day');await expect(button(page,'Reminder')).toHaveText('4 hours');
  await expect(button(page,'Status')).toHaveText('free');await expect(button(page,'Attendees')).toHaveText('add someone');
  await expect(page.getByRole('checkbox',{name:'Private'})).not.toBeChecked();
  await page.getByRole('checkbox',{name:'Private'}).click();await expect(page.getByRole('checkbox',{name:'Private'})).toBeChecked();
  // The header stays put while the form scrolls beneath it (native f2528).
  await page.locator('.calendar-form-scroller').evaluate(el=>{el.scrollTop=200});
  near(await page.locator('.calendar-form-page h1').boundingBox(),[23,47,null,null]);
  expect((await page.locator('.calendar-form-scroller').boundingBox()).y).toBeCloseTo(137,0);
});

test('a time makes the event timed: Time, How long, a 15 minute reminder and busy status',async({page})=>{
  await newEvent(page);
  await button(page,'Time').click();
  await expect(page.getByRole('button',{name:'Hour',exact:true})).toHaveText('12');
  await expect(page.getByRole('button',{name:'Minute',exact:true})).toHaveText('00');await expect(page.getByRole('button',{name:'Period',exact:true})).toHaveText('AM');
  // The period column does not loop: PM shows AM above it and nothing below.
  await page.getByRole('button',{name:'Period',exact:true}).focus();await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button',{name:'Period',exact:true})).toHaveText('PM');
  await expect(page.locator('.looping-columns>div').nth(2).locator('button:visible')).toHaveText(['AM','PM']);
  await page.getByRole('button',{name:'Hour',exact:true}).focus();for(const key of ['ArrowDown','ArrowDown','ArrowDown','ArrowDown','ArrowDown','ArrowDown'])await page.keyboard.press(key);
  await expect(page.getByRole('button',{name:'Hour',exact:true})).toHaveText('6');
  await button(page,'done').click();await expect(button(page,'Time')).toHaveText('6:00 PM');
  await page.getByText('more details').click();
  await expect(button(page,'Time')).toBeVisible();await expect(button(page,'How long')).toHaveText('1 hour');
  await expect(button(page,'Reminder')).toHaveText('15 minutes');await expect(button(page,'Status')).toHaveText('busy');
  await expect(page.getByRole('button',{name:'Calendar',exact:true})).toContainText('Calendar - Microsoft account');
});

test('CHOOSE AN ITEM lists open for Reminder, How long and Occurs, and the Back button returns to the form',async({page})=>{
  await newEvent(page);await page.getByText('more details').click();
  await button(page,'Reminder').click();
  await expect(page.getByText('CHOOSE AN ITEM')).toBeVisible();
  const options=page.getByRole('option');
  await expect(options).toHaveText(['no reminder','at start time','5 minutes','10 minutes','15 minutes','30 minutes','1 hour','4 hours','18 hours','1 day','1 week']);
  const tops=(await options.evaluateAll(els=>els.map(e=>e.getBoundingClientRect().top)));
  expect(tops.slice(1).map((y,i)=>Math.round(y-tops[i]))).toEqual(Array(10).fill(70));
  await expect(page.getByRole('option',{name:'4 hours'})).toHaveCSS('color','rgb(62, 101, 255)');
  await navigationButton(page,'Back').click();await expect(page.getByText('CHOOSE AN ITEM')).toHaveCount(0);await expect(button(page,'Reminder')).toHaveText('4 hours');
  await button(page,'Reminder').click();await page.getByRole('option',{name:'15 minutes'}).click();await expect(button(page,'Reminder')).toHaveText('15 minutes');
  await button(page,'How long').click();
  await expect(page.getByRole('option')).toHaveText(['0 minutes','30 minutes','1 hour','90 minutes','2 hours','all day','custom']);
  await page.getByRole('option',{name:'2 hours'}).click();
  await expect(button(page,'How long')).toHaveText('2 hours');await expect(button(page,'Time')).toBeVisible();
  const [weekday,month,day]=await page.evaluate(()=>{const d=new Date();return [d.toLocaleDateString('en-US',{weekday:'long'}),d.toLocaleDateString('en-US',{month:'long'}),d.getDate()]});
  await button(page,'Occurs').click();
  await expect(page.getByRole('option')).toHaveText(['once','every day','every weekday',`every ${weekday}`,`day ${day} of every month`,`every ${month} ${day}`]);
  await page.getByRole('option',{name:`every ${weekday}`}).click();await expect(button(page,'Occurs')).toHaveText(`every ${weekday}`);
});

test('Status opens in place and the looping Date picker follows native square geometry',async({page})=>{
  await newEvent(page);await page.getByText('more details').click();
  await button(page,'Status').scrollIntoViewIfNeeded();await button(page,'Status').click();
  await expect(page.getByRole('option')).toHaveText(['free','tentative','busy','out of office']);
  await page.getByRole('option',{name:'tentative'}).click();await expect(button(page,'Status')).toHaveText('tentative');
  await page.locator('.calendar-form-scroller').evaluate(el=>{el.scrollTop=0});
  await button(page,'Date').click();
  const squares=['Month','Day','Year'].map(name=>page.getByRole('button',{name,exact:true}));
  const boxes=await Promise.all(squares.map(s=>s.boundingBox()));
  boxes.forEach((box,i)=>near(box,[[24,172,320][i],318,136,136],1.5));
  await expect(squares[2]).toHaveText(/^\d{4}/);
  const before=await squares[1].textContent();
  // Hold the day column: outlined neighbours appear and the other columns stay put.
  await page.mouse.move(240,385);await page.mouse.down();await page.mouse.move(240,360,{steps:4});
  const neighbours=page.locator('.looping-columns>div').nth(1).locator('button:not(.current)');
  await expect(neighbours.first()).toHaveCSS('border-top-color','rgb(132, 132, 132)');
  expect(await neighbours.count()).toBeGreaterThanOrEqual(6);
  expect(await squares[0].boundingBox()).toEqual(boxes[0]);
  await page.waitForTimeout(150);await page.mouse.move(240,385-148,{steps:6});await page.waitForTimeout(150);await page.mouse.up();
  await expect(squares[1]).not.toHaveText(before);
  await page.waitForTimeout(700);
  near(await squares[1].boundingBox(),[172,318,136,136],1.5);
  // Months loop: twelve steps return to the same month and one step changes it.
  const month=squares[0],start=await month.textContent();await month.focus();
  await page.keyboard.press('ArrowDown');await expect(month).not.toHaveText(start);
  for(let i=0;i<11;i++)await page.keyboard.press('ArrowDown');
  await expect(month).toHaveText(start);
  await button(page,'cancel').click();await expect(button(page,'Date')).toHaveText('today');
});

test('saving puts the event in its week; its details can be edited and deleted',async({page})=>{
  await newEvent(page);
  await page.getByLabel('Subject').fill('Dentist');await page.getByLabel('Location').fill('Main St');
  await button(page,'Save event').click();
  await expect(page.locator('.native-calendar')).toBeVisible();
  const cell=page.locator('.calendar-week-day.calendar-today');
  await expect(cell).toContainText('1 event');
  const row=page.getByRole('button',{name:/Dentist/});await expect(row).toBeVisible();
  await expect(row.locator('b')).toHaveCSS('color','rgb(62, 101, 255)');
  await row.click();
  await expect(page.getByText('EVENT DETAILS')).toBeVisible();
  await expect(page.locator('.calendar-details h2')).toHaveText('Dentist');
  await expect(page.locator('.calendar-details-when')).toHaveText('Today');
  await expect(page.locator('.calendar-details-row').filter({hasText:'Calendar:'})).toContainText('Calendar - Microsoft account');
  await expect(page.locator('.calendar-details-row').filter({hasText:'Reminder:'})).toContainText('4 hours');
  await button(page,'Edit event').click();
  await expect(page.getByText('EDIT EVENT')).toBeVisible();await expect(page.getByLabel('Subject')).toHaveValue('Dentist');
  await expect(button(page,'Calendar')).toHaveCount(0);await expect(button(page,'Reminder')).toHaveText('4 hours');
  await button(page,'Reminder').click();await page.getByRole('option',{name:'15 minutes'}).click();
  await button(page,'Save event').click();
  await expect(page.locator('.calendar-details-row').filter({hasText:'Reminder:'})).toContainText('15 minutes');
  await navigationButton(page,'Back').click();await expect(page.getByText('EVENT DETAILS')).toHaveCount(0);
  await expect(page.locator('.calendar-week-day.calendar-today')).toContainText('1 event');
  await page.getByRole('button',{name:/Dentist/}).click();
  await button(page,'Delete event').click();
  await expect(page.getByText('no events')).toBeVisible();await expect(page.locator('.calendar-week-day.calendar-today')).not.toContainText('event');
});

test('a mouse pan scrolls the form with the finger and carries its release speed about 100ms further',async({page})=>{
  await newEvent(page);await page.getByText('more details').click();
  const scroller=page.locator('.calendar-form-scroller');
  await page.mouse.move(300,553);await page.mouse.down();
  for(let i=1;i<=20;i++){await page.mouse.move(300,553-i*10);await page.waitForTimeout(10)}
  const held=await scroller.evaluate(el=>el.scrollTop);expect(held).toBeGreaterThanOrEqual(180);expect(held).toBeLessThanOrEqual(205);
  await page.mouse.up();await page.waitForTimeout(500);
  const settled=await scroller.evaluate(el=>el.scrollTop);
  expect(settled).toBeGreaterThan(held+8);expect(settled).toBeLessThan(held+140);
  // The pan that began over a selector did not activate it.
  await expect(page.getByText('CHOOSE AN ITEM')).toHaveCount(0);await expect(page.locator('.looping-picker')).toHaveCount(0);
});
