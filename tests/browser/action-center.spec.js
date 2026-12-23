import {test,expect,boot,navigationButton,launch} from './phone.js';
import {readScreenshot} from './png-ink.js';

test('a fresh tap on All Settings 125 ms after the drawer drag opens Settings',async({page})=>{
 await boot(page);
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
 // 952aa3c1, native dispatches from the top edge; both releases are distinct.
 const points=[[0,263,9],[72,263,27],[152,264,100],[241,264,226],[357,264,402],[487,265,576],[602,265,700],[692,265,785]];
 const start=performance.now();
 for(const [at,x,y] of points){
  await page.waitForTimeout(Math.max(0,start+at-performance.now()));
  await touch(at?'touchMove':'touchStart',x,y);
 }
 await touch('touchEnd');await page.waitForTimeout(125);
 expect(await page.evaluate(()=>document.elementFromPoint(373,208)?.closest('button')?.className)).toBe('ac-all-settings');
 await touch('touchStart',373,208);await page.waitForTimeout(79);await touch('touchEnd');
 await expect(page.locator('.route-session[data-active=true] .native-setting-settings')).toBeVisible();
});

async function pull(page,fromY=1,toY=620,release=true){
 const display=await page.locator('.display').boundingBox();
 const x=display.x+display.width/2;
 await page.mouse.move(x,display.y+fromY);await page.mouse.down();
 await page.mouse.move(x,display.y+toY,{steps:16});
 if(release)await page.mouse.up();
}

test('pulling tracks the handle and clipped native body, then Back restores Start',async({page})=>{
 await boot(page);
 const panel=page.getByRole('dialog',{name:'Action center',exact:true});
 await pull(page,1,200,false);
 await expect(panel).toBeVisible();
 await expect.poll(()=>panel.evaluate(el=>el.offsetHeight)).toBe(199);
 const geometry=await page.locator('.native-action-center').evaluate(el=>({
  height:el.getBoundingClientRect().height,
  bodyOffset:new DOMMatrix(getComputedStyle(el.querySelector('.ac-body')).transform).m42,
  quickTop:el.querySelector('.ac-quick-grid').getBoundingClientRect().top,
  handleTop:el.querySelector('.ac-handle').getBoundingClientRect().top
 }));
 expect(geometry.height).toBeCloseTo(199,0);
 expect(geometry.bodyOffset).toBeCloseTo(-85,0);
 expect(geometry.quickTop).toBeCloseTo(7,0);
 expect(geometry.handleTop).toBeCloseTo(174,0);
 await page.mouse.move(240,620,{steps:12});await page.mouse.up();
 await expect.poll(async()=> (await panel.boundingBox()).height).toBeCloseTo(800,0);
 await expect(page.locator('.content')).toHaveAttribute('inert','');
 await navigationButton(page,'Back').click();
 await expect(panel).toBeHidden();
 await expect(page.locator('.content')).not.toHaveAttribute('inert','');
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});

test('full Action center uses the measured tray, quick-action and empty-state geometry',async({page})=>{
 await boot(page);
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 const panel=page.getByRole('dialog',{name:'Action center',exact:true});
 await expect.poll(async()=> (await panel.boundingBox())?.height||0).toBeCloseTo(800,0);
 const expectedX=[0,122,244,366];
 const buttons=page.locator('.ac-quick-grid>button');
 for(let i=0;i<4;i++){
  const b=await buttons.nth(i).boundingBox();
  expect(b.x).toBeCloseTo(expectedX[i],0);expect(b.y).toBeCloseTo(92,0);
  expect(b.width).toBeCloseTo(114,0);expect(b.height).toBeCloseTo(76,0);
 }
 await expect(page.locator('.ac-tray')).toHaveCSS('height','52px');
 await expect(page.locator('.ac-empty')).toHaveCSS('font-size','37.3333px');
 expect((await page.locator('.ac-empty').boundingBox()).y).toBeCloseTo(260,0);
 expect((await page.locator('.ac-handle').boundingBox()).height).toBeCloseTo(25,0);
});

test('top-edge pull also works over an app that owns its full-screen tray',async({page})=>{
 await boot(page);await launch(page,'Office','.native-office');
 const panel=page.getByRole('dialog',{name:'Action center',exact:true});
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await expect(panel).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(panel).toBeHidden();
 await pull(page);
 await expect(panel).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(panel).toBeHidden();
 await expect(page.locator('.native-office')).toBeVisible();
});

test('All settings closes the panel and Back returns to the underlying app',async({page})=>{
 await boot(page);await launch(page,'Messaging','.page-messages');
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Action center',exact:true})).toBeHidden();
 await expect(page.locator('.page-settings')).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(page.locator('.page-messages')).toBeVisible();
});

test('observed slow70px pull closes while160px opens, and Bluetooth toggles within the panel',async({page})=>{
 await boot(page);
 const panel=page.getByRole('dialog',{name:'Action center',exact:true});
 await pull(page,1,70,false);await page.waitForTimeout(120);await page.mouse.up();
 await expect(panel).toBeHidden();
 await pull(page,1,160,false);await page.waitForTimeout(120);await page.mouse.up();
 await expect.poll(async()=> (await panel.boundingBox())?.height||0).toBeCloseTo(800,0);
 const bluetooth=page.getByRole('button',{name:'Bluetooth',exact:true});
 await bluetooth.click();
 await expect(panel).toBeVisible();
 await expect(bluetooth).toHaveAttribute('aria-pressed','true');
 await expect(bluetooth).toContainText('NOT CONNECTED');
 await bluetooth.click();
 await expect(bluetooth).toHaveAttribute('aria-pressed','false');
 await expect(panel).toBeVisible();
});

