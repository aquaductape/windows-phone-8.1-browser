import {readFileSync,existsSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {test,expect,boot,settled,navigationButton} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';
import {readScreenshot,whiteInk} from './png-ink.js';

const fixture=JSON.parse(readFileSync(new URL('../replay/fixtures/ba3f24e38cee4f8ea1fbb983f4a9a233.json',import.meta.url)));
const recording=new URL(`../../reference-assets/emulator-recordings/${fixture.sourceDirectory}/`,import.meta.url);
const near=(actual,expected,label,tolerance=2)=>expect(Math.abs(actual-expected),`${label}: ${actual}, native ${expected}`).toBeLessThanOrEqual(tolerance);

test('BA native contacts change accent, expand background choices and retain compact Start across Back',async({page},info)=>{
 test.setTimeout(90000);await boot(page);
 const epoch=performance.now()-fixture.steps[0].startMs;
 for(const [index,sample]of fixture.steps.entries())await test.step(sample.id,async()=>{
  // Keep recorded idle gaps too: the checkpoint is not the next contact's
  // deadline. Compressing that gap can send the next down into an inert entry.
  await page.waitForTimeout(Math.max(0,epoch+sample.startMs-performance.now()));
  await replayPointerPath(page,sample.points.map(([x,y,t])=>[t,x,y]));
  const cp=sample.checkpoints.at(-1);await page.waitForTimeout(Math.max(0,epoch+cp.videoTimeMs-performance.now()));
  const theme=page.locator('.native-setting-theme');
  if(index===2){
   await expect(theme).toBeVisible();
   const border=await theme.locator('.setting-choice').first().boundingBox();near(border.x,27,'Background entry left',4);near(border.y,359,'Background top');near(border.width,429,'Background entry width',4);
   const nativePath=new URL(`frames/${String(cp.frameIndex).padStart(8,'0')}.png`,recording);
   if(existsSync(nativePath)){
    const native=readScreenshot(readFileSync(nativePath)),browser=readScreenshot(await page.screenshot());
    const regions=[{x:0,y:90,width:480,height:70},{x:0,y:200,width:480,height:30},{x:0,y:240,width:480,height:30},{x:0,y:275,width:480,height:25}];
    const comparisons=regions.map(region=>({region,native:whiteInk(native,region,120),browser:whiteInk(browser,region,120)}));
    for(const comparison of comparisons)for(const key of ['left','top','right','bottom'])near(comparison.browser[key],comparison.native[key],`${JSON.stringify(comparison.region)} ${key}`,3);
    await info.attach('theme-independent-native-ink',{body:JSON.stringify(comparisons,null,2),contentType:'application/json'});
   }
  }
  if(index===3){
   const swatches=page.getByRole('dialog',{name:'ACCENTS',exact:true}).getByRole('button');await expect(swatches).toHaveCount(20);
   const colors=['#a4c400','#60a917','#008a00','#00aba9','#1ba1e2','#3e65ff','#6a00ff','#aa00ff','#f472d0','#d80073','#a20025','#e51400','#fa6800','#f0a30a','#e3c800','#825a2c','#6d8764','#647687','#76608a','#87794e'];
   for(let n=0;n<20;n++){
    const actual=await swatches.nth(n).boundingBox();near(actual.x,24+n%4*111,`swatch ${n} x`);near(actual.y,118+Math.floor(n/4)*111,`swatch ${n} y`);near(actual.width,99,`swatch ${n} width`);near(actual.height,99,`swatch ${n} height`);
    expect(await swatches.nth(n).evaluate(el=>el.style.backgroundColor)).toBe(await page.evaluate(hex=>{const e=document.createElement('i');e.style.color=hex;return e.style.color},colors[n]));await expect(swatches.nth(n)).toHaveText('');
   }
  }
  if(index===4)await expect(page.locator('.phone')).toHaveCSS('--accent','#a20025');
  if(index===7||index===11){
   const popup=page.getByRole('dialog',{name:'BACKGROUND',exact:true});await expect(popup).toBeVisible();const rect=await popup.boundingBox();near(rect.x,24,'Popup left');near(rect.y,359,'Popup top');near(rect.width,432,'Popup width');near(rect.height,128,'Popup height');
   near((await theme.locator('.setting-choice').nth(1).boundingBox()).y,550,'Accent pushed down');
  }
  if(index===8)await expect(theme).toHaveAttribute('data-theme','light');
  if(index===12)await expect(theme).toHaveAttribute('data-theme','dark');
  if(index===14)await expect(page.locator('.phone')).toHaveCSS('--accent','#3e65ff');
  if(index===17||index===25){
   await expect(theme.getByRole('switch',{name:'Show more Tiles',exact:true})).toHaveAttribute('aria-checked','true');
   const toggle=theme.getByRole('switch',{name:'Show more Tiles',exact:true}),track=await toggle.boundingBox(),thumb=await toggle.locator('i').boundingBox();
   for(const [key,value]of Object.entries({x:367,y:373,width:89,height:34}))near(track[key],value,`Native toggle track ${key}`,3);
   for(const [key,value]of Object.entries({x:436,y:371,width:20,height:38}))near(thumb[key],value,`Native toggle thumb ${key}`,3);
   const preview=await theme.locator('.setting-more-phone').boundingBox();near(preview.x,0,'Preview left');near(preview.y,440,'Preview top',4);near(preview.width,480,'Preview width');near(preview.height,264,'Preview height');
  }
  if(index===18||index===20)await expect(page.locator('.native-start')).toHaveAttribute('data-more-tiles','true');
  if(index===26)await expect(theme.getByRole('switch',{name:'Show more Tiles',exact:true})).toHaveAttribute('aria-checked','false');
  if(index===27)await expect(page.locator('.native-start')).toHaveAttribute('data-more-tiles','false');
 });
 await expect(page.locator('canvas')).toHaveCount(0);expect(await page.evaluate(()=>getSelection().toString())).toBe('');
});

test('background picker follows the original intermediate expansion heights without scaling its type',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');
 await page.locator('.setting-choice').first().click();
 const field=page.locator('.setting-background-open');
 await field.evaluate(el=>{const animation=el.getAnimations().find(a=>a.animationName==='setting-choice-in');animation.pause();animation.currentTime=0});
 const samples=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-replay/background-expansion-samples.json',import.meta.url)));
 for(const sample of samples.filter(s=>s.elapsedAfterUpMs>=0&&s.elapsedAfterUpMs<=272)){
  await field.evaluate((el,time)=>{el.getAnimations().find(a=>a.animationName==='setting-choice-in').currentTime=time},sample.elapsedAfterUpMs);
  const box=await page.locator('.setting-background-options').boundingBox();
  near(box.height-6,sample.popupWhiteY[1]-sample.popupWhiteY[0],`native frame ${sample.frame} white height`,2);
  const type=await page.locator('.setting-background-options>button').first().evaluate(el=>new DOMMatrix(getComputedStyle(el).transform));
  expect(type.a).toBe(1);expect(type.d).toBe(1);
 }
});

