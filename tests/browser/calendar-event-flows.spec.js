import {test,expect,boot,launch,navigationButton} from './phone.js';

const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function open(page){await boot(page);await launch(page,'Calendar','.native-calendar')}
async function chooseView(page,name){await button(page,'Choose calendar view').click();await button(page,name).click();await page.waitForTimeout(900)}

test('tapping outside the text fields hides the keyboard (native ba0e47ba contacts 11 and 20)',async({page})=>{
  await open(page);await button(page,'New event').click();await page.waitForTimeout(500);
  await page.getByLabel('Location').click();
  await expect(page.getByRole('region',{name:'On-screen keyboard'})).toBeVisible();
  // The gap between Location and the Date label belongs to no control.
  await page.mouse.click(350,288);
  await expect(page.getByRole('region',{name:'On-screen keyboard'})).toHaveCount(0);
  await expect(page.getByLabel('Location')).not.toBeFocused();
  // Another day must not pull the field under the status bar: Subject already clears the keyboard, so the page stays put.
  await button(page,'Date').click();await page.getByRole('button',{name:'Day',exact:true}).focus();await page.keyboard.press('ArrowDown');await button(page,'done').click();
  await page.getByLabel('Subject').click();await page.waitForTimeout(500);
  expect((await page.getByLabel('Subject').boundingBox()).y).toBeCloseTo(148,0);
  await expect(page.locator('.calendar-form-page h1')).toBeInViewport();
});

test('a saved timed event moves the week to its day and lists time, title and length',async({page})=>{
  await open(page);await button(page,'New event').click();await page.waitForTimeout(500);
  await page.getByLabel('Subject').fill('ice cream');await page.mouse.click(350,288);
  await button(page,'Date').click();
  await page.getByRole('button',{name:'Day',exact:true}).focus();for(let i=0;i<14;i++)await page.keyboard.press('ArrowDown');
  await button(page,'done').click();
  await button(page,'Time').click();await page.getByRole('button',{name:'Hour',exact:true}).focus();for(let i=0;i<6;i++)await page.keyboard.press('ArrowDown');
  await page.getByRole('button',{name:'Period',exact:true}).focus();await page.keyboard.press('ArrowDown');await button(page,'done').click();
  await page.getByText('more details').click();await button(page,'How long').click();await page.getByRole('option',{name:'2 hours'}).click();
  await button(page,'Save event').click();
  const when=await page.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+14);const m=new Date(d);m.setDate(d.getDate()-((d.getDay()+6)%7));return {monday:m.toLocaleDateString('en-US',{month:'long'}).toLowerCase()+' '+m.getDate(),weekday:d.toLocaleDateString('en-US',{weekday:'short'}).toUpperCase()+' '+d.getDate()}});
  await expect(page.locator('.calendar-heading-item.selected')).toHaveText(when.monday);
  const cell=page.locator('.calendar-week-day').filter({hasText:when.weekday});
  await expect(cell).toContainText('1 event');
  const row=page.locator('.calendar-event-row');
  await expect(row.locator('time')).toHaveText('6:00 PM');await expect(row.locator('b')).toHaveText('ice cream');await expect(row.locator('small')).toHaveText('2 hours');
  await expect(row.locator('b')).toHaveCSS('color','rgb(62, 101, 255)');
  // The new event's date seeds the next New event while its day stays open.
  await button(page,'New event').click();await page.waitForTimeout(500);
  await expect(button(page,'Date')).not.toHaveText('today');
});

test('Day view: a tapped hour opens an inline subject box; the pencil continues in the full form',async({page})=>{
  await open(page);await chooseView(page,'day');
  await page.locator('.calendar-hour').first().click();
  const quick=page.locator('.calendar-quick');await expect(quick).toBeVisible();await expect(quick).toBeFocused();
  await expect(button(page,'Save event')).toBeDisabled();
  await expect(page.locator('.calendar-heading-item:not(.selected)').first()).toBeHidden();
  await quick.fill('Rfvhjdxvb');await expect(button(page,'Save event')).toBeEnabled();
  await button(page,'More details').click();
  await expect(page.getByText('NEW EVENT')).toBeVisible();await expect(page.getByLabel('Subject')).toHaveValue('Rfvhjdxvb');
  await expect(button(page,'Time')).toHaveText('12:00 AM');await expect(button(page,'How long')).toHaveText('1 hour');await expect(button(page,'Reminder')).toHaveText('15 minutes');
  await button(page,'Save event').click();
  await expect(page.locator('.calendar-day-event')).toContainText('Rfvhjdxvb');
  await expect(page.locator('.calendar-day-event b')).toHaveCSS('color','rgb(62, 101, 255)');
  await page.locator('.calendar-hour').nth(3).click();await page.locator('.calendar-quick').fill('lunch');await button(page,'Save event').click();
  await expect(page.locator('.calendar-day-event')).toHaveCount(2);
});

test('Month view: a vertical pan on a day is not a tap, a tap opens the day',async({page})=>{
  await open(page);await chooseView(page,'month');
  const cell=page.locator('.calendar-month-row>button').nth(8),box=await cell.boundingBox();
  await page.mouse.move(box.x+20,box.y+10);await page.mouse.down();await page.mouse.move(box.x+22,box.y+45,{steps:6});await page.mouse.up();
  await expect(page.getByText('no events')).toHaveCount(0);
  await page.mouse.click(box.x+20,box.y+20);
  await expect(page.getByText('no events')).toBeVisible();
});

test('Attendees opens its own page and either command returns to the form',async({page})=>{
  await open(page);await button(page,'New event').click();await page.waitForTimeout(500);
  await page.getByText('more details').click();
  await page.locator('.calendar-form-scroller').evaluate(el=>{el.scrollTop=300});await page.waitForTimeout(200);
  const box=await button(page,'Attendees').boundingBox();await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  await expect(page.getByText('MEETING ATTENDEES')).toBeVisible();await expect(page.getByText('required',{exact:true})).toBeVisible();await expect(page.getByText('optional',{exact:true})).toBeVisible();
  await button(page,'Cancel').click();await expect(page.getByText('MEETING ATTENDEES')).toHaveCount(0);await expect(button(page,'Attendees')).toBeVisible();
});
