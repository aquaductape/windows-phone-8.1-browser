import {test,expect,boot,navigationButton,launch,settled} from './phone.js';

// Contacts start empty on the emulator; the contact form is covered by the People specs. These tests add a
// contact straight to the shared store (the same module instance the app uses) and drive Phone like a user.
const addContact=(page,fields)=>page.evaluate(async fields=>{
  const url=performance.getEntriesByType('resource').map(entry=>entry.name).find(name=>/\/src\/contacts\.js/.test(name))||'/src/contacts.js';
  return (await import(url)).addContact(fields,'#3e65ff');
},fields);
const avery={title:'Designer',first:'Avery',middle:'Jordan',last:'Brooks',suffix:'Jr.',phones:[['mobile','4255550142'],['work','2065550199']]};
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const display=page=>page.locator('.display').boundingBox();
const rect=async(page,locator)=>{const d=await display(page),b=await locator.boundingBox();return [b.x-d.x,b.y-d.y,b.width,b.height].map(Math.round)};

test('the Start tile, the Phone header and the call screen say "Phone", not the fake carrier',async({page})=>{
  await boot(page);
  await expect(page.locator('.native-start-label',{hasText:'Phone'})).toBeVisible();
  await expect(page.locator('.native-start-label',{hasText:'Fake GSM'})).toHaveCount(0);
  await launch(page,'Phone','.native-phone');
  await expect(page.locator('.native-phone header>p')).toHaveText('Phone');
  await button(page,'keypad').click();await expect(page.locator('.native-dialer>header')).toHaveText('Phone');
});

test('CALL A CONTACT starts empty and "add some contacts" opens People',async({page})=>{
  await boot(page);await launch(page,'Phone','.native-phone');
  await button(page,'contacts').click();
  await expect(page.locator('.phone-pick .message-caption')).toHaveText('CALL A CONTACT');
  await expect(page.locator('.phone-pick .message-no-contacts p')).toHaveText("We couldn't find any contacts for that.");
  await expect(page.locator('.phone-pick').getByRole('button',{name:'select'})).toHaveCount(0);
  // The only app-bar command is search, centred in the grey bar.
  const bar=page.locator('.phone-pick>footer');
  await expect.poll(()=>rect(page,bar)).toEqual([0,728,480,72]);
  await expect(bar.getByRole('button',{name:'search'})).toBeVisible();
  await button(page,'add some contacts').click();
  await expect(page.locator('.people-hub')).toBeVisible();
});

test('phone book to number chooser to call screen to ENDED to a history row with a contact-card button',async({page})=>{
  await boot(page);
  const id=await addContact(page,avery);
  await launch(page,'Phone','.native-phone');
  await button(page,'contacts').click();
  const row=page.locator('.phone-pick .people-contact');
  await expect(row).toHaveText('Designer Avery Brooks Jr.');
  // native 41-call-a-contact-list: accent letter tile 62px at y143, grey placeholder tile 74px below it.
  await expect.poll(()=>rect(page,page.locator('.phone-pick .people-contact-letter'))).toEqual([24,143,62,62]);
  await expect(page.locator('.phone-pick .people-contact-letter')).toHaveText('a');
  await expect(page.locator('.phone-pick .people-contact-letter')).toHaveCSS('background-color','rgb(62, 101, 255)');
  await expect.poll(()=>rect(page,row.locator('.people-avatar'))).toEqual([24,217,62,62]);
  await expect(row.locator('.people-avatar')).toHaveCSS('background-color','rgb(51, 51, 51)');
  await row.click();
  // Two numbers: the chooser names the contact in full and lists each number.
  const title=page.locator('.phone-pick-title');
  await expect(title.locator('h1')).toHaveText('Designer Avery Jordan Brooks Jr.');
  await expect(title.locator('h1')).toHaveCSS('text-transform','uppercase');
  await expect(title.locator('p')).toHaveText('Microsoft account');
  const numbers=page.locator('.phone-number-row');
  await expect(numbers).toHaveText(['mobile phone(425) 555-0142','work phone(206) 555-0199']);
  await expect.poll(()=>rect(page,numbers.first())).toEqual([24,120,456,87]);
  await numbers.first().click();
  const call=page.locator('.route-session[data-active="true"] .call-screen');
  await expect(call.locator('.call-state')).toHaveText('DIALING...');
  await expect(call.locator('.call-status')).toContainText('Phone');
  await expect(call.getByRole('heading')).toHaveText('Designer Avery Brooks Jr.');
  await expect(call.locator('.call-number')).toHaveText('Mobile: (425) 555-0142');
  await settled(page);
  await expect.poll(()=>page.locator('.page-call').evaluate(el=>el.getAnimations().every(a=>a.playState==='finished'))).toBe(true);
  // native 43-call-dialing: 3x3 grid of 156x94 buttons with 6px gaps, accent "end call" spanning two columns.
  const d=await display(page);
  const grid=await call.locator('.call-buttons>button').evaluateAll((list,d)=>list.map(el=>{const b=el.getBoundingClientRect();return [el.getAttribute('aria-label')||el.textContent,el.disabled,Math.round(b.x-d.x),Math.round(b.y-d.y),Math.round(b.width),Math.round(b.height)]}),d);
  expect(grid).toEqual([
    ['speaker',false,0,506,156,94],['mute',false,162,506,156,94],['Bluetooth',true,324,506,156,94],
    ['hold',true,0,606,156,94],['video',false,162,606,156,94],['add call',true,324,606,156,94],
    ['end call',false,0,706,318,94],['keypad',false,324,706,156,94]]);
  await expect(call.getByRole('button',{name:'end call'})).toHaveCSS('background-color','rgb(62, 101, 255)');
  await expect(call.getByRole('button',{name:'Bluetooth'})).toHaveCSS('color','rgb(136, 136, 136)');
  await expect(call.getByRole('button',{name:'speaker'})).toHaveCSS('background-color','rgb(56, 56, 56)');
  expect(await call.locator('.call-state').evaluate(el=>getComputedStyle(el).color)).toBe('rgb(62, 101, 255)');
  await page.waitForTimeout(1100);
  await call.getByRole('button',{name:'end call'}).click();
  await expect(call.locator('.call-state')).toHaveText(/^00:0[1-9] ENDED$/);
  await expect(call.locator('.call-buttons')).toHaveCount(0);
  // The finished call returns to the Phone history that started it, skipping the phone book.
  await expect(page.locator('.native-phone')).toBeVisible();await settled(page);
  const entry=page.locator('.phone-call');
  await expect(entry).toHaveCount(1);
  await expect(entry.locator('button').first().locator('span')).toHaveText('Designer Avery Brooks Jr.');
  await expect(entry.locator('small')).toHaveText(/^Outgoing, Mobile, (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2}:\d{2}[ap]$/);
  // native 45-history-entry: 38px contact-card circle at x418 y206.
  await expect.poll(()=>rect(page,entry.locator('.phone-call-card'))).toEqual([418,206,38,38]);
  await entry.locator('.phone-call-card').click();
  await expect(page.locator('.route-session[data-active="true"] .page-person')).toBeVisible();
  expect(id).toBeTruthy();
});