test('cold Calendar retains its original black splash before mounting the entry animation',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Calendar',exact:true}).click();
 const splash=page.locator('.native-calendar-splash');await expect(splash).toBeVisible();
 const bounds=await splash.locator('img').boundingBox();for(const[key,native]of Object.entries({x:199,y:351,width:97,height:98}))near(bounds[key],native,key,1);
 await expect(page.locator('.progress-dots')).toHaveCount(0);await expect(page.locator('.native-calendar')).toHaveCount(0);
 await expect(page.locator('.native-calendar')).toBeVisible();await settled(page);await expect(splash).toHaveCount(0);
});

test('Settings forward-entry controls retain the original intermediate native projective bounds',async({page})=>{
 const fits=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-replay/settings-forward-entry-fit.json',import.meta.url)));
 const cut=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-replay/settings-forward-entry.json',import.meta.url))).cutAfterUpMs;
 for(const frame of [1040,1044,1052,1064]){
  const pose=fits.find(row=>row.frame===frame),h=pose.H;
  await boot(page,`/?inspect=settings&view=theme&phase=forward-entry&time=${pose.afterUpMs-cut}`);
  await expect.poll(()=>page.locator('.native-settings').evaluate(el=>el.style.transform)).toContain('matrix3d');
  const projected=[[24,359],[456,359],[456,407],[24,407]].map(([x,y])=>[(h[0]*x+h[1]*y+h[2])/(h[6]*x+h[7]*y+1),(h[3]*x+h[4]*y+h[5])/(h[6]*x+h[7]*y+1)]);
  const expected={x:Math.min(...projected.map(p=>p[0])),y:Math.min(...projected.map(p=>p[1])),width:Math.max(...projected.map(p=>p[0]))-Math.min(...projected.map(p=>p[0])),height:Math.max(...projected.map(p=>p[1]))-Math.min(...projected.map(p=>p[1]))};
  const actual=await page.locator('.setting-choice').first().boundingBox();for(const key of ['x','y','width','height'])near(actual[key],expected[key],`native frame${frame} ${key}`,2);
 }
});

