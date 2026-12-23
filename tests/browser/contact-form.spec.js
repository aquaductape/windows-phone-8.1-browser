import {test,expect,boot,navigationButton,launch,settled} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

// Native evidence: scratchpad phone-journey 04-35 and 50-55 (the NEW/EDIT MICROSOFT ACCOUNT CONTACT form and its pages on the
// emulator), recording a7ac6314 steps 5-10 (form open, scroll, cancel). Coordinates are display pixels at 480x800.
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const rect=async(page,locator)=>{
  const display=await page.locator('.display').boundingBox(),b=await locator.boundingBox();
  return [b.x-display.x,b.y-display.y,b.width,b.height].map(Math.round);
};
const keyboard=page=>page.locator('.soft-keyboard');
const key=(page,name)=>keyboard(page).locator(`[data-key="${name}"]`);
const back=page=>navigationButton(page,'Back').click();
// The page on top owns the bar; pages below it stay mounted but inert.
const bar=(page,name)=>page.locator('.cf-page:not([inert]) .cf-bar').getByRole('button',{name,exact:true});
async function openForm(page){
  await boot(page);await launch(page,'People','.people-hub');
  await button(page,'new').click();
  await expect(page.locator('.cf')).toBeVisible();await settled(page);
  await expect(page.locator('.cf-main')).toBeVisible();
  // The page's own entry turn must have finished before geometry is read or a click scrolls the form into place.
  await expect.poll(()=>page.locator('.route-session[data-active=true] .page').evaluate(el=>el.getAnimations().filter(a=>a.playState==='running').length)).toBe(0);
}
async function setName(page,first,last){
  await button(page,'Name').click();
  await page.getByLabel('First name').click();await page.keyboard.type(first);
  await key(page,'Enter').click();await page.keyboard.type(last);
  await bar(page,'Done').click();
}
const rows=page=>page.locator('.cf-main .cf-row b');
const pickerItems=page=>page.locator('.cf-pick button');

test('the new contact form has the native geometry, labels and colours',async({page})=>{
  await openForm(page);
  await expect(page.getByText('NEW MICROSOFT ACCOUNT CONTACT',{exact:true})).toBeVisible();
  // 04-new-contact-form: tile 173x173 at (24,128), Name field y384, Mobile phone y500, circle link y589, body clip at y118.
  await expect.poll(()=>rect(page,page.locator('.cf-photo'))).toEqual([24,128,173,173]);
  await expect(page.locator('.cf-photo')).toHaveText('add photo');
  await expect(page.locator('.cf-photo')).toHaveCSS('background-color','rgb(62, 101, 255)');
  expect(await rect(page,page.locator('.cf-name'))).toEqual([24,384,432,48]);
  expect(await rect(page,page.getByLabel('Mobile phone'))).toEqual([24,500,432,48]);
  expect(await rect(page,page.locator('.cf-plus').first())).toEqual([24,589,43,43]);
  expect(await rect(page,page.locator('.cf-main .cf-body'))).toEqual([0,118,480,610]);
  expect(await rect(page,page.locator('.cf-main .cf-bar'))).toEqual([0,728,480,72]);
  await expect(page.locator('.cf-name')).toHaveCSS('background-color','rgb(204, 204, 204)');
  await expect(page.locator('.cf-field>span').first()).toHaveCSS('color','rgb(153, 153, 153)');
  await expect(page.getByLabel('Mobile phone')).toHaveAttribute('inputmode','none');
  await expect(page.getByLabel('Personal email')).toBeVisible();
  await expect(page.locator('.cf-main').getByRole('button',{name:'phone',exact:true})).toBeVisible();
  for(const name of ['email','ringtone','text tone','other'])await expect(page.locator('.cf-main').getByRole('button',{name,exact:true})).toBeVisible();
  await expect(bar(page,'Save')).toBeDisabled();
  await expect(button(page,'Cancel')).toBeEnabled();
  await page.screenshot({path:'test-results-contact-form/new-contact.png',clip:{x:0,y:0,width:480,height:800}});
});