test('history redials, speed dial adds through the number chooser and edit removes the entry',async({page})=>{
  await boot(page);await addContact(page,avery);await launch(page,'Phone','.native-phone');
  await button(page,'speed dial').click();
  await expect(page.locator('.native-phone-empty')).toHaveText('Looking for quicker calling? Tap the plus sign to add someone to speed dial.');
  await button(page,'add').click();
  await expect(page.locator('.phone-pick .message-caption')).toHaveText('ADD TO SPEED DIAL');
  // ADD TO SPEED DIAL keeps the select command beside search.
  await expect(page.locator('.phone-pick').getByRole('button',{name:'select'})).toBeVisible();
  await page.locator('.phone-pick .people-contact').click();
  await page.locator('.phone-number-row').nth(1).click();
  await expect(page.locator('.native-phone')).toBeVisible();await settled(page);
  const entry=page.locator('.phone-speed');
  await expect(entry).toHaveText('Designer Avery Brooks Jr.Work');
  // native 48-speed-dial-entry: 62px grey placeholder square at x24 y203.
  await expect.poll(()=>rect(page,entry.locator('i'))).toEqual([24,203,62,62]);
  await expect(entry.locator('i')).toHaveCSS('background-color','rgb(51, 51, 51)');
  await entry.click();
  const call=page.locator('.route-session[data-active="true"] .call-screen');
  await expect(call.locator('.call-number')).toHaveText('Work: (206) 555-0199');
  await call.getByRole('button',{name:'end call'}).click();
  await expect(page.locator('.native-phone')).toBeVisible();await settled(page);
  // Back on the pivot the call was started from, then edit removes the entry.
  await expect(page.locator('.native-phone header .selected')).toHaveText('speed dial');
  await page.locator('.native-phone-more').click();
  await page.getByRole('button',{name:'edit',exact:true}).click();
  await entry.click();
  await expect(page.locator('.native-phone-empty')).toHaveText('Looking for quicker calling? Tap the plus sign to add someone to speed dial.');
  await button(page,'history').click();
  await expect(page.locator('.phone-call small')).toHaveText(/^Outgoing, Work, /);
  await page.locator('.phone-call>button').first().click();
  await expect(page.locator('.route-session[data-active="true"] .call-screen .call-state')).toHaveText('DIALING...');
});

