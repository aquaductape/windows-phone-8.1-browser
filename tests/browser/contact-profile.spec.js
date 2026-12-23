import {test,expect,boot,navigationButton,launch,settled} from './phone.js';
import {readScreenshot} from './png-ink.js';

// Native evidence: scratchpad journey 36-40 and 55-56 (the contact card and People list of the emulator), recording
// a7ac6314 (People: ROOMS "+" -> ADD NEW, CONTACTS menu). Contacts start empty; these tests add them to the shared
// store (the development hook in contacts.js is the same module instance the app renders from).
const addContact=(page,fields)=>page.evaluate(fields=>globalThis.__contacts.addContact(fields,'#3e65ff'),fields);
const full={title:'Designer',first:'Avery',middle:'Jordan',last:'Brooks',suffix:'Jr.',company:'Northwind',job:'Lead Designer',office:'Building 4',
  birthday:'9/11/2015',anniversary:'12/11/2026',significant:'Sam Brooks',children:'Riley',notes:'Met at the design summit.',website:'northwind.example',
  phones:[['mobile','4255550142'],['work','2065550199']],emails:[['personal','avery.brooks@example.com'],['work','avery@northwind.example']],
  address:{street:'1 Harbor Way\nSeattle\nWA',city:'Seattle',state:'WA',zip:'98101',country:'United States',type:'work'}};
const display=page=>page.locator('.display').boundingBox();
const rect=async(page,locator)=>{const d=await display(page),b=await locator.boundingBox();return [b.x-d.x,b.y-d.y,b.width,b.height].map(Math.round)};
const shot=async page=>readScreenshot(await page.locator('.display').screenshot());
// Top edge of every horizontal band of pixels accepted by `match` inside x0..x1 and y0..y1.
function bandTops(image,[x0,x1,y0,y1],match){
  const tops=[];let inside=false;
  for(let y=y0;y<y1;y++){
    let hit=false;
    for(let x=x0;x<x1&&!hit;x++){const i=(y*image.width+x)*image.channels;hit=match(image.pixels[i],image.pixels[i+1],image.pixels[i+2])}
    if(hit&&!inside)tops.push(y);
    inside=hit;
  }
  return tops;
}
const white=(r,g,b)=>r>200&&g>200&&b>200,accent=(r,g,b)=>b>200&&r<120&&g<150,anyInk=(r,g,b)=>r+g+b>120;
function near(actual,expected,slack=1){
  expect(actual,`band tops ${actual} vs ${expected}`).toHaveLength(expected.length);
  actual.forEach((y,i)=>expect(Math.abs(y-expected[i]),`band ${i}: ${actual} vs ${expected}`).toBeLessThanOrEqual(slack));
}
const scrollProfile=(page,top)=>page.evaluate(top=>{document.querySelector('.route-session[data-active=true] .cp-scroll').scrollTop=top},top);
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function openProfile(page,fields=full){
  await boot(page);const id=await addContact(page,fields);
  await launch(page,'People','.people-hub');
  await page.locator('.people-contact').first().click();
  await expect(page.locator('.contact-profile')).toBeVisible();await settled(page);
  // The page's own entry turn must have finished before pixel bands are read.
  await expect.poll(()=>page.locator('.route-session[data-active=true] .page').evaluate(el=>el.getAnimations().filter(a=>a.playState==='running').length)).toBe(0);
  return id;
}

test('the People list shows the filter line, an accent letter tile and a grey tile for each contact',async({page})=>{
  await boot(page);await launch(page,'People','.people-hub');
  await expect(page.locator('.people-filter-note')).toHaveCount(0);
  await expect(button(page,'import contacts from SIM')).toBeDisabled();
  await addContact(page,full);
  const note=page.locator('.people-filter-note');
  await expect(note).toHaveText('showing contacts with phone numbers');
  await expect(note.locator('button')).toHaveCSS('color','rgb(62, 101, 255)');
  // 40-people-contacts-with-new: tiles 62px at y205 and y279, the name starts 14px right of the tile.
  const letter=page.locator('.people-contact-letter'),tile=page.locator('.people-contact .people-avatar');
  await expect.poll(()=>rect(page,letter)).toEqual([24,205,62,62]);
  await expect(letter).toHaveText('a');await expect(letter).toHaveCSS('background-color','rgb(62, 101, 255)');
  await expect.poll(()=>rect(page,tile)).toEqual([24,279,62,62]);
  await expect(tile).toHaveCSS('background-color','rgb(51, 51, 51)');
  await expect(page.locator('.people-contact>span:last-child')).toHaveText('Designer Avery Brooks Jr.');
  // The native pane clips the long name at x428 ("Designer Avery Broo").
  const name=page.locator('.people-contact>span:last-child');
  expect((await rect(page,name))[0]+(await rect(page,name))[2]).toBeLessThanOrEqual(428);
  await note.locator('button').click();
  await expect(page.getByText('FILTER CONTACTS',{exact:true})).toBeVisible();
});