test('EDIT NAME: seven fields, a name keyboard without a strip, Enter moves on, and the full name lands in the form',async({page})=>{
  await openForm(page);
  await button(page,'Name').click();
  await expect(page.getByText('EDIT NAME',{exact:true})).toBeVisible();
  const labels=page.locator('.cf-page[aria-label="EDIT NAME"] .cf-field>span');
  await expect(labels).toHaveText(['First name','Last name','Company','Middle name','Nickname','Title','Suffix']);
  // 06-edit-name-empty: fields every 116px from y155, no keyboard yet.
  expect(await rect(page,page.getByLabel('First name'))).toEqual([24,155,432,48]);
  expect(await rect(page,page.getByLabel('Last name'))).toEqual([24,271,432,48]);
  await expect(keyboard(page)).toHaveCount(0);
  await page.getByLabel('First name').click();await page.keyboard.type('Avery');
  // 07: the name keyboard has no strip (keys start at y395), a comma beside space, no @, and capitals on a fresh word.
  await expect(keyboard(page)).toHaveAttribute('data-mode','name');
  await expect(keyboard(page)).toHaveAttribute('data-bare','');
  await expect.poll(()=>rect(page,keyboard(page))).toEqual([0,389,480,339]);
  await expect.poll(()=>rect(page,keyboard(page).locator('.soft-keyboard-space'))).toEqual([123,647,234,78]);
  await expect(keyboard(page).getByRole('button',{name:'At sign'})).toHaveCount(0);
  await expect(page.getByLabel('First name')).toHaveCSS('border-top-color','rgb(62, 101, 255)');
  await key(page,'Enter').click();
  await expect(page.getByLabel('Last name')).toBeFocused();
  // The first soft key of a word is a capital (capitalize=words), the next one is not.
  await key(page,'b').click();await key(page,'r').click();await page.keyboard.type('ooks');
  await expect(page.getByLabel('Last name')).toHaveValue('Brooks');
  await key(page,'Enter').click();
  // 08: Company is lowercase and sits 35px above the keyboard (field bottom y354).
  await expect(page.getByLabel('Company')).toBeFocused();
  expect(await rect(page,page.getByLabel('Company'))).toEqual([24,306,432,48]);
  await expect(key(page,'q')).toHaveText('q');
  await key(page,'Enter').click();await page.keyboard.type('Jordan');await key(page,'Enter').click();
  await page.keyboard.type('Ave');await key(page,'Enter').click();
  // 09: Title uses the text layout with the emoji key and the 73px strip; its field bottom is 35px above y320.
  await expect(page.getByLabel('Title')).toBeFocused();
  await expect(keyboard(page)).toHaveAttribute('data-mode','text');
  await expect(keyboard(page)).not.toHaveAttribute('data-bare','');
  await expect(keyboard(page).getByRole('button',{name:'Emoji'})).toBeVisible();
  expect(await rect(page,page.getByLabel('Title'))).toEqual([24,237,432,48]);
  await page.keyboard.type('Designer');await key(page,'Enter').click();
  // 10: Suffix is a name field again; the page keeps the position chosen for the taller strip keyboard.
  await expect(page.getByLabel('Suffix')).toBeFocused();
  await expect(keyboard(page)).toHaveAttribute('data-bare','');
  expect(await rect(page,page.getByLabel('Suffix'))).toEqual([24,237,432,48]);
  await page.keyboard.type('Jr.');await key(page,'Enter').click();
  await expect(keyboard(page)).toHaveCount(0);
  await bar(page,'Done').click();
  await expect(page.getByText('EDIT NAME',{exact:true})).toBeHidden();
  await expect(page.locator('.cf-name>span')).toHaveText('Designer Avery Jordan Brooks Jr.');
  await expect(bar(page,'Save')).toBeEnabled();
});

