import {test,expect,boot,navigationButton,apps,launch,settled} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

// Native source965606fc… frames981/2160 and0b1b7d… frames2000/2402/2708.
test('Phone and Calculator retain the recorded empty state, four memory keys and six native key rows',async({page})=>{
 await boot(page);await launch(page,'Phone','.native-phone');
 await expect.poll(()=>page.locator('.page-phone').evaluate(el=>el.getAnimations().every(a=>a.playState==='finished'))).toBe(true);
 await expect(page.locator('.native-phone-empty')).toHaveText('Calls you make or receive will appear here. Tap the keypad icon to call someone.');
 const footer=await page.locator('.native-phone footer').boundingBox();
 expect(footer.y).toBeCloseTo(728,0);expect(footer.height).toBeCloseTo(72,0);
 const phoneImage=readScreenshot(await page.screenshot({path:test.info().outputPath('native-phone-rest.png')}));
 for(const [region,threshold,expected]of [[{x:10,y:80,width:230,height:85},220,[24,92,224,161]],[{x:10,y:190,width:450,height:190},100,[24,204,428,350]]]){
  const ink=whiteInk(phoneImage,region,threshold);
  for(const [i,key]of ['left','top','right','bottom'].entries())expect(Math.abs(ink[key]-expected[i]),`Phone source981 ${key}`).toBeLessThanOrEqual(2);
 }
 await navigationButton(page,'Start').click();await apps(page);await launch(page,'Calculator','.utility-calculator');
 await expect.poll(()=>page.locator('.page-calculator').evaluate(el=>el.getAnimations().every(a=>a.playState==='finished'))).toBe(true);
 await expect(page.locator('.calculator-memory')).toHaveCount(4);
 const first=await page.locator('.calculator-keys button').first().boundingBox();
 expect(first.x).toBeCloseTo(6,0);expect(first.y).toBeCloseTo(230,0);expect(first.height).toBeCloseTo(84,0);
 const zero=await page.locator('.calculator-zero').boundingBox();
 expect(zero.width).toBeCloseTo(228,0);expect(zero.y).toBeCloseTo(710,0);
 const calcImage=readScreenshot(await page.screenshot({path:test.info().outputPath('native-calculator-rest.png')}));
 const ink=whiteInk(calcImage,{x:350,y:60,width:130,height:165});
 for(const [i,key]of ['left','top','right','bottom'].entries())expect(Math.abs(ink[key]-[413,120,456,189][i]),`Calculator source2160 ${key}`).toBeLessThanOrEqual(2);
 for(const name of ['1','2','M+','C','MR'])await page.locator('.calculator-keys').getByRole('button',{name,exact:true}).click();
 await expect(page.locator('.calculator-display')).toHaveText('12');
});

test('recorded Back trace returns from Calculator through App List to suspended Phone directly',async({page})=>{
 await boot(page);await launch(page,'Phone','.native-phone');
 await navigationButton(page,'Start').click();await apps(page);await launch(page,'Calculator','.utility-calculator');
 await navigationButton(page,'Back').click();
 await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');await settled(page);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.native-phone')).toBeVisible();await settled(page);
 await expect(page.locator('.home-session')).toBeHidden();
 await navigationButton(page,'Back').click();
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});