test('the contact card lists actions in native order with accent detail lines, then grey info rows',async({page})=>{
  await openProfile(page);
  await expect(page.locator('.contact-profile>header>p')).toHaveText('DESIGNER AVERY JORDAN BROOKS JR.');
  await expect(page.locator('.contact-profile>header>small')).toHaveText('Microsoft account');
  await expect(page.locator('.cp-pivot button')).toHaveText(['profile','connect']);
  await expect(page.locator('.cp-action>b')).toHaveText(['call mobile','text','call work','send email','send email','map work address','view website']);
  await expect(page.locator('.cp-action>small')).toHaveText(['(425) 555-0142','SMS','(206) 555-0199','avery.brooks@example.com','avery@northwind.example','1 Harbor Way','Seattle, WA  98101','northwind.example']);
  await expect(page.locator('.cp-info>b')).toHaveText(['company','job title','office location','birthday','anniversary','significant other','children','notes']);
  await expect(page.locator('.cp-info>small')).toHaveText(['Northwind','Lead Designer','Building 4','9/11/2015','12/11/2026','Sam Brooks','Riley','Met at the design summit.']);
  // 36-contact-profile-top: scroll viewport from y217 to the 72px bar, three pin/link/edit commands.
  await expect.poll(()=>rect(page,page.locator('.cp-scroll'))).toEqual([0,217,480,511]);
  await expect.poll(()=>rect(page,page.locator('.contact-profile>.app-bar'))).toEqual([0,728,480,72]);
  await expect(page.locator('.contact-profile .app-command')).toHaveCount(3);
  await expect(page.locator('.cp-action>small').first()).toHaveCSS('color','rgb(62, 101, 255)');
  await expect(page.locator('.cp-info>b').first()).toHaveCSS('color','rgb(153, 153, 153)');
  // Ink bands against the native PNG: header 55, pivot 116, titles every 87px (225, 316, 399, 486, 573, 660).
  const image=await shot(page);
  near(bandTops(image,[20,260,40,75],white),[55]);
  near(bandTops(image,[20,240,100,200],white),[116]);
  near(bandTops(image,[20,300,217,728],white),[225,316,399,486,573,660]);
  near(bandTops(image,[20,300,217,728],accent),[265,352,439,526,613,700,722]);
});

test('scrolling the card brings the grey info rows up at the native positions',async({page})=>{
  await openProfile(page);
  // 37-contact-profile-middle (scrollTop 430 in this layout): map row at 230, grey rows at 600 and 687.
  await scrollProfile(page,430);
  await expect.poll(async()=>(await page.locator('.cp-scroll').evaluate(el=>el.scrollTop))).toBe(430);
  let image=await shot(page);
  near(bandTops(image,[20,300,217,728],white).slice(0,2),[230,339]);
  near(bandTops(image,[20,300,217,728],anyInk).filter(y=>y>590),[600,640,687]);
  // 38-contact-profile-lower: the next title lands at 294, then 381.
  await scrollProfile(page,736);
  await expect.poll(async()=>(await page.locator('.cp-scroll').evaluate(el=>el.scrollTop))).toBe(736);
  image=await shot(page);
  near(bandTops(image,[20,300,217,728],anyInk).filter(y=>y>240&&y<430),[247,294,334,381,421]);
});

test('a contact photo sits above the actions at 173px like the native card',async({page})=>{
  await boot(page);
  await addContact(page,{...full,photo:await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=200;const g=c.getContext('2d');g.fillStyle='#e8e8e8';g.fillRect(0,0,200,200);return c.toDataURL()})});
  await launch(page,'People','.people-hub');
  await expect(page.locator('.people-contact .people-avatar')).toHaveCSS('background-image',/url\("data:image\/png/);
  await page.locator('.people-contact').first().click();
  await expect(page.locator('.cp-photo')).toBeVisible();await settled(page);
  // 56-profile-with-photo: tile (24,229)-(197,402); "call mobile" ink top at 445.
  await expect.poll(()=>rect(page,page.locator('.cp-photo'))).toEqual([24,229,173,173]);
  near(bandTops(await shot(page),[20,300,405,728],white).slice(0,2),[445,536]);
});

