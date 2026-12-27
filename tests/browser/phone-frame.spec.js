import {test,expect,boot,launch,settled,navigationButton} from './phone.js';

const box=(page,selector)=>page.locator(selector).first().boundingBox();
const model=page=>page.getByLabel('phone model'),old=page=>page.locator('.navigation-bar svg').first();
const mm={520:[64,119.9],630:[66.7,129.5],800:[61.2,116.5],820:[68.5,123.8],920:[70.8,130.3],1020:[71.4,130.4]};

test.describe('on a desktop',()=>{
 test.use({viewport:{width:1500,height:950}});

 test('the bare phone keeps 480 by 800 when there is room, and fills a shorter window',async({page})=>{
  await boot(page);
  await expect(model(page)).toHaveValue('');
  expect(await box(page,'.phone')).toEqual({x:510,y:48.5,width:480,height:800});
  expect(await box(page,'.navigation-bar')).toEqual({x:510,y:848.5,width:480,height:53});
  await page.setViewportSize({width:1500,height:700});
  expect(await box(page,'.phone')).toEqual({x:510,y:0,width:480,height:647});
 });

 test('every model shows a 480 by 800 display at its real size, with white keys and no line above them',async({page})=>{
  await boot(page);const scale=[];
  for(const [name,[width]] of Object.entries(mm)){
   await model(page).selectOption(name);
   await expect(page.locator('html')).toHaveAttribute('data-frame',name);
   const phone=await box(page,'.phone'),art=await box(page,'.phone-frame svg'),bar=await box(page,'.navigation-bar');
   expect(phone.height/phone.width).toBeCloseTo(5/3,1);
   expect(art.y).toBeGreaterThanOrEqual(0);expect(art.y+art.height).toBeLessThanOrEqual(950);
   expect(bar.y).toBeGreaterThanOrEqual(phone.y+phone.height-1);expect(bar.y+bar.height).toBeLessThan(art.y+art.height);
   // The case's own outline, without the side keys or the margin around the drawing.
   scale.push(await page.locator('.phone-frame svg').evaluate((svg,width)=>{
    const path=[...svg.querySelectorAll(':scope>path')].map(el=>el.getBBox()).sort((a,b)=>b.width-a.width)[0];
    return path.width*svg.getBoundingClientRect().width/svg.viewBox.baseVal.width/width;
   },width));
   await expect(page.locator('.navigation-bar')).toHaveCSS('box-shadow','none');
   expect(await old(page).isVisible(),'only the 800 has the old keys').toBe(name==='800');
  }
  expect(Math.max(...scale)/Math.min(...scale),'one scale for all').toBeLessThan(1.02);
  await page.reload();await expect(page.locator('html')).toHaveAttribute('data-frame','1020');
  await model(page).selectOption('');await expect(page.locator('html')).not.toHaveAttribute('data-frame');
  expect((await box(page,'.phone')).width).toBe(480);
 });

 test('paint follows the accent until another colour is picked',async({page})=>{
  await boot(page);await expect(page.getByRole('radio',{name:'black'})).toBeHidden();
  await model(page).selectOption('520');
  const painted=()=>page.locator('.phone-frame').evaluate(el=>{const probe=el.appendChild(document.createElement('i'));probe.style.color='var(--paint)';const color=getComputedStyle(probe).color;probe.remove();return color});
  await expect.poll(painted).toBe('rgb(62, 101, 255)');
  await page.getByRole('radio',{name:'white'}).check();
  expect(await painted()).toBe('rgb(241, 241, 241)');
 });

 test('the phone works inside a frame chosen while it runs',async({page})=>{
  await boot(page);await model(page).selectOption('920');await expect(page.locator('html')).toHaveAttribute('data-frame','920');await settled(page);
  const phone=await box(page,'.phone'),y=phone.y+phone.height*.6;
  await page.mouse.move(phone.x+phone.width*.9,y);await page.mouse.down();await page.mouse.move(phone.x+phone.width*.1,y,{steps:10});await page.mouse.up();await settled(page);
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');
  expect((await box(page,'.home-pane-apps')).x).toBeCloseTo(phone.x,0);
  await page.locator('.native-app-column').getByRole('button',{name:'Calendar',exact:true}).click();
  await expect(page.locator('.native-calendar')).toBeVisible();await settled(page);
  expect((await box(page,'.native-calendar')).height).toBeCloseTo(phone.height-phone.width*32/480,0);
  await navigationButton(page,'Start').click();await expect(page.locator('.home-session')).toBeVisible();
 });
});

test('Browser settings bring the Lumia 800 keys to any phone',async({page})=>{
 await boot(page);await expect(old(page)).toBeHidden();
 await page.evaluate(()=>localStorage.setItem('wp81.browser.ui',JSON.stringify({oldKeys:true})));await page.reload();
 await expect(old(page)).toBeVisible();await expect(page.locator('.navigation-bar img').first()).toBeHidden();
});

test.describe('on a phone',()=>{
 test.use({viewport:{width:915,height:900},hasTouch:true,isMobile:true});
 test('no frame or menu is downloaded',async({page})=>{
  const asked=[];page.on('request',request=>{if(/frame/.test(request.url()))asked.push(request.url())});
  await boot(page);await settled(page);
  await expect(page.locator('.frame-menu')).toHaveCount(0);expect(asked).toEqual([]);
 });
});