test('EDIT NAME cancel discards the changes and Back closes the keyboard before the page',async({page})=>{
  await openForm(page);
  await button(page,'Name').click();
  await page.getByLabel('First name').click();await page.keyboard.type('Temp');
  await back(page);await expect(keyboard(page)).toHaveCount(0);
  await expect(page.getByText('EDIT NAME',{exact:true})).toBeVisible();
  await back(page);await expect(page.getByText('EDIT NAME',{exact:true})).toBeHidden();
  await expect(page.locator('.cf-name>span')).toHaveText('');
  await button(page,'Name').click();await expect(page.getByLabel('First name')).toHaveValue('');
  await page.getByLabel('First name').click();await page.keyboard.type('Kept');
  await bar(page,'Cancel').click();await expect(page.locator('.cf-name>span')).toHaveText('');
  await back(page);await expect(page.locator('.cf')).toBeHidden();await expect(page.locator('.people-hub')).toBeVisible();
});

test('the phone keypad, the + phone ADD A FIELD list and the inserted Work phone field',async({page})=>{
  await openForm(page);
  await page.getByLabel('Mobile phone').click();
  // 12: the keypad has no strip, 114x78 cells, and the focused field is scrolled 35px above it.
  await expect(keyboard(page)).toHaveAttribute('data-mode','phone');
  expect(await rect(page,page.getByLabel('Mobile phone'))).toEqual([24,306,432,48]);
  await key(page,'4').click();await key(page,'2').click();await key(page,'5').click();
  await expect(page.getByLabel('Mobile phone')).toHaveValue('425');
  await key(page,'Backspace').click();await expect(page.getByLabel('Mobile phone')).toHaveValue('42');
  await page.keyboard.type('55550142');
  await back(page);await expect(keyboard(page)).toHaveCount(0);
  await page.locator('.cf-main').getByRole('button',{name:'phone',exact:true}).click();
  // 14: a #1f1f1f page of light 83px rows starting at y126 (ink).
  const list=page.locator('.cf-pick');
  await expect(list.locator('.cf-head p')).toHaveText('ADD A FIELD');
  await expect(pickerItems(page)).toHaveText(['mobile 2','home','home 2','work','work 2','company','pager','home fax','work fax']);
  await expect(list).toHaveCSS('background-color','rgb(31, 31, 31)');
  expect((await rect(page,pickerItems(page).nth(1)))[1]-(await rect(page,pickerItems(page).nth(0)))[1]).toBe(83);
  await page.getByRole('button',{name:'work',exact:true}).click();
  // 15: Work phone is inserted after Mobile phone, focused, with the keypad open.
  await expect(page.getByLabel('Work phone')).toBeFocused();
  await expect(keyboard(page)).toHaveAttribute('data-mode','phone');
  expect(await rect(page,page.getByLabel('Work phone'))).toEqual([24,306,432,48]);
  await page.keyboard.type('2065550199');
  await back(page);
  await page.locator('.cf-main').getByRole('button',{name:'phone',exact:true}).click();
  await expect(pickerItems(page)).toHaveCount(9);
  await back(page);await expect(list).toBeHidden();
});

test('email uses its keyboard, and + email offers work and other',async({page})=>{
  await openForm(page);
  await page.getByLabel('Personal email').click();
  await expect(keyboard(page)).toHaveAttribute('data-mode','email');
  await expect.poll(()=>rect(page,keyboard(page).locator('.soft-keyboard-space'))).toEqual([195,647,162,78]);
  expect(await rect(page,page.getByLabel('Personal email'))).toEqual([24,306,432,48]);
  await page.keyboard.type('avery');await key(page,'@').click();await page.keyboard.type('northwind');await key(page,'.com').click();
  await expect(page.getByLabel('Personal email')).toHaveValue('avery@northwind.com');
  await back(page);
  await page.locator('.cf-main').getByRole('button',{name:'email',exact:true}).click();
  await expect(pickerItems(page)).toHaveText(['work','other']);
  await button(page,'work').click();
  await expect(page.getByLabel('Work email')).toBeFocused();
  expect(await rect(page,page.getByLabel('Work email'))).toEqual([24,306,432,48]);
  await back(page);
});

