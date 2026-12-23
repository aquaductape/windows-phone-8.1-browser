import {test,expect,boot,navigationButton} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';
const panel=page=>page.getByRole('dialog',{name:'Action center',exact:true});
function grayBounds(image,{x,y,width,height}){
 const{pixels,channels,width:stride}=image;let left=800,top=800,right=0,bottom=0,count=0;
 for(let j=y;j<y+height;j++)for(let k=x;k<x+width;k++){
  const i=(j*stride+k)*channels,a=pixels[i],b=pixels[i+1],c=pixels[i+2];if(Math.max(a,b,c)-Math.min(a,b,c)>=2||a<=35||a>=130)continue;
  left=Math.min(left,k);top=Math.min(top,j);right=Math.max(right,k+1);bottom=Math.max(bottom,j+1);count++;
 }
 return{left,top,right,bottom,count};
}

test('All Settings shell exit retains native held and independent vertical planes and restores every temporary style',async({page},testInfo)=>{
 // Opening translates the composited text layer on every RAF. A different
 // sequence of fractional positions can change its raster even after it stops.
 await page.clock.install();
 await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await boot(page);
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.clock.runFor(400); // The recorded opening ends at 250.0161 ms.
 await expect(panel(page)).toHaveCSS('height','800px');
 const measure=()=>page.locator('.native-action-center').evaluate(el=>{
  const display=el.closest('.display').getBoundingClientRect(),r=selector=>{const b=el.querySelector(selector).getBoundingClientRect();return{top:b.top-display.top,bottom:b.bottom-display.top}};
  return{panel:el.style.height,quick:r('.ac-quick-grid'),handle:r('.ac-handle'),black:r('.ac-black-background'),emptyOpacity:el.querySelector('.ac-empty').style.opacity,emptyClip:el.querySelector('.ac-empty').style.clipPath,trayOpacity:el.querySelector('.ac-tray').style.opacity};
 });
 await page.evaluate(async()=>{
  const{playActionSettingsExit}=await import('/src/action-settings-motion.js'),panel=document.querySelector('.native-action-center');
  const nodes={panel,body:panel.querySelector('.ac-body'),handle:panel.querySelector('.ac-handle'),backdrop:panel.querySelector('.ac-black-background'),empty:panel.querySelector('.ac-empty'),tray:panel.querySelector('.ac-tray'),display:panel.closest('.display')};
  window.settingsNativeExit={nodes,playActionSettingsExit};window.settingsNativeExit.before=[...panel.querySelectorAll('.ac-body,.ac-handle,.ac-black-background,.ac-empty,.ac-tray')].map(el=>el.getAttribute('style'));
 });
 const pose=async frame=>page.evaluate(frame=>{window.settingsNativeExit.cancel?.();const{nodes,playActionSettingsExit}=window.settingsNativeExit;window.settingsNativeExit.cancel=playActionSettingsExit(nodes,{frame})},frame);
 await pose(70.523);let actual=await measure();expect(actual.quick.top).toBeCloseTo(92,1);expect(actual.handle.top).toBeCloseTo(775,1);
 // Original BA663: handle744..769, quick81..157, backdrop687.
 await pose(77.4766);actual=await measure();expect(actual.handle.top).toBeCloseTo(744,1);expect(actual.handle.bottom).toBeCloseTo(769,1);expect(actual.quick.top).toBeCloseTo(81,0);expect(actual.black.bottom).toBeCloseTo(687,1);
 await pose(91.3592);const emptyInk=grayBounds(readScreenshot(await page.screenshot()),{x:24,y:225,width:376,height:75});
 for(const[key,native]of Object.entries({left:28,top:251,right:276,bottom:271}))expect(Math.abs(emptyInk[key]-native),`native665 empty ${key}`).toBeLessThanOrEqual(1);
 await pose(139.9785);actual=await measure();expect(actual.handle.top).toBeCloseTo(605,1);expect(actual.black.bottom).toBeCloseTo(510,1);expect(actual.emptyOpacity).toBe('0');
 await page.screenshot({path:testInfo.outputPath('native-672-vertical-exit.png')});
 await page.evaluate(()=>window.settingsNativeExit.cancel());
 const restored=await page.evaluate(()=>{const panel=document.querySelector('.native-action-center');return[...panel.querySelectorAll('.ac-body,.ac-handle,.ac-black-background,.ac-empty,.ac-tray')].map(el=>el.getAttribute('style'))});
 expect(restored).toEqual(await page.evaluate(()=>window.settingsNativeExit.before));
 // A live reduced-motion change finishes and removes its listener/RAF while
 // restoring the same styles; this is independent of Main's pending route.
 await page.clock.resume();
 await page.evaluate(()=>{const{nodes,playActionSettingsExit}=window.settingsNativeExit;window.settingsNativeExit.cancel=playActionSettingsExit(nodes,{onFinish:()=>{window.settingsNativeExit.finished=true}})});
 await page.emulateMedia({reducedMotion:'reduce'});await expect.poll(()=>page.evaluate(()=>window.settingsNativeExit.finished)).toBe(true);
 expect(await page.evaluate(()=>{const p=document.querySelector('.native-action-center');return[...p.querySelectorAll('.ac-body,.ac-handle,.ac-black-background,.ac-empty,.ac-tray')].map(el=>el.getAttribute('style'))})).toEqual(restored);
});