test('releasing a short pull restores the underlying screen continuously',async({page})=>{
 await boot(page);
 await pull(page,1,70,false);
 await page.waitForTimeout(120);
 await page.evaluate(()=>{
  const panel=document.querySelector('.native-action-center');
  const content=document.querySelector('.content');
  window.shortPullFrames=new Promise(resolve=>{
   const frames=[];
   function frame(){
    frames.push({height:panel.offsetHeight,opacity:Number(getComputedStyle(content).opacity)});
    if(!panel.offsetHeight||frames.length===25)resolve(frames);
    else requestAnimationFrame(frame);
   }
   frame();
  });
 });
 await page.mouse.up();
 const frames=await page.evaluate(()=>window.shortPullFrames);
 expect(frames[0].height).toBe(69);
 expect(frames.at(-1)).toEqual({height:0,opacity:1});
 expect(Math.min(...frames.map(frame=>frame.opacity))).toBeGreaterThanOrEqual(frames[0].opacity-.01);
 expect(frames.some(frame=>frame.height>0&&frame.height<65)).toBe(true);
});

test('a touch can claim the edge above a full-screen, scrollable app',async({browser,baseURL})=>{
 const context=await browser.newContext({baseURL,viewport:{width:480,height:853},hasTouch:true,isMobile:true});
 try{
  const page=await context.newPage();
  await boot(page);await launch(page,'Office','.native-office');
  const client=await context.newCDPSession(page);
  const touch=(type,y)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:y===undefined?[]:[{x:240,y}]});
  await touch('touchStart',8);
  for(const y of [21,44,90,180,315])await touch('touchMove',y);
  const panel=page.getByRole('dialog',{name:'Action center',exact:true});
  await expect.poll(async()=>Math.round((await panel.boundingBox())?.height||0)).toBe(307);
  await touch('touchEnd');
  await expect.poll(async()=>(await panel.boundingBox())?.height||0).toBe(800);
 }finally{await context.close()}
});

test('a sparse near-edge pull tracks from recognition and settles closed',async({page})=>{
 await boot(page);
 await page.mouse.move(238,2);await page.mouse.down();
 for(const y of [46,101,139])await page.mouse.move(238,y);
 const panel=page.getByRole('dialog',{name:'Action center',exact:true});
 // Capture 1ddcf7fc, frames 86–103, shows a held handle bottom at y108.
 await expect.poll(async()=>Math.abs((await panel.boundingBox()).height-108)).toBeLessThanOrEqual(4);
 await page.waitForTimeout(120);
 await page.mouse.up();
 await expect(panel).toBeHidden();
});

test('the handle grip is white at 70% over the dimmed accent bar, ink rows 785-788',async({page})=>{
 await boot(page);
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 const panel=page.getByRole('dialog',{name:'Action center',exact:true});
 await expect.poll(async()=>(await panel.boundingBox())?.height||0).toBeCloseTo(800,0);
 await page.waitForTimeout(250);
 // Native WVGA capture: the bar is accent*0.7 (43,71,178 on cobalt); the 24x4 grip is
 // white at 70% over it (191,199,232), x228-251,y785-788. A filter on the whole
 // handle dimmed the grip to a flat 134 grey and the grid centred it a row low.
 const image=readScreenshot(await page.locator('.display').screenshot());
 const at=(x,y)=>[...image.pixels.subarray((y*image.width+x)*image.channels,(y*image.width+x)*image.channels+3)];
 const near=(actual,expected,label)=>{for(let i=0;i<3;i++)expect(Math.abs(actual[i]-expected[i]),`${label}: ${actual}, native ${expected}`).toBeLessThanOrEqual(2)};
 near(at(100,787),[43,71,178],'bar');near(at(240,784),[43,71,178],'bar above grip');near(at(240,789),[43,71,178],'bar below grip');
 for(const y of [785,786,787,788])for(const x of [228,240,251])near(at(x,y),[191,199,232],`grip ${x},${y}`);
 near(at(227,787),[43,71,178],'left of grip');near(at(252,787),[43,71,178],'right of grip');
 const handle=page.locator('.ac-handle');
 expect(await handle.evaluate(el=>getComputedStyle(el).filter)).toBe('none');
 expect(await handle.locator('i').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(255, 255, 255, 0.7)');
});

test('a held handle shows the full accent bar and keeps the grip translucent over it',async({page})=>{
 await boot(page);
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 const panel=page.getByRole('dialog',{name:'Action center',exact:true});
 await expect.poll(async()=>(await panel.boundingBox())?.height||0).toBeCloseTo(800,0);
 await page.mouse.move(100,787);await page.mouse.down();await page.mouse.move(100,779);
 await expect(page.locator('.ac-handle')).toHaveClass(/ac-handle-held/);
 await page.waitForTimeout(150);
 const image=readScreenshot(await page.locator('.display').screenshot());
 const at=(x,y)=>[...image.pixels.subarray((y*image.width+x)*image.channels,(y*image.width+x)*image.channels+3)];
 // The bar is unchanged while held (cobalt 62,101,255); the grip is white at 70% over it.
 for(const [actual,expected,label] of [[at(100,790),[62,101,255],'held bar'],[at(240,787),[197,209,255],'held grip']])for(let i=0;i<3;i++)expect(Math.abs(actual[i]-expected[i]),`${label}: ${actual}`).toBeLessThanOrEqual(2);
 await page.mouse.up();
});

test('a mouse pull that starts below the status bar leaves the tray closed',async({page})=>{
 await boot(page);
 await page.mouse.move(240,60);await page.mouse.down();await page.mouse.move(240,400,{steps:10});
 await expect(page.locator('.native-action-center')).toHaveAttribute('data-state','closed');
 await page.mouse.up();
});