test('keypad calls show the formatted number as the name and history can be cleared',async({page})=>{
  await boot(page);await launch(page,'Phone','.native-phone');
  await button(page,'keypad').click();await settled(page);
  for(const digit of '4255550142')await button(page,'Dial '+digit).click();
  await button(page,'call').click();
  const call=page.locator('.route-session[data-active="true"] .call-screen');
  await expect(call.getByRole('heading')).toHaveText('(425) 555-0142');
  await expect(call.locator('.call-number')).toHaveCount(0);
  await call.getByRole('button',{name:'end call'}).click();
  // Ending a keypad call also lands on the Phone history.
  await expect(page.locator('.native-phone')).toBeVisible();await settled(page);
  await expect(page.locator('.phone-call small')).toHaveText(/^Outgoing, \w{3} \d{1,2}:\d{2}[ap]$/);
  await expect(page.locator('.phone-call-card')).toHaveCount(0);
  await page.locator('.native-phone-more').click();
  await page.getByRole('button',{name:'delete all'}).click();
  await expect(page.locator('.native-phone-empty')).toHaveText('Calls you make or receive will appear here. Tap the keypad icon to call someone.');
});

// a7ac6314 drag 15 (frames 3079-3433): a finger pulled up from the ellipsis raises the bar's top edge to the finger,
// clamps at the open height (473) and, released back at the bottom, settles closed without moving the page.
test('dragging the collapsed bar follows the finger, clamps open, and settles by release position',async({page})=>{
  await boot(page);await launch(page,'Phone','.native-phone');
  await expect.poll(()=>page.locator('.page-phone').evaluate(el=>el.getAnimations().every(a=>a.playState==='finished'))).toBe(true);
  const d=await display(page),footer=page.locator('.native-phone footer');
  const top=async()=>Math.round((await footer.boundingBox()).y-d.y);
  const surface=page.locator('.scrollbox>.scroll-surface');
  await page.mouse.move(d.x+428,d.y+756);await page.mouse.down();
  await page.mouse.move(d.x+430,d.y+735,{steps:3});expect(await top()).toBe(728);
  for(const [y,expected] of [[667,667],[578,578],[489,489],[430,473]]){
    await page.mouse.move(d.x+431,d.y+y,{steps:6});
    await expect.poll(top,{message:'bar top at finger y'+y}).toBeGreaterThanOrEqual(expected-4);
    await expect.poll(top).toBeLessThanOrEqual(expected+4);
  }
  // Labels and the menu rows appear with the bar; the page behind never rubber-bands.
  await expect(page.locator('.phone-options')).toBeVisible();await expect(page.locator('.phone-command small').first()).toBeVisible();
  expect(await surface.evaluate(el=>el.style.translate)).toBe('');
  await page.mouse.move(d.x+417,d.y+640,{steps:6});await page.mouse.move(d.x+415,d.y+727,{steps:6});
  await page.mouse.up();
  await expect.poll(top).toBe(728);await expect(footer).not.toHaveAttribute('data-expanded');
  await expect(page.locator('.phone-options')).toHaveCount(0);
  await expect(page.locator('.native-phone-more')).toHaveAttribute('aria-expanded','false');
  // Released while more than half open, the bar settles open and the release does not also toggle it shut.
  await page.mouse.move(d.x+428,d.y+756);await page.mouse.down();await page.mouse.move(d.x+430,d.y+520,{steps:8});await page.mouse.up();
  await expect.poll(top).toBe(473);await expect(page.locator('.native-phone-more')).toHaveAttribute('aria-expanded','true');
  // Tapping the ellipsis eases it shut over ~190 ms rather than jumping.
  await page.locator('.native-phone-more').click();
  const seen=new Set();for(let i=0;i<8;i++){seen.add(await top());await page.waitForTimeout(25)}
  expect(seen.size,'the bar passes through intermediate heights').toBeGreaterThan(2);
  await expect.poll(top).toBe(728);
});

test('a long history scrolls inside the list above the bar and keeps its rows reachable',async({page})=>{
  await boot(page);await launch(page,'Phone','.native-phone');
  await page.evaluate(async()=>{
    const url=performance.getEntriesByType('resource').map(entry=>entry.name).find(name=>/\/src\/calls\.js/.test(name))||'/src/calls.js';
    const calls=await import(url);
    for(let i=0;i<14;i++)calls.logCall({id:'call-'+i,name:'Caller '+i,number:'555-01'+String(i).padStart(2,'0'),kind:'mobile'});
  });
  const list=page.locator('.native-phone-list'),d=await display(page);
  await expect(page.locator('.phone-call')).toHaveCount(14);
  const geometry=await list.evaluate(el=>({overflow:el.scrollHeight>el.clientHeight,bottom:el.getBoundingClientRect().bottom,overflowY:getComputedStyle(el).overflowY}));
  expect(geometry.overflow).toBe(true);expect(geometry.overflowY).toBe('auto');
  expect(Math.round(geometry.bottom-d.y)).toBeLessThanOrEqual(728);
  await list.evaluate(el=>{el.scrollTop=el.scrollHeight});
  const last=page.locator('.phone-call').first(); // newest first: Caller 13 on top, Caller 0 at the bottom
  await expect(last.locator('span')).toHaveText('Caller 13');
  const bottomRow=await page.locator('.phone-call').last().boundingBox();
  expect(bottomRow.y+bottomRow.height-d.y).toBeLessThanOrEqual(729);
  expect(bottomRow.y-d.y).toBeGreaterThan(400);
});
