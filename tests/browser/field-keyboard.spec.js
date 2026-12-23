import {test,expect,boot,apps,launch,navigationButton,settled} from './phone.js';

// The alarm name, voicemail number, Office find bar and edited Office document take the page's own keyboard:
// inputmode="none" keeps the device keyboard closed, and the Back button closes the page keyboard before anything else.
const key=(page,name)=>page.locator(`.soft-keyboard [data-key="${name}"]`);
const box=async locator=>(await locator.boundingBox());
// The page pans until the field ends 15 px above the keyboard (Calendar's native clearance).
async function clears(field,keyboard){
  const [f,k]=[await box(field),await box(keyboard)];
  expect(Math.abs(k.y-(f.y+f.height)-15)).toBeLessThanOrEqual(1);
}

test('the alarm name opens the plain keyboard, pans clear of it and takes touch, suggestions and Enter',async({page})=>{
  await boot(page);await apps(page);await launch(page,'Alarms','.native-alarms');
  await page.getByRole('button',{name:'add',exact:true}).click();
  await expect(page.locator('.native-alarms')).not.toHaveAttribute('data-motion');
  const name=page.locator('.alarm-form input'),keyboard=page.locator('.alarm-keyboard .soft-keyboard');
  await expect(name).toHaveAttribute('inputmode','none');
  await name.click();
  await expect(keyboard).toHaveAttribute('data-mode','plain');
  await expect.poll(async()=>(await box(keyboard)).y).toBe(320);
  await clears(name,keyboard);
  await name.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  for(let i=0;i<5;i++)await key(page,'Backspace').click();
  await expect(name).toHaveValue('');
  // A real touch on the keyboard types without moving focus out of the field.
  const w=await box(key(page,'w')),cdp=await page.context().newCDPSession(page);
  const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
  await touch('touchStart',w.x+w.width/2,w.y+w.height/2);await touch('touchEnd');
  await key(page,'o').click();
  await expect(name).toHaveValue('Wo');await expect(name).toBeFocused();
  await page.locator('.soft-keyboard-suggestions').getByRole('button',{name:'Work',exact:true}).click();
  await expect(name).toHaveValue('Work ');
  await key(page,'Enter').click();
  await expect(keyboard).toHaveCount(0);await expect(name).not.toBeFocused();
  await expect.poll(async()=>Math.round((await box(name)).y)).toBe(551);
  // Back closes only the keyboard; a press on another field closes it and operates that field.
  await name.click();await expect(keyboard).toBeVisible();
  await navigationButton(page,'Back').click();
  await expect(keyboard).toHaveCount(0);await expect(page.locator('.native-alarms')).toHaveAttribute('data-view','edit');
  await name.click();await expect(keyboard).toBeVisible();
  await page.getByRole('button',{name:'Sound',exact:true}).click();
  await expect(keyboard).toHaveCount(0);await expect(page.locator('.native-alarms')).toHaveAttribute('data-view','sound');
});

test('the voicemail number opens the phone keypad at the foot of Settings and Back closes it first',async({page})=>{
  await boot(page,'/?inspect=settings&view=phonesettings');await settled(page);
  await page.getByRole('switch',{name:'Use default voicemail number'}).click();
  const field=page.getByRole('textbox',{name:'Voicemail number'}),keypad=page.locator('.settings-keyboard .soft-keyboard');
  await expect(field).toHaveAttribute('inputmode','none');
  await field.click();
  await expect(keypad).toHaveAttribute('data-mode','phone');
  await expect.poll(()=>box(keypad)).toEqual({x:0,y:461,width:480,height:339});
  await clears(field,keypad);
  await field.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  await key(page,'Backspace').click();await key(page,'7').click();
  await expect(field).toHaveValue('+1 (425) 444-9997');
  await navigationButton(page,'Back').click();
  await expect(keypad).toHaveCount(0);
  await expect(page.locator('.native-settings')).not.toHaveAttribute('data-keyboard-pan');
  await expect(page.locator('.native-setting-phonesettings')).toBeVisible();
});

test('Office edits the Sample document and finds in it with its own keyboard',async({page})=>{
  await boot(page,'/?inspect=office&view=phone');
  await page.mouse.click(38,303);
  const paper=page.getByRole('article',{name:'Sample document'}),keyboard=page.locator('.office-keyboard .soft-keyboard');
  await expect(paper).toHaveAttribute('inputmode','none');
  // Edit focuses the document with the caret at the start of the first block in view.
  await page.getByRole('button',{name:'edit',exact:true}).click();
  await expect(paper).toBeFocused();await expect(keyboard).toHaveAttribute('data-mode','text');
  expect((await box(paper)).height).toBe(288);
  await key(page,'h').click();await key(page,'i').click();await key(page,'Space').click();
  await expect(paper.locator('h1').first()).toHaveText('Hi Lorem Ipsum Dolor');
  await key(page,'Backspace').click();await key(page,'Enter').click();
  await expect(paper.locator('h1').first()).toHaveText('Hi');
  await navigationButton(page,'Back').click();
  await expect(keyboard).toHaveCount(0);await expect(paper).toHaveAttribute('contenteditable','true');
  await navigationButton(page,'Back').click();
  await expect(paper).toHaveAttribute('contenteditable','false');
  // The find bar rises above the plain keyboard, and Enter finds and closes both.
  await page.getByRole('button',{name:'find',exact:true}).click();
  const find=page.getByRole('textbox',{name:'Find in document'});
  await find.click();await expect(keyboard).toHaveAttribute('data-mode','plain');
  expect((await box(page.locator('.office-reader-tools'))).y+(await box(page.locator('.office-reader-tools'))).height).toBe(320);
  for(const letter of 'maur')await key(page,letter).click();
  await expect(find).toHaveValue('Maur');
  await key(page,'Enter').click();
  await expect(keyboard).toHaveCount(0);await expect(find).toHaveCount(0);
  expect(await paper.evaluate(el=>el.scrollTop)).toBeGreaterThan(600);
});

test('an Office document search suggestion replaces only the word at the caret',async({page})=>{
  await boot(page,'/?inspect=office&view=search');
  const search=page.getByRole('textbox',{name:'search documents'});
  await search.click();await search.fill('sample he');
  await page.locator('.soft-keyboard-suggestions').getByRole('button',{name:'hello',exact:true}).click();
  await expect(search).toHaveValue('sample hello ');
});