test('recent apps uses native 54 percent screen previews and closing a suspended card removes its session',async({page})=>{
 await boot(page);await apps(page);await launch(page,'Battery Saver','.utility-battery');
 await navigationButton(page,'Start').click();await settled(page);
 const back=navigationButton(page,'Back'),box=await back.boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
 const start=page.getByRole('button',{name:'Return to Start',exact:true}),preview=await start.boundingBox();
 expect(preview.x).toBeCloseTo(110,0);expect(preview.y).toBeCloseTo(184,0);
 expect(preview.width).toBeCloseTo(259.2,0);expect(preview.height).toBeCloseTo(432,0);
 await page.screenshot({path:test.info().outputPath('native-recent-apps-rest.png')});
 expect(await page.locator('canvas').count()).toBe(0);
 // Source0b step5 moves the carousel right to its preceding app.
 await page.mouse.move(157,485);await page.mouse.down();await page.mouse.move(334,479,{steps:12});await page.mouse.up();
 await expect.poll(()=>page.getByRole('button',{name:'Return to Battery Saver',exact:true}).boundingBox().then(b=>Math.round(b.x))).toBe(110);
 await page.getByRole('button',{name:'Close Battery Saver',exact:true}).click();
 await expect(page.getByRole('button',{name:'Return to Battery Saver',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Return to Start',exact:true}).click();
 await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 await expect(page.locator('.utility-battery')).toHaveCount(0);
});

async function batteryInRecents(page){
 await boot(page);await apps(page);await launch(page,'Battery Saver','.utility-battery');
 await navigationButton(page,'Start').click();await settled(page);
 const box=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
 await page.mouse.move(157,485);await page.mouse.down();await page.mouse.move(334,479,{steps:12});await page.mouse.up();
 await expect.poll(()=>page.getByRole('button',{name:'Return to Battery Saver',exact:true}).boundingBox().then(b=>Math.round(b.x))).toBe(110);
}

test('selecting a suspended recent app removes its stale resume entry before normal Back closes it',async({page})=>{
 await batteryInRecents(page);
 await page.getByRole('button',{name:'Return to Battery Saver',exact:true}).click();
 await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
 await expect(page.locator('.utility-battery')).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 await expect(page.locator('.home-session')).toBeVisible();await settled(page);
 await expect(page.locator('.utility-battery')).toHaveCount(0);
});

test('the Start button supersedes a selected recent app and its pending zoom cannot reopen it',async({page})=>{
 await batteryInRecents(page);
 await page.getByRole('button',{name:'Return to Battery Saver',exact:true}).click();
 await navigationButton(page,'Start').click();
 await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
 // Negative deadline: the canceled native exit would complete after683ms.
 await page.waitForTimeout(750);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 await expect(page.locator('.utility-battery')).toBeHidden();
});

test('reduced motion during recent-app selection finishes the chosen navigation',async({page})=>{
 await batteryInRecents(page);
 await page.getByRole('button',{name:'Return to Battery Saver',exact:true}).click();
 await page.emulateMedia({reducedMotion:'reduce'});
 await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
 await expect(page.locator('.utility-battery')).toBeVisible();
});

test('a recent Start preview preserves its actual scroller position inside its isolated DOM',async({page})=>{
 await boot(page);await page.mouse.move(200,450);await page.mouse.wheel(0,150);
 const source=page.locator('.home-session .home-pane-start');
 await expect.poll(()=>source.evaluate(el=>el.scrollTop)).toBeGreaterThan(100);
 const scroll=await source.evaluate(el=>el.scrollTop),box=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 const preview=page.locator('.task-card[data-task="start"] .home-pane-start');
 await expect.poll(()=>preview.evaluate(el=>el.scrollTop)).toBe(scroll);
 await expect(page.locator('.task-card[data-task="start"] .page-start')).toBeVisible();
});

test('a composer belongs to its Messaging card and closing that card disposes all its child sessions',async({page})=>{
 await boot(page);await launch(page,'Messaging','.page-messages');
 await page.getByRole('button',{name:'new',exact:true}).click();
 await expect(page.locator('.page-compose')).toBeVisible();await settled(page);
 await page.getByRole('textbox',{name:'type a text message',exact:true}).fill('A suspended composer');
 await navigationButton(page,'Start').click();await settled(page);
 const box=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 await expect(page.getByRole('button',{name:'Return to Messaging',exact:true})).toHaveCount(1);
 await expect(page.getByRole('button',{name:'Return to Start',exact:true})).toHaveCount(1);
 await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
 await page.mouse.move(157,485);await page.mouse.down();await page.mouse.move(334,479,{steps:12});await page.mouse.up();
 await expect.poll(()=>page.getByRole('button',{name:'Return to Messaging',exact:true}).boundingBox().then(b=>Math.round(b.x))).toBe(110);
 await page.getByRole('button',{name:'Close Messaging',exact:true}).click();
 await expect(page.getByRole('button',{name:'Return to Messaging',exact:true})).toHaveCount(0);
 await expect(page.locator('.page-compose')).toHaveCount(0);
 await expect(page.locator('.page-messages')).toHaveCount(0);
 await page.getByRole('button',{name:'Return to Start',exact:true}).click();
 await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.home-session')).toBeVisible();
});

test('real recent-app opening animation retains the independent native intermediate preview bounds',async({page})=>{
 await boot(page);const box=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();
 const stage=page.locator('.task-stage');
 await stage.evaluate(el=>el.getAnimations()[0].pause());await page.mouse.up();
 // Original0b1b7d source1860/1872/1880, relative to observed Back down+580ms.
 for(const [time,native]of [[55.21,[27,46,424,708]],[145.53,[88,148,303,504]],[208.05,[100,168,279,464]]]){
  await stage.evaluate((el,t)=>{el.getAnimations()[0].currentTime=t},time);
  const rect=await page.getByRole('button',{name:'Return to Start',exact:true}).boundingBox();
  for(const [i,key]of ['x','y','width','height'].entries())expect(Math.abs(rect[key]-native[i]),`native0b preview${time} ${key}`).toBeLessThanOrEqual(2);
 }
 await stage.evaluate(el=>el.getAnimations()[0].finish());
 await navigationButton(page,'Back').click();await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
});
