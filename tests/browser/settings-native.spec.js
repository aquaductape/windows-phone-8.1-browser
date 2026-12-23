import {test,expect,boot,navigationButton,settled} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

test('frozen Settings rows match native white-ink baselines and87.2px pitch',async({page},testInfo)=>{
 await boot(page,'/?inspect=settings&view=settings');
 await expect(page.locator('.native-setting-settings')).toBeVisible();
 await page.locator('.settings-native-list>button').first().click({trial:true});
 const png=await page.locator('.display').screenshot({path:testInfo.outputPath('settings-stable.png')});
 const image=readScreenshot(png),tops=[];
 // LosslessMCPb8234d…source3671, quality passed. Threshold220 measured from
 // original native pixels; captions are#999 and are deliberately excluded.
 for(const [y,height]of [[190,80],[278,79],[365,78]])tops.push(whiteInk(image,{x:20,y,width:205,height}).top);
 for(let i=0;i<3;i++)expect(Math.abs(tops[i]-[202,290,376][i]),`row${i} native ink top`).toBeLessThanOrEqual(2);
 const rows=page.locator('.settings-native-list>button');
 expect((await rows.nth(1).boundingBox()).y-(await rows.nth(0).boundingBox()).y).toBeCloseTo(87.2,0);
 await testInfo.attach('native-settings-ink',{body:JSON.stringify({tops}),contentType:'application/json'});
});

test('frozen Theme retains native heading ink and controls at359/470/570',async({page},testInfo)=>{
 await boot(page,'/?inspect=settings&view=theme');
 await expect(page.locator('.native-setting-theme')).toBeVisible();
 await page.locator('.native-setting-theme .setting-start-photo button').click({trial:true});
 const choices=page.locator('.native-setting-theme .setting-choice');
 for(const [index,y]of [[0,359],[1,470]]){
  const box=await choices.nth(index).boundingBox();
  expect(box.x).toBeCloseTo(24,0);expect(box.y).toBeCloseTo(y,0);
  expect(box.width).toBeCloseTo(432,0);expect(box.height).toBeCloseTo(48,0);
 }
 const photo=await page.locator('.setting-start-photo>div').boundingBox();
 expect(photo.y).toBeCloseTo(570,0);expect(photo.width).toBeCloseTo(160,0);expect(photo.height).toBeCloseTo(160,0);
 const png=await page.locator('.display').screenshot({path:testInfo.outputPath('theme-stable.png')}),image=readScreenshot(png);
 const label=whiteInk(image,{x:20,y:40,width:110,height:40}),title=whiteInk(image,{x:20,y:80,width:440,height:80});
 // Nativeb8234d…source260: Settings[24,56,122,71], title[24,93,397,146].
 for(const [actual,expected]of [[label.left,24],[label.top,56],[label.right,122],[label.bottom,72],[title.left,24],[title.top,93],[title.right,398],[title.bottom,147]])expect(Math.abs(actual-expected)).toBeLessThanOrEqual(2);
 await testInfo.attach('native-theme-ink',{body:JSON.stringify({label,title}),contentType:'application/json'});
});

test('Settings pivots preserve each list and release a horizontal swipe without opening its row',async({page})=>{
 await boot(page,'/?inspect=settings');
 const list=page.locator('.settings-native-list'), scroll=page.locator('.native-settings-scroll');
 await expect(list.getByRole('button',{name:'cellular+SIM Fake GSM Network'})).toBeAttached();
 await expect(list.locator('button').last()).toHaveText('browsersettings for browser recreation');
 await page.mouse.move(408,410);await page.mouse.down();await page.mouse.move(62,410,{steps:14});await page.mouse.up();
 await expect(list.locator('button').first()).toHaveText('Cortana');
 await expect(list.locator('button')).toHaveCount(11);
 await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
 const bottom=await scroll.evaluate(el=>el.scrollTop);
 await page.getByRole('button',{name:'system',exact:true}).click();
 await expect(list.locator('button').first()).toHaveText('start+themecobalt');
 expect(await scroll.evaluate(el=>el.scrollTop)).toBe(0);
 await page.getByRole('button',{name:'applications',exact:true}).click();
 expect(await scroll.evaluate(el=>el.scrollTop)).toBe(bottom);
});