test('background selection contracts before committing the new theme at the native deadline',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');await page.locator('.setting-choice').first().click();await page.waitForTimeout(300);
 await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await page.getByRole('dialog',{name:'BACKGROUND',exact:true}).getByRole('button',{name:'light',exact:true}).click();
 const field=page.locator('.setting-background-closing');await field.evaluate(el=>{const animation=el.getAnimations().find(a=>a.animationName==='setting-choice-out');animation.pause();animation.currentTime=0});
 const samples=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-replay/background-collapse-samples.json',import.meta.url)));
 for(const sample of samples.filter(s=>s.afterUpMs>=32&&s.afterUpMs<=283)){
  await field.evaluate((el,time)=>{el.getAnimations().find(a=>a.animationName==='setting-choice-out').currentTime=time},sample.afterUpMs);
  near((await page.locator('.setting-background-options').boundingBox()).height,sample.whiteBorderY[1]-sample.whiteBorderY[0],`native collapse${sample.frame}`,2);
  await expect(page.locator('.native-setting-theme')).toHaveAttribute('data-theme','dark');
 }
 await page.clock.runFor(301);await expect(page.getByRole('dialog',{name:'BACKGROUND',exact:true})).toHaveCount(0);await expect(page.locator('.native-setting-theme')).toHaveAttribute('data-theme','light');
});

test('Back closes Settings detail controls as independent native columns',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Open action center',exact:true}).click();await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();await settled(page);
 await page.locator('.settings-native-list>button').filter({hasText:'ringtones+sounds'}).click();await expect(page.locator('.native-setting-ringtones')).toBeVisible();await page.waitForTimeout(500);
 await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));await navigationButton(page,'Back').click();await page.clock.runFor(110);
 const header=page.locator('.native-setting-ringtones [data-list-header]'),field=page.locator('.native-setting-ringtones [data-list-item]').first();
 await expect(header).toHaveAttribute('style',/matrix3d/);await expect(field).toHaveAttribute('style',/matrix3d/);
 expect(await header.evaluate(el=>el.style.transform)).not.toBe(await field.evaluate(el=>el.style.transform));
 await page.clock.runFor(1200);await expect(page.locator('.native-setting-settings')).toBeVisible();await expect(page.locator('.native-setting-ringtones')).toBeHidden();
});

test('Settings forward navigation preserves the native column departure, black interval and page entry',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Open action center',exact:true}).click();await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();await settled(page);await page.waitForTimeout(550);
 await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));await page.locator('.settings-native-list>button').filter({hasText:'start+theme'}).click();
 await page.clock.runFor(300);await expect(page.locator('.native-setting-theme')).toHaveCount(0);
 await page.clock.runFor(180);await expect(page.locator('.native-setting-theme')).toHaveCount(0);
 const opacity=await page.locator('.native-setting-settings [data-list-header],.native-setting-settings [data-list-item]').evaluateAll(es=>es.filter(e=>e.getBoundingClientRect().top<800).map(e=>Number(getComputedStyle(e).opacity)));expect(opacity.every(value=>value===0)).toBe(true);
 await page.clock.runFor(100);await expect(page.locator('.native-setting-theme')).toBeVisible();await expect(page.locator('.native-setting-theme')).toHaveAttribute('style',/matrix3d/);
 await page.clock.runFor(300);await expect(page.locator('.native-setting-theme')).toHaveCSS('opacity','1');
});

test('the Start button cancels an in-flight Settings forward navigation',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Open action center',exact:true}).click();await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();await settled(page);await page.waitForTimeout(550);
 await page.clock.install();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));await page.locator('.settings-native-list>button').filter({hasText:'start+theme'}).click();await page.clock.runFor(350);await navigationButton(page,'Start').click();await page.clock.runFor(1400);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');await expect(page.locator('.native-setting-theme')).toHaveCount(0);await expect(page.locator('.content')).not.toHaveAttribute('inert');
});
