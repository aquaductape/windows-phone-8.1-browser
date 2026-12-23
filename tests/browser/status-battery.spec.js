import {test,expect,boot,navigationButton} from './phone.js';
import {readScreenshot} from './png-ink.js';

// The tray battery follows the Battery Status API with the original UIXMobileAssets480x800 SYSTRAY.BATTERY glyphs:
// battery-0..11 unplugged (11 = full), battery-c1..c10 charging, and the emulator's full-on-power glyph ("battery").
test('the status bar battery follows the Battery Status API level and charging state',async({page})=>{
 await page.addInitScript(()=>{const b={level:.43,charging:false,onlevelchange:null,onchargingchange:null};window.__battery=b;navigator.getBattery=()=>Promise.resolve(b)});
 await boot(page);
 const icon=page.locator('.status-right img[data-id=battery]');
 const set=(level,charging)=>page.evaluate(([l,c])=>{const b=window.__battery;b.level=l;b.charging=c;b.onlevelchange?.();b.onchargingchange?.()},[level,charging]);
 await expect(icon).toHaveAttribute('src','/native/icons/battery-5.svg');
 for(const [level,charging,glyph] of [[.05,false,'battery-1'],[0,false,'battery-0'],[1,false,'battery-11'],[.43,true,'battery-c5'],[.02,true,'battery-c1'],[.96,true,'battery-c10'],[1,true,'battery']]){
  await set(level,charging);
  await expect(icon,`${level} ${charging?'charging':'unplugged'}`).toHaveAttribute('src',`/native/icons/${glyph}.svg`);
  expect(await icon.evaluate(img=>img.complete&&img.naturalWidth===32&&img.naturalHeight===27)).toBe(true);
 }
});

test('the Action Center and Settings show the Battery Status API level as a percentage',async({page})=>{
 await page.addInitScript(()=>{const b={level:.43,charging:false,onlevelchange:null,onchargingchange:null};window.__battery=b;navigator.getBattery=()=>Promise.resolve(b)});
 const set=level=>page.evaluate(l=>{const b=window.__battery;b.level=l;b.onlevelchange?.()},level);
 await boot(page);
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 const percentage=page.getByRole('dialog',{name:'Action center',exact:true}).locator('.ac-percentage');
 await expect(percentage).toHaveText('43%');
 for(const [level,text] of [[.07,'7%'],[1,'100%'],[0,'0%'],[.555,'56%']]){await set(level);await expect(percentage).toHaveText(text)}
 await boot(page,'/?inspect=settings&view=settings');
 const row=page.locator('.settings-native-list>button').filter({hasText:'battery saver'}).locator('small');
 await expect(row).toHaveText('turned off, 43% battery left');
 await set(.9);
 await expect(row).toHaveText('turned off, 90% battery left');
});

test('without the Battery Status API the tray keeps the full-on-power glyph and 100%',async({page})=>{
 await page.addInitScript(()=>{delete Navigator.prototype.getBattery});
 await boot(page);
 await expect(page.locator('.status-right img[data-id=battery]')).toHaveAttribute('src','/native/icons/battery.svg');
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await expect(page.locator('.ac-percentage')).toHaveText('100%');
});

test('the navigation bar icons sit where a Lumia 735 draws them, with buttons reaching the screen edges',async({page})=>{
 await boot(page);
 // Its 720 px wide screenshot, scaled to 480: ink centres at x102, 241 and 380.
 const image=readScreenshot(await page.screenshot()),centres=[];
 for(const [from,to] of [[0,160],[160,320],[320,480]]){
  let left=to,right=from;
  for(let y=804;y<850;y++)for(let x=from;x<to;x++)if(image.pixels[(y*image.width+x)*image.channels]>90){left=Math.min(left,x);right=Math.max(right,x)}
  centres.push((left+right+1)/2);
 }
 [102,241,380].forEach((x,i)=>expect(Math.abs(centres[i]-x),`${centres}`).toBeLessThanOrEqual(1));
 const at=x=>page.evaluate(x=>document.elementFromPoint(x,826).closest('button')?.getAttribute('aria-label'),x);
 expect([await at(2),await at(240),await at(477)]).toEqual(['Back','Start','Search']);
});

test('the navigation bar buttons draw vector glyphs',async({page})=>{
 await boot(page);
 for(const [name,file] of [['Back','back'],['Start','start'],['Search','search']]){
  const glyph=navigationButton(page,name).locator('img');
  await expect(glyph).toHaveAttribute('src',`/native/navigation-${file}.svg`);
  expect(await glyph.evaluate(img=>img.complete&&img.naturalWidth>0)).toBe(true);
 }
});