test('touching the text inside a System row keeps its native tilt throughout small movements',async({page})=>{
 await boot(page,'/?inspect=settings');
 const cdp=await page.context().newCDPSession(page);
 // 5b33cc4b, second contact. Chromium implicitly captures the nested text element.
 const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
 await touch('touchStart',30,218);await touch('touchMove',36,219);
 const row=page.locator('.settings-native-list>button').first();
 await expect(row).toHaveAttribute('data-control-contact','');
 await expect(row).not.toHaveCSS('transform','none');
 const ink=whiteInk(readScreenshot(await page.screenshot()),{x:15,y:195,width:270,height:40});
 expect(Math.abs(ink.left-34)).toBeLessThanOrEqual(3);
 await touch('touchEnd');await expect(page.locator('.native-setting-theme')).toBeVisible();
});

test('pressing an accent swatch tilts the colored square while retaining full color',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');
 await page.locator('.setting-choice').nth(1).click();
 const palette=page.getByRole('dialog',{name:'ACCENTS'});
 await expect(palette).toHaveAttribute('data-palette-phase','open');
 // 2764cc2d step 1. The native cobalt swatch corners retreat from (135,229)
 // while the opposite corner remains below (232,325) during this contact.
 await page.mouse.move(137,237);await page.mouse.down();await page.mouse.move(143,239);
 const {pixels,width,channels}=readScreenshot(await page.screenshot());
 const cobalt=(x,y)=>{const i=(y*width+x)*channels;return pixels[i]===62&&pixels[i+1]===101&&pixels[i+2]===255};
 expect(cobalt(135,229)).toBe(false);expect(cobalt(184,278)).toBe(true);expect(cobalt(232,327)).toBe(false);
 await page.mouse.up();await expect(palette).toBeHidden();
});

test('notification controls keep the native held colors and open their respective pages',async({page})=>{
 await boot(page,'/?inspect=settings&view=notifications');
 // ccbdd6ce steps 10, 12 and 14. Only the pressed button and checkbox fill.
 const wifi=page.getByRole('button',{name:'Quick action Wi-Fi'}), checkbox=page.getByRole('checkbox');
 await page.mouse.move(31,242);await page.mouse.down();await page.mouse.move(39,244);
 await expect(wifi).toHaveCSS('background-color','rgb(62, 101, 255)');
 await expect(wifi.locator('.icon')).toHaveCSS('color','rgb(0, 0, 0)');
 await page.mouse.up();
 const chooser=page.getByRole('dialog',{name:'CHOOSE A QUICK ACTION'});
 await chooser.getByRole('button',{name:'quiet hours'}).click();
 await expect(page.getByRole('button',{name:'Quick action quiet hours'})).toBeVisible();
 await page.mouse.move(35,352);await page.mouse.down();await page.mouse.move(43,354);
 await expect(checkbox.locator('i')).toHaveCSS('background-color','rgb(62, 101, 255)');
 await expect(checkbox).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await expect(checkbox).toBeChecked();await page.mouse.up();await expect(checkbox).not.toBeChecked();
 await page.getByRole('button',{name:/^Messaging On:/}).click();
 await expect(page.getByRole('switch',{name:'Show in action center'})).toBeChecked();
 await expect(page.getByRole('checkbox',{name:'Show notification banners'})).toBeChecked();
 const form=page.locator('.native-setting-notifyMessages');
 await expect.poll(async()=>Math.round((await form.locator('.setting-choice').boundingBox()).y)).toBe(339);
});

// Inactive pivot headers are the foreground at 40%: #666 on the black Settings
// page (native peak ink 102,102,102, the same as the Phone pivot) and #999 on white.
const peakGrey=(image,{x,y,width,height})=>{
 let peak=0;
 for(let row=y;row<y+height;row++)for(let col=x;col<x+width;col++){const i=(row*image.width+col)*image.channels;peak=Math.max(peak,Math.min(image.pixels[i],image.pixels[i+1],image.pixels[i+2]))}
 return peak;
};