test('ringtone and text tone open CHOOSE AN ITEM with Default selected and show the chosen name in the form',async({page})=>{
  await openForm(page);
  await page.locator('.cf-main').getByRole('button',{name:'ringtone',exact:true}).click();
  const picker=page.locator('.tone-picker');
  await expect(picker).toBeVisible();await expect(picker.getByText('CHOOSE AN ITEM',{exact:true})).toBeVisible();
  // 17: the Default row carries the accent check, Windows Phone heads the ringtone list.
  const names=picker.locator('.tone-name');
  await expect(names.first()).toHaveText('Default');await expect(names.first()).toHaveCSS('color','rgb(62, 101, 255)');
  await expect(names.nth(1)).toHaveText('Pure');await expect(names.nth(2)).toHaveText('Silk');
  expect((await rect(page,names.first()))[1]).toBeLessThan(160);
  await picker.getByRole('button',{name:'Silk',exact:true}).click();
  await expect(picker).toBeHidden();
  const row=page.locator('.cf-main .cf-row').filter({hasText:'ringtone'});
  await expect(row.locator('small')).toHaveText('Silk');await expect(row.locator('small')).toHaveCSS('color','rgb(62, 101, 255)');
  // 18: text tones start with the Windows set, without "none".
  await page.locator('.cf-main').getByRole('button',{name:'text tone',exact:true}).click();
  await expect(picker.locator('.tone-name').nth(1)).toHaveText('Windows message');
  await expect(picker.getByRole('button',{name:'none',exact:true})).toHaveCount(0);
  await picker.getByRole('button',{name:'alert 1',exact:true}).click();
  await expect(page.locator('.cf-main .cf-row').filter({hasText:'text tone'}).locator('small')).toHaveText('alert 1');
  // The picker reopens with the tone selected; Back leaves it unchanged.
  await row.click();await expect(picker.getByRole('button',{name:'Silk',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(names.first()).not.toHaveCSS('color','rgb(62, 101, 255)');
  await back(page);await expect(picker).toBeHidden();await expect(row.locator('small')).toHaveText('Silk');
});

test('+ other: every field type, single-use items disappear and added fields keep the list order',async({page})=>{
  await openForm(page);
  const other=()=>page.locator('.cf-main').getByRole('button',{name:'other',exact:true}).click();
  await other();
  await expect(pickerItems(page)).toHaveText(['address','website','birthday','notes','anniversary','significant other','children','office location','job title']);
  expect(await rect(page,pickerItems(page).first())).toEqual([22,97,436,83]);
  // Added out of order: notes first, then website.
  await button(page,'notes').click();
  await expect(page.getByLabel('Notes')).toBeFocused();
  await expect(keyboard(page)).toHaveAttribute('data-mode','text');
  await page.keyboard.type('Met at the design summit.');await back(page);
  await other();
  await expect(pickerItems(page)).not.toContainText(['notes']);
  await button(page,'website').click();
  await expect(page.getByLabel('Website')).toBeFocused();
  // 31: the url keyboard has .com and a white Go key on the right.
  await expect(keyboard(page)).toHaveAttribute('data-mode','url');
  await expect.poll(()=>rect(page,keyboard(page).locator('.soft-keyboard-go'))).toEqual([411,647,66,78]);
  await key(page,'.com').click();await expect(page.getByLabel('Website')).toHaveValue('.com');
  // The Go key advances like Enter: the next field is Notes, which uses the text layout.
  await key(page,'Enter').click();await expect(page.getByLabel('Notes')).toBeFocused();await expect(keyboard(page)).toHaveAttribute('data-mode','text');
  await back(page);await expect(keyboard(page)).toHaveCount(0);
  await other();
  for(const [label,mode] of [['significant other','name'],['children','name'],['office location','text'],['job title','text']]){
    await button(page,label).click();
    await expect(keyboard(page)).toHaveAttribute('data-mode',mode);
    await page.keyboard.type('x');await back(page);await other();
  }
  await expect(pickerItems(page)).toHaveText(['address','birthday','anniversary']);
  await back(page);
  // 35: Website comes before Notes, then the rest in list order, and "+ other" stays at the end.
  const order=await page.locator('.cf-main .cf-field>span').allTextContents();
  expect(order.slice(-6)).toEqual(['Website','Notes','Significant other','Children','Office location','Job title']);
  await expect(page.locator('.cf-main .cf-add').last()).toContainText('other');
});

test('birthday and anniversary: EDIT BIRTHDAY date box, CHOOSE DATE wheels, and the M/D/YYYY row',async({page})=>{
  await openForm(page);
  const other=()=>page.locator('.cf-main').getByRole('button',{name:'other',exact:true}).click();
  await other();await button(page,'birthday').click();
  // 21-edit-birthday: a white-outlined box at y140 shows today's date.
  const today=await page.evaluate(()=>{const d=new Date();return `${d.getMonth()+1}/${d.getDate()}/${d.getFullYear()}`});
  await expect(page.getByText('EDIT BIRTHDAY',{exact:true})).toBeVisible();
  const box=page.getByRole('button',{name:'Date'});
  await expect(box).toHaveText(today);
  expect(await rect(page,box)).toEqual([24,140,432,48]);
  await expect(box).toHaveCSS('border-top-color','rgb(255, 255, 255)');
  await box.click();
  // 22-choose-date-rest: three accent squares and the check/cancel bar of the looping picker.
  const choose=page.getByRole('region',{name:'CHOOSE DATE'});
  await expect(choose).toBeVisible();
  await expect(choose.locator('.looping-columns button.current')).toHaveCount(3);
  await choose.getByRole('button',{name:'Month'}).click();
  await choose.locator('.looping-columns>div').first().focus();
  await page.keyboard.press('ArrowDown');
  await choose.getByRole('button',{name:'done',exact:true}).click();
  await expect(choose).toBeHidden();
  const changed=await box.textContent();
  expect(changed).toMatch(/^\d{1,2}\/\d{1,2}\/\d{4}$/);
  await back(page);await expect(page.getByText('EDIT BIRTHDAY',{exact:true})).toBeHidden();
  await expect(rows(page)).toHaveCount(0);
  await other();await expect(pickerItems(page).first()).toHaveText('address');
  await button(page,'birthday').click();await bar(page,'Done').click();
  const row=page.locator('.cf-main .cf-row').filter({hasText:'birthday'});
  await expect(row.locator('small')).toHaveText(today);
  await expect(row.locator('small')).toHaveCSS('color','rgb(62, 101, 255)');
  await other();await expect(pickerItems(page)).not.toContainText(['birthday']);
  await button(page,'anniversary').click();await expect(page.getByText('EDIT ANNIVERSARY',{exact:true})).toBeVisible();
  await bar(page,'Done').click();
  await expect(rows(page)).toHaveText(['birthday','anniversary']);
  await row.click();await expect(page.getByText('EDIT BIRTHDAY',{exact:true})).toBeVisible();
  await bar(page,'Cancel').click();
});

test('EDIT ADDRESS: multi-line street on the symbols keyboard, the type list, and the two-line row',async({page})=>{
  await openForm(page);
  await page.locator('.cf-main').getByRole('button',{name:'other',exact:true}).click();await button(page,'address').click();
  await expect(page.getByText('EDIT ADDRESS',{exact:true})).toBeVisible();
  const labels=page.locator('.cf-page[aria-label="EDIT ADDRESS"] .cf-field>span');
  await expect(labels).toHaveText(['Street','City','State/province','Zip/postal code','Country/region','Address type']);
  // 26: fields every 116px from y155; Address type is an outlined box that reads home.
  expect(await rect(page,page.getByLabel('Street'))).toEqual([24,155,432,48]);
  expect(await rect(page,page.getByLabel('City'))).toEqual([24,271,432,48]);
  await page.getByLabel('Street').click();
  // 27: Street opens on the numbers/symbols page (digits row, @ #) and Enter adds a line.
  await expect(keyboard(page)).toHaveAttribute('data-mode','street');
  await expect(key(page,'@')).toBeVisible();await expect(key(page,'1')).toBeVisible();
  await page.keyboard.type('1 Harbor Way');await key(page,'Enter').click();await page.keyboard.type('Seattle');await key(page,'Enter').click();await page.keyboard.type('WA');await key(page,'Enter').click();
  await expect(page.getByLabel('Street')).toHaveValue('1 Harbor Way\nSeattle\nWA\n');
  await expect(page.getByLabel('Street')).toBeFocused();
  expect((await rect(page,page.getByLabel('Street')))[3]).toBe(149);
  await keyboard(page).getByRole('button',{name:'Letters'}).click();await expect(key(page,'q')).toBeVisible();
  await page.getByLabel('City').click();await page.keyboard.type('Seattle');
  await expect(keyboard(page)).toHaveAttribute('data-mode','name');
  await key(page,'Enter').click();await expect(page.getByLabel('State/province')).toBeFocused();
  await page.keyboard.type('WA');await key(page,'Enter').click();await page.keyboard.type('98101');
  await key(page,'Enter').click();await page.keyboard.type('United States');await key(page,'Enter').click();
  await expect(keyboard(page)).toHaveCount(0);
  const type=page.locator('.cf-type');
  await expect(type).toHaveText('home');
  await type.click();
  // 29: a white list box (home accent, work, other) 192px tall, fully above the bar.
  const options=page.getByRole('option');
  await expect(options).toHaveText(['home','work','other']);
  await expect(options.first()).toHaveCSS('color','rgb(62, 101, 255)');
  const list=page.locator('.cf-types');
  const box=await rect(page,list);expect(box[3]).toBe(192);expect(box[1]+box[3]).toBeLessThanOrEqual(717);
  await options.nth(1).click();await expect(type).toHaveText('work');
  await bar(page,'Done').click();
  // 30: the row is named for the type and shows street line one, then "City, ST  ZIP".
  const row=page.locator('.cf-main .cf-row').filter({hasText:'work address'});
  await expect(row.locator('small')).toHaveText(['1 Harbor Way','Seattle, WA  98101']);
  await row.click();await expect(page.getByLabel('City')).toHaveValue('Seattle');
  await bar(page,'Cancel').click();
  await expect(row).toBeVisible();
});

test('Save creates the contact and opens its profile; the edit form saves only after a change',async({page})=>{
  await openForm(page);
  await setName(page,'Avery','Brooks');
  await page.getByLabel('Mobile phone').click();await page.keyboard.type('4255550142');
  await expect(bar(page,'Save')).toBeEnabled();
  await bar(page,'Save').click();
  await expect(page.locator('.page-person')).toBeVisible();await settled(page);
  await expect(page.locator('.cf')).toHaveCount(0);
  await expect(page.getByText('(425) 555-0142').first()).toBeVisible();
  await button(page,'edit').click();
  await expect(page.getByText('EDIT MICROSOFT ACCOUNT CONTACT',{exact:true})).toBeVisible();await settled(page);
  // 50: numbers are formatted and Save stays disabled until something changes.
  await expect(page.getByLabel('Mobile phone')).toHaveValue('(425) 555-0142');
  await expect(page.locator('.cf-name>span')).toHaveText('Avery Brooks');
  await expect(bar(page,'Save')).toBeDisabled();
  await page.getByLabel('Mobile phone').click();await page.keyboard.type('9');
  await expect(bar(page,'Save')).toBeEnabled();
  await page.keyboard.press('Backspace');await expect(bar(page,'Save')).toBeDisabled();
  await page.keyboard.type('7');
  // Save with the keyboard still open: back to the profile showing the new number.
  await bar(page,'Save').click();
  await expect(page.locator('.page-person')).toBeVisible();await expect(page.locator('.cf')).toHaveCount(0);
  await expect(page.getByText('(425) 555-01427').first()).toBeVisible();
  await back(page);await expect(page.locator('.people-hub')).toBeVisible();
  await expect(page.getByRole('button',{name:/Avery Brooks/})).toBeVisible();
});

test('adding a photo runs CHOOSE PICTURE and the crop and shows the picture on the tile',async({page})=>{
  await openForm(page);
  await button(page,'add photo').click();
  await expect(page.getByText('CHOOSE PICTURE',{exact:true})).toBeVisible();
  // Back leaves the picker for the form; the tile still offers a photo.
  await back(page);await expect(page.locator('.pf')).toHaveCount(0);await expect(page.locator('.cf-photo')).toHaveText('add photo');
  await button(page,'add photo').click();
  await page.locator('.photo-thumbs button').first().click();
  await page.locator('.pf.crop').getByRole('button',{name:'accept'}).click();
  await expect(page.locator('.pf')).toHaveCount(0);
  const tile=page.locator('.cf-photo');
  await expect.poll(()=>tile.evaluate(el=>el.style.backgroundImage)).toContain('data:image/jpeg');
  await expect(tile).toHaveText('');
  expect(await rect(page,tile)).toEqual([24,128,173,173]);
  await expect(bar(page,'Save')).toBeEnabled();
});

test('Back closes the keyboard, then a page, then leaves the form; Cancel leaves at once',async({page})=>{
  await openForm(page);
  await page.getByLabel('Personal email').click();
  await back(page);await expect(keyboard(page)).toHaveCount(0);await expect(page.locator('.cf')).toBeVisible();
  await page.locator('.cf-main').getByRole('button',{name:'other',exact:true}).click();
  await back(page);await expect(pickerItems(page)).toHaveCount(0);await expect(page.locator('.cf')).toBeVisible();
  await back(page);await expect(page.locator('.cf')).toBeHidden();
  await expect(page.locator('.people-hub')).toBeVisible();
  await button(page,'new').click();await expect(page.locator('.cf')).toBeVisible();await settled(page);
  await page.getByLabel('Mobile phone').click();
  await bar(page,'Cancel').click();await expect(page.locator('.cf')).toBeHidden();
  await expect(page.locator('.people-hub')).toBeVisible();
});

test('the Phone keypad Save button opens the form with the dialed number',async({page})=>{
  await boot(page);await launch(page,'Phone','.native-phone');
  await button(page,'keypad').click();
  for(const digit of '4255550123')await button(page,'Dial '+digit).click();
  await button(page,'save').click();
  await expect(page.locator('.cf')).toBeVisible();await settled(page);
  await expect(page.getByLabel('Mobile phone')).toHaveValue('4255550123');
  await expect(bar(page,'Save')).toBeEnabled();
});

test('a swipe that starts on a field scrolls the form to its end and does not open the keyboard (a7ac6314 step 6)',async({page})=>{
  await openForm(page);
  const body=page.locator('.cf-main .cf-body'),mark=page.locator('.cf-main .cf-mark');
  // The recorded finger lands on Mobile phone (276,546) and flicks up to (304,71): the page scrolls, no field is focused.
  await replayPointerPath(page,[[0,276,546],[60,281,527],[120,284,493],[180,284,440],[240,287,370],[300,290,287],[360,293,197],[420,300,121],[480,303,77],[516,304,71]]);
  await expect(mark).toHaveCSS('opacity','1');
  await expect(keyboard(page)).toHaveCount(0);
  await expect.poll(()=>body.evaluate(el=>el.scrollTop)).toBe(487);
  // 34-form-bottom-other-fields: the "+ other" circle ends at y550 with 100px of page below it.
  expect(await rect(page,page.locator('.cf-main .cf-plus').last())).toEqual([24,550,43,43]);
  await expect(mark).toHaveCSS('opacity','0');
  // A tap on the same field still focuses it.
  await body.evaluate(el=>{el.scrollTop=0});
  await page.getByLabel('Mobile phone').click();await expect(page.getByLabel('Mobile phone')).toBeFocused();
  await expect(keyboard(page)).toHaveAttribute('data-mode','phone');
});
