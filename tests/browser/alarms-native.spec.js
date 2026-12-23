import {test,expect,boot,apps,launch,navigationButton} from './phone.js';

const rounded=async el=>Object.values(await el.boundingBox()).map(Math.round);
const button=(page,name)=>page.getByRole('button',{name,exact:true});
// The new page rises over the old one, then the ghosts and their data-motion marker go.
const still=page=>expect(page.locator('.native-alarms')).not.toHaveAttribute('data-motion');
async function open(page){
  await boot(page);await apps(page);await launch(page,'Alarms','.native-alarms');
  await expect(page.getByText('No saved alarms')).toBeVisible();await button(page,'add').click();await still(page);
}

test('Alarms retains native field feedback while held; its time wheel can commit or discard a swipe',async({page})=>{
  await open(page);
  const time=button(page,'Time');await expect(time).toHaveText('7:00 AM');
  expect(await rounded(time)).toEqual([24,230,432,48]);
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,x,y,timestamp)=>cdp.send('Input.dispatchTouchEvent',{type,timestamp,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
  // Native 683e3ac1 starts the Time contact at (42,248), moves while held, then opens on release.
  await touch('touchStart',42,248);await page.waitForTimeout(160);await touch('touchMove',46,249);
  await expect(time).toHaveCSS('background-color','rgb(62, 101, 255)');await expect(time).not.toHaveCSS('transform','none');
  await touch('touchEnd');const minute=button(page,'Minute');await expect(minute).toHaveText('00');
  expect(await rounded(minute)).toEqual([172,344,136,136]);
  const t=await page.evaluate(()=>Date.now()/1000);
  await touch('touchStart',194,440,t);
  for(let i=1;i<=8;i++)await touch('touchMove',194,440-i*150/8,t+i*.04);
  await touch('touchEnd',0,0,t+.32);await expect(minute).toHaveText('02');
  await navigationButton(page,'Back').click();await expect(time).toHaveText('7:00 AM');
  await time.click();await button(page,'Minute').focus();await page.keyboard.press('ArrowDown');await button(page,'done').click();
  await expect(time).toHaveText('7:01 AM');
});

test('a native alarm can be configured, previewed, saved, switched off and deleted without an account',async({page})=>{
  await open(page);
  await button(page,'Repeats').click();const monday=page.getByRole('checkbox',{name:'Monday'});
  const label=monday.locator('span'),rest=await label.boundingBox();
  await page.mouse.move(38,227);await page.mouse.down();await page.mouse.move(42,228);
  await expect(monday.locator('i')).toHaveCSS('background-color','rgb(62, 101, 255)');
  expect(await label.boundingBox()).toEqual(rest);await expect(monday).not.toBeChecked();
  await page.mouse.up();await expect(monday).toBeChecked();
  await button(page,'done').click();await expect(button(page,'Repeats')).toHaveText('Mon');
  const audioRequests=[];page.on('request',r=>{if(/\/native\/(?:alarms|alerts)\//.test(r.url()))audioRequests.push(r.url())});
  await button(page,'Sound').click();
  const previewMosaic=button(page,'Preview Mosaic');
  await previewMosaic.click();await expect(previewMosaic).toHaveText('■');await expect(previewMosaic).toHaveAttribute('aria-pressed','true');
  await previewMosaic.click();await expect(previewMosaic).toHaveText('▶');await expect(previewMosaic).toHaveAttribute('aria-pressed','false');
  await previewMosaic.click();await expect(previewMosaic).toHaveText('■');await button(page,'Mosaic').click();
  expect(audioRequests).toEqual([]);
  await expect(button(page,'Sound')).toHaveText('Mosaic');
  await page.getByLabel('Name',{exact:true}).fill('Morning');
  await button(page,'save').click();const row=page.locator('.alarm-item-name');
  await expect(row).toContainText('Morning');const toggle=page.getByRole('switch',{name:'Morning'});
  await boot(page);await apps(page);await launch(page,'Alarms','.native-alarms');
  await expect(toggle).toBeChecked();await toggle.click();await expect(row).toContainText('Off:');
  await row.click();await expect(button(page,'save')).toBeDisabled();
  await button(page,'More options').click();await button(page,'delete').click();
  await expect(page.getByText('No saved alarms')).toBeVisible();
});

test('launching Alarms from the App list shows neither a splash nor a dimmed status bar and keeps the tapped row until last',async({page})=>{
  await boot(page);await apps(page);
  await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
  const row=name=>page.locator(`.native-app-item[aria-label="${name}"]`),opacity=el=>el.evaluate(node=>Number(getComputedStyle(node).opacity));
  await row('Alarms').click();
  // Native 3180e7ee: Cortana/d leave first, the top rows later, the pressed row after every other row, then black.
  await page.clock.runFor(250);
  expect(await opacity(row('Cortana'))).toBe(0);expect(await opacity(row('Alarms'))).toBe(1);
  await expect(page.locator('.page-apps')).not.toHaveClass(/forward-out/);
  expect(await row('Alarms').evaluate(el=>el.style.transform)).toMatch(/^matrix3d/);
  await page.clock.runFor(150);
  expect(await opacity(row('Battery Saver'))).toBe(0);expect(await opacity(row('Alarms'))).toBe(1);
  await page.clock.runFor(150);
  expect(await opacity(row('Alarms'))).toBe(0);await expect(page.locator('.native-alarms')).toHaveCount(0);
  let splash=0;const watch=()=>page.evaluate(()=>({splash:document.querySelectorAll('.splash,.progress-dots').length,status:getComputedStyle(document.querySelector('.status-bar')).opacity,disabled:document.querySelector('.status-bar').disabled}));
  for(let i=0;i<14;i++){await page.clock.runFor(60);const seen=await watch();splash+=seen.splash;expect(seen).toMatchObject({status:'1',disabled:false})}
  expect(splash).toBe(0);await expect(page.locator('.native-alarms')).toBeVisible();
});

test('add raises the new page over the unchanged one while the app bar swaps; Back drops it again',async({page})=>{
  await boot(page);await apps(page);await launch(page,'Alarms','.native-alarms');
  await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
  const barTop=()=>page.locator('.native-alarms>.app-bar:not(.alarm-ghost-bar)').evaluate(node=>Math.round(node.getBoundingClientRect().top));
  await button(page,'add').click();
  await page.clock.runFor(30);
  // alarms-new 45773c5d: at +30 ms the old bar has dipped 41 px and the old page is untouched under the hidden new plane.
  await expect(page.locator('.alarm-ghost-page')).toContainText('No saved alarms');await expect(page.locator('.alarm-ghost-bar')).toHaveCount(1);
  expect(await page.locator('.alarm-ghost-bar').evaluate(node=>Math.round(node.getBoundingClientRect().top))).toBeGreaterThan(755);
  await page.clock.runFor(90);// +120 ms: the plane's ALARMS caption is at about y 220 (native 243 at 118 ms)
  expect(await page.locator('.native-alarms>header>p').evaluate(node=>Math.round(node.getBoundingClientRect().top))).toBeGreaterThan(180);
  expect(await page.locator('.native-alarms>header>p').evaluate(node=>Math.round(node.getBoundingClientRect().top))).toBeLessThan(290);
  await expect(page.locator('.alarm-ghost-page')).toContainText('No saved alarms');
  await page.clock.runFor(400);
  await expect(page.locator('.native-alarms')).not.toHaveAttribute('data-motion');await expect(page.locator('.alarm-ghost-page,.alarm-ghost-bar')).toHaveCount(0);
  expect(await page.locator('.native-alarms>header>p').evaluate(node=>Math.round(node.getBoundingClientRect().top))).toBeLessThan(64);expect(await barTop()).toBe(728);
  await navigationButton(page,'Back').click();await page.clock.runFor(60);
  // The new page is the ghost now and the list sits beneath it.
  await expect(page.locator('.alarm-ghost-page')).toContainText('new');await expect(page.getByText('No saved alarms')).toHaveCount(1);
  await page.clock.runFor(450);
  await expect(page.locator('.alarm-ghost-page,.alarm-ghost-bar')).toHaveCount(0);await expect(page.getByText('No saved alarms')).toHaveCount(1);
  expect(await barTop()).toBe(728);
});

test('Back from Alarms turns the page out at once, stays black, then brings the list in bottom-first',async({page})=>{
  await boot(page);await apps(page);await launch(page,'Alarms','.native-alarms');
  await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
  await navigationButton(page,'Back').click();
  await page.clock.runFor(100);
  // alarms-back 5c6cd5c6: the page is edge-on 104 ms after its first move.
  expect(await page.locator('.native-alarms>header').evaluate(node=>node.style.transform)).toMatch(/^matrix3d/);
  await page.clock.runFor(100);
  await expect(page.locator('.home-session')).toBeHidden();
  await page.clock.runFor(80);
  const opacity=name=>page.locator(`.native-app-item[aria-label="${name}"]`).evaluate(node=>Number(getComputedStyle(node).opacity));
  expect(await opacity('Cortana')).toBeGreaterThan(.8);expect(await opacity('Alarms')).toBe(0);
  await page.clock.runFor(450);
  expect(await opacity('Alarms')).toBe(1);await expect(page.locator('.native-app-item[aria-label="Alarms"]')).toHaveCSS('transform','none');
});