test('the inactive Settings pivot header is #666 ink starting at x257, as on the native page',async({page},testInfo)=>{
 await boot(page,'/?inspect=settings&view=settings');
 await expect(page.locator('.native-setting-settings')).toBeVisible();
 await page.locator('.settings-native-list>button').first().click({trial:true});
 await expect(page.locator('.settings-native-pivots>button')).toHaveCSS('color','rgb(102, 102, 102)');
 await expect(page.locator('.settings-previous-pivot')).toHaveCSS('color','rgb(102, 102, 102)');
 const image=readScreenshot(await page.locator('.display').screenshot({path:testInfo.outputPath('settings-pivot.png')}));
 // Native: peak 102, first ink column 257 (31 px after the system heading's last column); the old
 // #555 peaked at 85 and the 24 px gap put the header at x261.
 const region={x:240,y:90,width:240,height:50};
 expect(Math.abs(peakGrey(image,region)-102)).toBeLessThanOrEqual(2);
 const ink=whiteInk(image,region,50);
 expect(Math.abs(ink.left-257),`applications header ink left ${ink.left}`).toBeLessThanOrEqual(1);
});

test('the light Settings page uses a #999 inactive pivot header',async({page})=>{
 await boot(page);
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();await settled(page);
 await page.locator('.settings-native-list>button').filter({hasText:'start+theme'}).click();await settled(page);
 await page.locator('.setting-choice').first().click();
 await page.getByRole('dialog',{name:'BACKGROUND',exact:true}).getByRole('button',{name:'light',exact:true}).click();
 await navigationButton(page,'Back').click();await settled(page);
 await expect(page.locator('.native-setting-settings')).toHaveAttribute('data-theme','light');
 await expect(page.locator('.settings-native-pivots>button')).toHaveCSS('color','rgb(153, 153, 153)');
 await expect(page.locator('.settings-previous-pivot')).toHaveCSS('color','rgb(153, 153, 153)');
 await expect(page.locator('.settings-native-pivots>h1')).toHaveCSS('color','rgb(31, 31, 31)');
});

test('Theme lower section keeps native text offsets: paragraph, Show more Tiles label and Off value',async({page},testInfo)=>{
 await boot(page,'/?inspect=settings&view=theme');
 await expect(page.locator('.native-setting-theme')).toBeVisible();
 await page.locator('.native-setting-theme .setting-start-photo button').click({trial:true});
 await page.locator('.native-settings-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight});
 await expect.poll(()=>page.locator('.setting-more-phone').evaluate(el=>Math.round(el.getBoundingClientRect().top))).toBe(440);
 const image=readScreenshot(await page.locator('.display').screenshot({path:testInfo.outputPath('theme-bottom.png')}));
 const near=(actual,expected,label)=>expect(Math.abs(actual-expected),`${label}: ${actual}, native ${expected}`).toBeLessThanOrEqual(1);
 // Native emulator, Theme scrolled to its end (thumbnail bottom y193): paragraph ink 254-306,
 // label 349-363, Off 381-405, toggle knob 369-407 and phone outline top 441. The toggle and phone
 // were already within a pixel; the text sat 4, 2 and 7-8 px low.
 const paragraph=whiteInk(image,{x:20,y:240,width:420,height:80});
 near(paragraph.top,254,'paragraph top');near(paragraph.bottom,306,'paragraph bottom');
 const label=whiteInk(image,{x:20,y:336,width:200,height:28},120);
 near(label.top,349,'Show more Tiles top');near(label.bottom,363,'Show more Tiles bottom');
 const off=whiteInk(image,{x:20,y:372,width:100,height:44});
 near(off.top,381,'Off top');near(off.bottom,405,'Off bottom');
 const toggle=whiteInk(image,{x:340,y:365,width:130,height:50});
 near(toggle.top,369,'toggle top');near(toggle.bottom,407,'toggle bottom');
 const phone=whiteInk(image,{x:20,y:425,width:440,height:45});
 near(phone.top,441,'phone outline top');
});