test('the call, text, email, map and edit rows act like the native card',async({page})=>{
  await openProfile(page);
  await button(page,'edit').click();
  await expect(page.locator('.page-editcontact')).toBeVisible();await settled(page);
  await navigationButton(page,'Back').click();await expect(page.locator('.contact-profile')).toBeVisible();await settled(page);
  await page.locator('.cp-action',{hasText:'send email'}).first().click();
  await expect(page.getByRole('alertdialog',{name:'Microsoft account'})).toBeVisible();
  await navigationButton(page,'Back').click();await expect(page.getByRole('alertdialog')).toBeHidden();
  await page.locator('.cp-action',{hasText:'map work address'}).click();
  await expect(page.getByRole('alertdialog',{name:"Can't connect"})).toBeVisible();
  await navigationButton(page,'Back').click();
  await page.locator('.cp-action',{hasText:'call work'}).click();
  const call=page.locator('.route-session[data-active="true"] .call-screen');
  await expect(call.getByRole('heading')).toHaveText('Designer Avery Brooks Jr.');
  await expect(call).toContainText('Work: (206) 555-0199');
  await call.getByRole('button',{name:'end call'}).click();
  await expect(page.locator('.contact-profile')).toBeVisible({timeout:5000});await settled(page);
  await page.locator('.cp-action',{hasText:'text'}).first().click();
  await expect(page.locator('.thread-header h1')).toHaveText('Designer Avery Brooks Jr.');
});

test('an edited contact updates the open card without rebuilding unrelated rows',async({page})=>{
  const id=await openProfile(page);
  await page.evaluate(id=>globalThis.__contacts.updateContact(id,{company:'Contoso',phones:[['mobile','2065550123']]}),id);
  await expect(page.locator('.cp-info>small').first()).toHaveText('Contoso');
  await expect(page.locator('.cp-action>small').first()).toHaveText('(206) 555-0123');
  await expect(page.locator('.cp-action>b').first()).toHaveText('call mobile');
});

test('a card with one number and no extras shows only what exists',async({page})=>{
  await openProfile(page,{first:'Sam',last:'Fields',phones:[['mobile','5550123']]});
  await expect(page.locator('.contact-profile>header>p')).toHaveText('SAM FIELDS');
  await expect(page.locator('.cp-action>b')).toHaveText(['call mobile','text']);
  await expect(page.locator('.cp-action>small').first()).toHaveText('555-0123');
  await expect(page.locator('.cp-info')).toHaveCount(0);await expect(page.locator('.cp-photo')).toHaveCount(0);
  await button(page,'More options').click();
  await expect(page.locator('.contact-profile>.app-bar')).toHaveClass(/expanded/);
});

const roomsPage=async page=>{
  for(let i=0;i<2;i++){await page.mouse.move(398,478);await page.mouse.down();await page.mouse.move(55,478,{steps:14});await page.mouse.up();await page.waitForTimeout(950)}
  await expect(page.locator('.route-session[data-active=true] .people-pane[aria-hidden=false]')).toHaveAttribute('aria-label','ROOMS');
};

test('the ROOMS plus opens the native ADD NEW page and Back returns to ROOMS',async({page})=>{
  await boot(page);await launch(page,'People','.people-hub');await roomsPage(page);
  await button(page,'new').click();
  const add=page.locator('.people-add-new');
  await expect(add).toBeVisible();
  await expect(add.locator('p')).toHaveText('ADD NEW');
  await expect(add.locator('b')).toHaveText(['Room','Group']);
  await expect(add.locator('small')).toHaveText(['Chat and share with family and friends.','Stay current with folks you want to follow.']);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(add).toHaveCSS('background-color','rgb(31, 31, 31)');
  await expect(page.locator('.status-bar')).toHaveCSS('background-color','rgb(31, 31, 31)');
  // Native frame 481: title ink 55, Room 128 / subtitle 166, Group 215 / subtitle 253.
  await page.waitForTimeout(250);
  const image=await shot(page);
  near(bandTops(image,[20,300,40,75],white),[55]);
  near(bandTops(image,[20,300,100,300],a=>a>150),[128,166,215,253],2);
  await navigationButton(page,'Back').click();
  await expect(add).toBeHidden();
  await expect(page.locator('.route-session[data-active=true] .people-pane[aria-hidden=false]')).toHaveAttribute('aria-label','ROOMS');
});

test('the CONTACTS menu lists settings and add an account and Back closes it',async({page})=>{
  await boot(page);await launch(page,'People','.people-hub');
  await button(page,'More options').click();
  const menu=page.locator('.people-bottom-bar .more-options button');
  await expect(menu).toHaveText(['settings','add an account']);
  await expect.poll(()=>rect(page,page.locator('.people-bottom-bar'))).toEqual([0,472,480,328]);
  await navigationButton(page,'Back').click();
  await expect(menu).toHaveCount(0);await expect(page.locator('.people-hub')).toBeVisible();
});