test('forward System root uses positive source planes, projected previous pivot and native row feather phases',async({page},testInfo)=>{
 await boot(page,'/?inspect=settings');
 await expect(page.getByRole('heading',{name:'system',exact:true})).toBeVisible();
 const pose=async frame=>page.evaluate(async frame=>{
  window.settingsNativeEntry?.();const{playSettingsRootEntry}=await import('/src/column-motion.js');
  window.settingsNativeEntry=playSettingsRootEntry(document.querySelector('.route-session[data-active="true"]'),{frame});
 },frame);
 await pose(6.9245);
 let image=readScreenshot(await page.screenshot({path:testInfo.outputPath('native-722-root-header.png')}));
 // Original BA722 SETTINGS ink starts75,69; source wholeheader is projected
 // fromthe right and reveals the previous applications label at screenleft.
 const ink=whiteInk(image,{x:60,y:55,width:120,height:45},120);expect(Math.abs(ink.left-75)).toBeLessThanOrEqual(2);expect(Math.abs(ink.top-69)).toBeLessThanOrEqual(2);
 const prior=grayBounds(image,{x:0,y:80,width:60,height:90});expect(prior.count).toBeGreaterThan(150);expect(Math.abs(prior.right-52)).toBeLessThanOrEqual(1);
 expect(await page.locator('.settings-previous-pivot').getAttribute('aria-hidden')).toBe('true');
 await pose(20.8184);image=readScreenshot(await page.screenshot({path:testInfo.outputPath('native-724-root-first-row.png')}));
 const first=whiteInk(image,{x:80,y:200,width:150,height:75},200);
 for(const[key,native]of Object.entries({left:97,top:220,right:174,bottom:254}))expect(Math.abs(first[key]-native),`native724 firstcaption ${key}`).toBeLessThanOrEqual(2);
 await pose(263.9232);
 const opacity=await page.locator('.settings-native-list>button').evaluateAll(rows=>rows.slice(0,7).map(el=>getComputedStyle(el).opacity));
 expect(opacity.slice(0,7)).toEqual(['1','1','1','1','1','1','1']);
 const lower=await page.locator('.settings-native-list>button').nth(6).evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41);expect(lower).toBeGreaterThan(8);
 await pose(382.1102);await page.evaluate(()=>window.settingsNativeEntry());
 await expect(page.locator('[data-column-plane]')).toHaveCount(0);
 expect(await page.locator('.settings-native-list>button').evaluateAll(rows=>rows.every(el=>!el.style.transform&&!el.style.zIndex&&!el.style.backgroundColor))).toBe(true);
});

test('actual All Settings navigation preserves the held overlay, commits at the native epoch, and Back cancels a pending entry',async({page})=>{
 await page.clock.install({time:new Date(2026,11,10)});await boot(page);
 await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 const center=async()=>{await page.getByRole('button',{name:'Open action center',exact:true}).click();await page.clock.runFor(400)};
 await center();await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await page.clock.runFor(60);expect((await panel(page).boundingBox()).height).toBeCloseTo(800,0);await expect(page.locator('.page-settings')).toHaveCount(0);
 await page.clock.runFor(100);const h=(await panel(page).boundingBox()).height;expect(h).toBeGreaterThan(450);expect(h).toBeLessThan(700);
 await page.clock.runFor(200);await expect(panel(page)).toBeHidden();await expect(page.locator('.page-settings')).toHaveCount(0);
 await page.clock.runFor(170);await expect(page.locator('.page-settings')).toBeVisible();
 const heading=page.locator('.native-settings-heading');expect(await heading.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41)).toBeGreaterThan(0);
 await page.clock.runFor(400);await expect(page.locator('[data-column-plane]')).toHaveCount(0);await expect(page.locator('.content')).not.toHaveAttribute('inert','');
 await navigationButton(page,'Back').click();await page.clock.runFor(1100);await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 await center();await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();await page.clock.runFor(100);
 await navigationButton(page,'Back').click();await page.clock.runFor(1100);
 await expect(panel(page)).toBeHidden();await expect(page.locator('.route-session[data-active="true"] .page-settings')).toHaveCount(0);await expect(page.locator('.content')).not.toHaveAttribute('inert','');
 // Initial reduced motion commits directly and leaves no delayed native entry.
 await page.emulateMedia({reducedMotion:'reduce'});await center();await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await expect(panel(page)).toBeHidden();await expect(page.locator('.page-settings')).toBeVisible();await expect(page.locator('[data-column-plane]')).toHaveCount(0);
});
