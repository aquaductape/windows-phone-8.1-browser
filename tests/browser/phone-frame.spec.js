import {test,expect,boot,apps,settled,navigationButton} from './phone.js';

const box=(page,selector)=>page.locator(selector).first().boundingBox();
const field=(page,label)=>page.getByRole('combobox',{name:label});
async function pick(page,label,name){await field(page,label).click();await page.getByRole('option',{name,exact:true}).click()}
const model=page=>field(page,'phone model'),choose=(page,name)=>pick(page,'phone model',name?'Lumia '+name:'screen only');
const placeNames={'':'default',glass:'printed on glass',inside:'inside screen',extend:'extends screen',slim:'extends, slim bar'};
const place=(page,value)=>pick(page,'navigation buttons',placeNames[value]);
const old=page=>page.locator('.navigation-bar svg').first();
const mm={520:[64,119.9],610:[62,119],630:[66.7,129.5],800:[61.2,116.5],820:[68.5,123.8],822:[68.4,127.8],900:[68.5,127.8],920:[70.8,130.3],1020:[71.4,130.4]};

test.describe('on a desktop',()=>{
 test.use({viewport:{width:1500,height:950}});

 test('the bare phone keeps 480 by 800 when there is room, and fills a shorter window',async({page})=>{
  await boot(page);
  await expect(model(page)).toHaveText('screen only');
  expect(await box(page,'.phone')).toEqual({x:510,y:48.5,width:480,height:800});
  expect(await box(page,'.navigation-bar')).toEqual({x:510,y:848.5,width:480,height:53});
  await page.setViewportSize({width:1500,height:700});
  expect(await box(page,'.phone')).toEqual({x:510,y:0,width:480,height:647});
 });

 test('every model shows a 480 by 800 display at its real size, with white keys and no line above them',async({page})=>{
  await boot(page);const scale=[];
  for(const [name,[width]] of Object.entries(mm)){
   await choose(page,name);
   await expect(page.locator('html')).toHaveAttribute('data-frame',name);
   const phone=await box(page,'.phone'),art=await box(page,'.phone-frame svg'),bar=await box(page,'.navigation-bar');
   expect(phone.height/phone.width).toBeCloseTo(5/3,1);
   expect(art.y).toBeGreaterThanOrEqual(0);expect(art.y+art.height).toBeLessThanOrEqual(950);
   expect(bar.y).toBeGreaterThanOrEqual(phone.y+phone.height-1);expect(bar.y+bar.height).toBeLessThan(art.y+art.height);
   const [backX,startX,searchX]=await page.locator('.navigation-bar-glyph:visible').evaluateAll(all=>all.map(el=>{const r=el.getBoundingClientRect();return r.x+r.width/2}));
   expect(backX,name).toBeGreaterThan(bar.x);expect(Math.abs(startX-(bar.x+bar.width/2)),name).toBeLessThan(6);expect(searchX,name).toBeGreaterThan(startX);expect(searchX,name).toBeLessThan(bar.x+bar.width);
   // The case's own outline, without the side keys or the margin around the drawing.
   scale.push(await page.locator('.phone-frame svg').evaluate((svg,width)=>{
    const path=[...svg.querySelectorAll(':scope>path')].map(el=>el.getBBox()).sort((a,b)=>b.width-a.width)[0];
    return path.width*svg.getBoundingClientRect().width/svg.viewBox.baseVal.width/width;
   },width));
   await expect(page.locator('.navigation-bar')).toHaveCSS('box-shadow','none');
   expect(await old(page).isVisible(),'only the 610, 800 and 900 have the old keys').toBe(['610','800','900'].includes(name));
  }
  expect(Math.max(...scale)/Math.min(...scale),'one scale for all').toBeLessThan(1.02);
  await page.reload();await expect(page.locator('html')).toHaveAttribute('data-frame','1020');
  await choose(page,'');await expect(page.locator('html')).not.toHaveAttribute('data-frame');
  expect((await box(page,'.phone')).width).toBe(480);
 });

 test('keys printed on the glass are bright, grey or see-through, and only the 900 starts out grey',async({page})=>{
  await boot(page);const texture=field(page,'glass texture'),glyphs=page.locator('.navigation-bar-glyph:visible');
  const looks=async(...wanted)=>{for(const [at,opacity] of wanted.entries())await expect(glyphs.nth(at)).toHaveCSS('opacity',String(opacity))};
  await expect(texture).toBeHidden();
  for(const name of Object.keys(mm).filter(name=>name!=='630')){
   await choose(page,name);await expect(page.locator('html')).toHaveAttribute('data-frame',name);
   await expect(texture).toHaveText(name==='900'?'grey':'regular bright');await looks(...Array(3).fill(name==='900'?.6:1));
  }
  await pick(page,'glass texture','grey');await looks(.46,.46,.46);
  await pick(page,'glass texture','see-through');await looks(.42,.6,.42);
  // Light crosses the Start key's panes at an angle: the lower left is far brighter than the upper right.
  await expect(glyphs.nth(1)).toHaveCSS('content',/navigation-start-glass\.svg/);
  const start=await glyphs.nth(1).boundingBox(),shot=(await page.screenshot({clip:start})).toString('base64');
  const [low,high]=await page.evaluate(async shot=>{
   const image=new Image();image.src='data:image/png;base64,'+shot;await image.decode();
   const canvas=new OffscreenCanvas(image.width,image.height).getContext('2d');canvas.drawImage(image,0,0);
   const lit=(x,y)=>canvas.getImageData(Math.round(x*image.width),Math.round(y*image.height),1,1).data[0]-canvas.getImageData(Math.round(.1*image.width),Math.round(y*image.height),1,1).data[0];
   return [lit(.35,.6),lit(.72,.28)];
  },shot);
  expect(low).toBeGreaterThan(high*1.6);
  // They are windows in the glass, not lights: the same with the display off, and kept after a reload.
  await page.reload();await expect(texture).toHaveText('see-through');await looks(.42,.6,.42);
  await page.getByRole('button',{name:'Power',exact:true}).click();await expect(page.locator('html')).toHaveAttribute('data-screen','off');await looks(.42,.6,.42);
  await page.getByRole('button',{name:'Power',exact:true}).click();
  // Keys drawn on the display are always lit, and have no glass to choose.
  await place(page,'inside');await expect(texture).toBeHidden();await looks(1,1,1);
 });

 test('the navigation buttons can move between the glass, the screen and below it',async({page})=>{
  await boot(page);const keys=field(page,'navigation buttons');await expect(keys).toBeHidden();
  for(const [name,own] of [['920','glass'],['630','extend']]){
   await choose(page,name);await expect(page.locator('html')).toHaveAttribute('data-frame',name);
   await expect(page.locator('html')).toHaveAttribute('data-keys',own);
   const seen={},at={};
   for(const spot of ['glass','inside','extend','slim']){
    await place(page,spot);await expect(page.locator('html')).toHaveAttribute('data-keys',spot);
    seen[spot]=[await box(page,'.phone'),await box(page,'.navigation-bar')];
    at[spot]=await page.locator('.navigation-bar-glyph:visible').first().evaluate(el=>{const {top,height}=el.getBoundingClientRect();return top+height/2});
    const [phone,bar]=seen[spot];expect(bar.y).toBeGreaterThanOrEqual(phone.y+phone.height);
    await expect(page.locator('.navigation-bar')).toHaveCSS('background-color',spot==='glass'?'rgba(0, 0, 0, 0)':'rgb(0, 0, 0)');
   }
   const {glass:[full],inside:[short,within],extend:[tall,below],slim:[same,slim]}=seen;
   expect(short.y+short.height).toBe(within.y);expect(within.y+within.height,'the bar uses the display').toBe(full.y+full.height);
   expect(tall).toEqual(full);expect(below.y,'the bar adds to the display').toBe(full.y+full.height);
   expect(slim.height,'as low as inside the screen').toBe(within.height);expect(same.y+same.height).toBe(slim.y);
   expect(same.y).toBe(full.y);expect(slim.y+slim.height,'as long as the extended screen').toBe(below.y+below.height);
   if(own==='glass'){
    expect(Math.abs(at.extend-at.glass),'the keys stay where the print would be').toBeLessThanOrEqual(1);
    expect(below.height).toBeGreaterThan(within.height*1.3);expect(below.height).toBeLessThan(full.width*.24);
   }
   await page.reload();await expect(keys).toHaveText('extends, slim bar');await place(page,'');
  }
 });

 test('every place is offered on every phone, and the choice follows from one to the next',async({page})=>{
  await boot(page);const keys=field(page,'navigation buttons'),html=page.locator('html');
  for(const name of Object.keys(mm)){
   await choose(page,name);await expect(html).toHaveAttribute('data-frame',name);
   await keys.click();await expect(page.getByRole('option')).toHaveText(Object.values(placeNames));await expect(page.locator('[role=option][aria-disabled]')).toHaveCount(0);await keys.press('Escape');
   // The bar has a colour only where it is part of the screen.
   await expect(field(page,'navigation bar')).toBeEnabled({enabled:name==='630'});
  }
  await place(page,'extend');
  for(const name of ['520','800','630','920']){await choose(page,name);await expect(html).toHaveAttribute('data-frame',name);await expect(keys).toHaveText('extends screen');await expect(html).toHaveAttribute('data-keys','extend')}
 });

 test('paint follows the accent until another colour is picked',async({page})=>{
  await boot(page);await expect(field(page,'body paint')).toHaveCount(0);
  await choose(page,'520');
  const painted=()=>page.locator('.phone-frame').evaluate(el=>{
   const probe=el.appendChild(document.createElement('i'));probe.style.color='var(--paint)';
   const color=getComputedStyle(probe).color;probe.remove();
   const canvas=new OffscreenCanvas(1,1).getContext('2d');canvas.fillStyle=color;canvas.fillRect(0,0,1,1);
   return [...canvas.getImageData(0,0,1,1).data.slice(0,3)];
  });
  await expect(field(page,'body paint')).toHaveText('close to accent');
  await field(page,'body paint').click();
  await expect(page.getByRole('option').first()).toHaveText('close to accent');
  await field(page,'body paint').press('Escape');
  await expect.poll(painted).toEqual([75,123,240]);
  for(const [name,rgb] of [['yellow',[240,230,46]],['green',[82,185,86]],['magenta',[232,56,106]],['cyan',[37,173,224]],['red',[224,69,53]]]){
   await pick(page,'accent color',name);
   await expect.poll(painted,name).toEqual(rgb);
  }
  await pick(page,'body paint','match accent');
  await expect.poll(painted).toEqual([229,20,0]);
  await page.reload();await expect(field(page,'body paint')).toHaveText('match accent');
  await pick(page,'body paint','white');
  expect(await painted()).toEqual([241,241,241]);
 });

 test('black paint gives the Lumia 610 its matte cap and grey rim, and other paints the glossy one',async({page})=>{
  await boot(page);await choose(page,'610');await expect(page.locator('html')).toHaveAttribute('data-frame','610');
  const matte=page.locator('.phone-frame .matte'),gloss=page.locator('.phone-frame .gloss'),rim=page.locator('.phone-frame .rim');
  await expect(matte).toHaveCSS('display','none');await expect(gloss).toHaveCSS('display','inline');
  await pick(page,'body paint','black');
  await expect(matte).toHaveCSS('display','inline');await expect(gloss).toHaveCSS('display','none');
  expect(await rim.evaluate(el=>getComputedStyle(el).getPropertyValue('--paint'))).toBe('#b9b9ba');
  await pick(page,'body paint','red');
  await expect(matte).toHaveCSS('display','none');await expect(gloss).toHaveCSS('display','inline');
 });

 test('the Lumia 1020 has no square in its corners, where the light of two edges meets',async({page})=>{
  await boot(page);await choose(page,'1020');await expect(page.locator('html')).toHaveAttribute('data-frame','1020');
  await pick(page,'body paint','black');
  const art=await box(page,'.phone-frame svg'),unit=art.width/1146;
  const shot=(await page.screenshot({clip:art})).toString('base64');
  // Across each corner, between the case's edge and the light line round the glass, the shade may only change gently.
  const steps=await page.evaluate(async([shot,unit])=>{
   const image=new Image();image.src='data:image/png;base64,'+shot;await image.decode();
   const canvas=new OffscreenCanvas(image.width,image.height).getContext('2d');canvas.drawImage(image,0,0);
   const shade=(x,y)=>canvas.getImageData(Math.round(x*unit),Math.round(y*unit),1,1).data[0],found={};
   for(const [name,x,way] of [['left',5,1],['right',1124.5,-1]])for(const [end,y] of [['top',34],['bottom',2046]]){
    const row=[];for(let by=18;by<=60;by+=1/unit)row.push(shade(x+way*by,y));
    found[end+' '+name]=Math.max(...row.slice(1).map((value,at)=>Math.abs(value-row[at])));
   }
   return found;
  },[shot,unit]);
  for(const [corner,step] of Object.entries(steps))expect(step,corner).toBeLessThanOrEqual(3);
 });

 test("the Lumia 822's Verizon logo stands out from every paint",async({page})=>{
  await boot(page);await choose(page,'822');await expect(page.locator('html')).toHaveAttribute('data-frame','822');
  // Lightness of the print: dark on the pale paints, white on the rest and grey on black, as the phones were sold.
  const light=()=>page.locator('.phone-frame .print').evaluate(print=>{
   const canvas=new OffscreenCanvas(1,1).getContext('2d');canvas.fillStyle=getComputedStyle(print).color;canvas.fillRect(0,0,1,1);
   return canvas.getImageData(0,0,1,1).data[1];
  });
  for(const [paint,least,most] of [['white',50,110],['yellow',50,110],['grey',240,255],['red',240,255],['black',160,200]]){
   await pick(page,'body paint',paint);await expect.poll(light,paint).toBeGreaterThanOrEqual(least);expect(await light(),paint).toBeLessThanOrEqual(most);
  }
 });

 test('the desktop menu and the phone share the theme, the bar and the icons',async({page})=>{
  await boot(page);
  await pick(page,'accent color','crimson');await pick(page,'background','light');await pick(page,'navigation bar','match accent');await pick(page,'navigation icons','flying flag');
  await expect(page.locator('.phone')).toHaveAttribute('data-theme','light');await expect(page.locator('.navigation-bar')).toHaveCSS('background-color','rgb(162, 0, 37)');await expect(old(page)).toBeVisible();
  await apps(page);await settled(page);await page.locator('.native-app-column').getByRole('button',{name:'Settings',exact:true}).click();await settled(page);await page.getByRole('button',{name:/^start\+theme/}).click();await settled(page);
  await page.locator('.native-settings').getByRole('button',{name:'crimson',exact:true}).click();await page.getByRole('dialog',{name:'ACCENTS'}).getByRole('button',{name:'lime'}).click();
  await expect(field(page,'accent color')).toHaveText('lime');
  await choose(page,'800');await expect(field(page,'navigation icons')).toHaveText('flying flag');
 });

 test('the Lumia 800 starts with the flag but can wear the window, apart from the other phones',async({page})=>{
  await boot(page);const icons=field(page,'navigation icons'),window=page.locator('.navigation-bar img').first();
  await choose(page,'800');await expect(icons).toHaveText('flying flag');await expect(old(page)).toBeVisible();
  await pick(page,'navigation icons','angled window');await expect(window).toBeVisible();await expect(old(page)).toBeHidden();
  await choose(page,'920');await pick(page,'navigation icons','flying flag');await expect(old(page)).toBeVisible();
  await choose(page,'800');await expect(icons).toHaveText('angled window');await expect(window).toBeVisible();await expect(old(page)).toBeHidden();
  await page.reload();await expect(icons).toHaveText('angled window');await expect(window).toBeVisible();
  await pick(page,'navigation icons','flying flag');await expect(old(page)).toBeVisible();
 });

 test('a dropdown works from the keyboard and closes without choosing',async({page})=>{
  await boot(page);const accent=field(page,'accent color'),list=page.getByRole('listbox');
  await accent.focus();await page.keyboard.press('Enter');await expect(list).toBeVisible();
  await page.keyboard.press('ArrowDown');await expect(accent).toHaveAttribute('aria-activedescendant','desk-accent-color-6');
  await page.keyboard.press('Escape');await expect(list).toHaveCount(0);await expect(accent).toHaveText('cobalt');
  await page.keyboard.press('ArrowDown');await page.keyboard.type('te');await page.keyboard.press('Enter');await expect(accent).toHaveText('teal');
  await accent.click();await expect(list).toBeVisible();await page.locator('.phone').click({position:{x:240,y:780}});await expect(list).toHaveCount(0);
 });

 test('a list floats over the menu, stays in the window, and never makes the menu scroll sideways',async({page})=>{
  await boot(page);await choose(page,'920');await place(page,'extend');
  const menu=page.locator('.desk-menu'),list=page.getByRole('listbox'),tops=()=>page.locator('.desk-field>button').evaluateAll(all=>all.map(el=>el.getBoundingClientRect().top));
  const before=await tops();
  for(const label of ['phone model','body paint','navigation icons','accent color']){
   await field(page,label).click();await expect(list).toBeVisible();expect(await tops(),label).toEqual(before);
   const at=await list.boundingBox(),own=await field(page,label).boundingBox();
   expect(at.x).toBe(own.x);expect(at.width).toBe(own.width);expect(at.y).toBe(own.y+own.height-2);
   await page.keyboard.press('Escape');
  }
  expect(await menu.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  await page.setViewportSize({width:1200,height:420});
  await field(page,'accent color').click();await expect(list).toBeVisible();
  await expect.poll(async()=>{const at=await list.boundingBox();return at.y>=0&&at.y+at.height<=420&&at.height>150}).toBe(true);
 });

 test('the phone works inside a frame chosen while it runs',async({page})=>{
  await boot(page);await choose(page,'920');await expect(page.locator('html')).toHaveAttribute('data-frame','920');await settled(page);
  const phone=await box(page,'.phone'),y=phone.y+phone.height*.6;
  await page.mouse.move(phone.x+phone.width*.9,y);await page.mouse.down();await page.mouse.move(phone.x+phone.width*.1,y,{steps:10});await page.mouse.up();await settled(page);
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');
  expect((await box(page,'.home-pane-apps')).x).toBeCloseTo(phone.x,0);
  await page.locator('.native-app-column').getByRole('button',{name:'Calendar',exact:true}).click();
  await expect(page.locator('.native-calendar')).toBeVisible();await settled(page);
  expect((await box(page,'.native-calendar')).height).toBeCloseTo(phone.height-phone.width*32/480,0);
  await navigationButton(page,'Start').click();await expect(page.locator('.home-session')).toBeVisible();
 });
 test('browser settings hide the mobile phone-model toggle on a desktop',async({page})=>{
  await boot(page,'/?inspect=settings&view=browser-settings');
  await expect(page.getByRole('switch',{name:'Fullscreen',exact:true})).toBeVisible();
  await expect(page.getByRole('switch',{name:'Phone model settings',exact:true})).toHaveCount(0);
  await expect(page.locator('.desk-toggle')).toHaveCount(0);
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
  const asked=[];page.on('request',request=>{if(/frame|desktop/.test(request.url()))asked.push(request.url())});
  await boot(page);await settled(page);
  await expect(page.locator('.desk-menu')).toHaveCount(0);await expect(page.locator('.desk-toggle')).toHaveCount(0);expect(asked).toEqual([]);
 });
});

test.describe('on a mobile portrait screen',()=>{
 test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 test('browser settings toggle phone model settings, default to Lumia 520, and open settings from the top-right hamburger',async({page})=>{
  await boot(page,'/?inspect=settings&view=browser-settings');
  const switches=page.getByRole('switch');
  await expect(switches).toHaveCount(5);
  expect(await switches.evaluateAll(all=>all.map(el=>el.getAttribute('aria-label')))).toEqual([
   'Fullscreen','Phone model settings','Favicon using accent color','Browser UI using accent color','Flying flag buttons'
  ]);
  const modelToggle=page.getByRole('switch',{name:'Phone model settings',exact:true});
  const hamburger=page.getByRole('button',{name:'Phone settings',exact:true});
  await expect(modelToggle).toHaveAttribute('aria-checked','false');
  await expect(hamburger).toHaveCount(0);

  await modelToggle.tap();
  await expect(modelToggle).toHaveAttribute('aria-checked','true');
  await expect(page.locator('html')).toHaveAttribute('data-frame','520');
  await expect(hamburger).toBeVisible();
  await expect(hamburger).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('.desk-menu')).toHaveCount(0);

  // Hamburger sits in the top-right corner, and the Lumia 520 frame fits within the viewport.
  const buttonBox=await hamburger.boundingBox(),art520=await box(page,'.phone-frame svg');
  expect(buttonBox.x+buttonBox.width).toBeGreaterThan(350);expect(buttonBox.y).toBeLessThan(30);
  expect(art520.x).toBeGreaterThanOrEqual(0);expect(art520.x+art520.width).toBeLessThanOrEqual(390);
  expect(art520.y).toBeGreaterThanOrEqual(buttonBox.y+buttonBox.height);expect(art520.y+art520.height).toBeLessThanOrEqual(844);

  // Switches keep their native proportions when the phone is scaled down inside a frame.
  const sw=await modelToggle.evaluate(el=>{
   const phone=el.closest('.phone').getBoundingClientRect().width,s=getComputedStyle(el),t=getComputedStyle(el.firstElementChild);
   const spreads=[...s.boxShadow.matchAll(/0px 0px 0px ([\d.]+)px inset/g)].map(m=>parseFloat(m[1]));
   const track=el.getBoundingClientRect(),thumb=el.firstElementChild.getBoundingClientRect();
   return {phone,spreads,overhang:track.top-thumb.top,rightGap:Math.abs(track.right-thumb.right),moat:parseFloat(t.boxShadow.match(/0px 0px 0px ([\d.]+)px/)[1])};
  });
  expect(sw.spreads[0]).toBeCloseTo(sw.phone*3/480,2);
  expect(sw.spreads[1]).toBeCloseTo(sw.phone*6/480,2);
  expect(sw.overhang).toBeCloseTo(sw.phone*2/480,1);
  expect(sw.rightGap).toBeLessThan(0.5);
  expect(sw.moat).toBeCloseTo(sw.phone*4/480,2);

  // Tapping the hamburger opens the phone settings panel with Lumia 520 selected.
  await hamburger.tap();
  await expect(hamburger).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('.desk-menu')).toBeVisible();
  await expect(model(page)).toHaveText('Lumia 520');

  // Dropdown options work via touch, and switching to Lumia 920 still fits the mobile screen.
  await field(page,'phone model').tap();
  await page.getByRole('option',{name:'Lumia 920',exact:true}).tap();
  await expect(page.locator('html')).toHaveAttribute('data-frame','920');
  const art920=await box(page,'.phone-frame svg');
  expect(art920.x).toBeGreaterThanOrEqual(0);expect(art920.x+art920.width).toBeLessThanOrEqual(390);
  expect(art920.y).toBeGreaterThanOrEqual(0);expect(art920.y+art920.height).toBeLessThanOrEqual(844);

  await field(page,'accent color').tap();
  await page.getByRole('option',{name:'emerald',exact:true}).tap();
  await expect(field(page,'accent color')).toHaveText('emerald');

  // Tapping the hamburger again closes the panel, and tapping the scrim also closes it.
  await hamburger.tap();
  await expect(page.locator('.desk-menu')).toHaveCount(0);
  await hamburger.tap();
  await expect(page.locator('.desk-menu')).toBeVisible();
  await page.locator('.desk-scrim').tap({position:{x:40,y:400}});
  await expect(page.locator('.desk-menu')).toHaveCount(0);

  // Reloading keeps the toggle on, Lumia 920 framed, and the hamburger closed at top right.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-frame','920');
  await expect(hamburger).toBeVisible();
  await expect(hamburger).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('.desk-menu')).toHaveCount(0);

  // Turning the toggle off removes the frame and hamburger; turning it back on resets to Lumia 520.
  await modelToggle.tap();
  await expect(modelToggle).toHaveAttribute('aria-checked','false');
  await expect(page.locator('html')).not.toHaveAttribute('data-frame');
  await expect(hamburger).toHaveCount(0);
  await expect(page.locator('.side-keys')).toHaveCount(0);

  await modelToggle.tap();
  await expect(modelToggle).toHaveAttribute('aria-checked','true');
  await expect(page.locator('html')).toHaveAttribute('data-frame','520');
  await expect(hamburger).toBeVisible();
 });
});
