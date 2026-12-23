import {test,expect,boot,navigationButton,settled} from './phone.js';
import {readScreenshot} from './png-ink.js';

// Chromium supplies a synthetic webcam for the camera test.
test.use({launchOptions:{args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']}});

// Native reference (WVGA emulator, 2026-12-11; REFERENCE.md next to the captures): Settings > start+theme > choose photo opens CHOOSE PICTURE on
// albums with a Backgrounds album (4 columns of 99 px thumbnails, 3 px accent frames), a 1:2 crop page (frame x94..386, y73..655), a preview
// square with a remove link, and a Start whose accent tiles are windows onto one photo that drifts a third as fast as Start scrolls.
const box=async locator=>{const b=await locator.boundingBox();return b&&[b.x,b.y,b.width,b.height].map(Math.round)};
const close=(a,b,tolerance=1)=>a.forEach((v,i)=>expect(Math.abs(v-b[i]),`${a} vs ${b}`).toBeLessThanOrEqual(tolerance));
const choose=page=>page.locator('.pf.choose');
const hub=page=>page.locator('.pf.choose .photo-hub');
const thumbs=page=>page.locator('.pf.choose .photo-pane[aria-hidden=false] .photo-thumbs button');
const pixel=(image,x,y)=>[0,1,2].map(i=>image.pixels[(y*image.width+x)*image.channels+i]);
const screen=async page=>readScreenshot(await page.locator('.display').screenshot());

async function theme(page,suffix='/?inspect=settings&view=theme'){
 await boot(page,suffix);
 await expect(page.locator('.native-setting-theme')).toBeVisible();await settled(page);
}
async function pick(page,index=2){
 await page.getByRole('button',{name:'choose photo'}).click();
 await expect(hub(page)).toBeVisible();
 await hub(page).getByRole('button',{name:'Backgrounds'}).click();
 await expect(hub(page).getByRole('heading',{name:'backgrounds'})).toBeVisible();
 await thumbs(page).nth(index).click();
 await expect(page.locator('.pf.crop')).toBeVisible();
}
async function setBackground(page,index=2){
 await pick(page,index);
 await page.getByRole('button',{name:'accept'}).click();
 await expect(page.locator('.phone')).toHaveAttribute('data-photo','');
 await expect(page.locator('.pf')).toHaveCount(0);
}
const start=async page=>{await navigationButton(page,'Start').click();await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');await settled(page)};
// The photo as Start sees it, sampled where the 480x960 layer is `shift` px up from the display corner (dimmed by `factor`).
const photo=(page,points,shift,factor)=>page.evaluate(async({points,shift,factor})=>{
 const source=getComputedStyle(document.querySelector('.phone')).getPropertyValue('--start-photo').trim().slice(4,-1),image=new Image();
 image.src=source;await image.decode();
 const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
 const context=canvas.getContext('2d');context.drawImage(image,0,0);
 return {size:[image.naturalWidth,image.naturalHeight],type:(await (await fetch(source)).blob()).type,colors:points.map(([x,y])=>[...context.getImageData(x,Math.round(y+shift),1,1).data].slice(0,3).map(v=>Math.round(v*factor)))};
},{points,shift,factor});
const tiles={
 phone:[[40,70],[200,70],[40,215],[200,225]],messages:[[252,62],[338,62],[252,148]],calendar:[[40,516],[200,516],[200,590]],kid:[[262,516],[440,516],[440,690]],
};
const colored={music:[250,282,[16,124,16]],games:[361,282,[16,124,16]],office:[250,393,[235,60,0]],onenote:[361,393,[128,57,123]]};

test('choose photo opens the picker on albums with Backgrounds after Camera Roll, 4x4 framed 99 px thumbnails and no app bar',async({page})=>{
 await theme(page);
 expect(await box(page.locator('.setting-start-photo>div'))).toEqual([24,570,160,160]);
 await expect(page.locator('.setting-start-photo>div')).toHaveCSS('background-color','rgb(61, 61, 61)');
 await expect(page.getByRole('button',{name:'remove'})).toHaveCount(0);
 await page.getByRole('button',{name:'choose photo'}).click();
 await expect(hub(page)).toBeVisible();
 await expect(hub(page).locator('header p')).toHaveText('CHOOSE PICTURE');
 await expect(hub(page).getByRole('button',{name:'albums',exact:true})).toHaveAttribute('aria-current','page');
 await expect(hub(page).locator('.photo-album')).toHaveText(['Camera Roll','Backgrounds','People','Scenery','OneDrive']);
 await expect(hub(page).locator('.photo-pane[aria-hidden=false] h2')).toHaveText('online');
 expect(await box(hub(page).getByRole('button',{name:'Camera Roll'}))).toEqual([24,203,210,210]);
 expect(await box(hub(page).getByRole('button',{name:'Backgrounds'}))).toEqual([246,203,210,210]);
 await expect(hub(page).locator('.sample-roll-cover')).toHaveCount(3);
 expect(await box(choose(page).locator('.pf-bar'))).toEqual([0,728,480,72]);
 await hub(page).getByRole('button',{name:'OneDrive'}).click();
 await expect(page.getByRole('alertdialog',{name:'Microsoft account required'})).toBeVisible();
 await page.getByRole('button',{name:'close'}).click();
 await hub(page).getByRole('button',{name:'Backgrounds'}).click();
 await expect(hub(page).getByRole('heading',{name:'backgrounds'})).toBeVisible();
 await expect(hub(page).locator('header p')).toHaveText('CHOOSE PICTURE');
 await expect(thumbs(page)).toHaveCount(16);
 const rows=[0,4,8,12];
 for(const i of rows)expect(await box(thumbs(page).nth(i))).toEqual([24,203+111*rows.indexOf(i),99,99]);
 expect((await Promise.all([0,1,2,3].map(i=>box(thumbs(page).nth(i))))).map(b=>b[0])).toEqual([24,135,246,357]);
 await expect(thumbs(page).first()).toHaveCSS('border-top-width','3px');
 await expect(thumbs(page).first()).toHaveCSS('border-top-color','rgb(62, 101, 255)');
 await expect(thumbs(page).first().locator('img')).toHaveAttribute('src','/media/backgrounds/concrete.webp');
 await expect(choose(page).locator(':scope > .pf-bar')).toBeHidden();
 await navigationButton(page,'Back').click();
 await expect(hub(page).getByRole('button',{name:'Backgrounds'})).toBeVisible();
 await expect(choose(page).locator(':scope > .pf-bar')).toBeVisible();
});

test('the Backgrounds are only offered by the Start picker; the contact photo picker is unchanged',async({page})=>{
 await boot(page,'/?inspect=photo-flow');
 await page.getByRole('button',{name:'choose and crop',exact:true}).click();
 await expect(hub(page)).toBeVisible();
 await expect(hub(page).getByRole('button',{name:'all',exact:true})).toHaveAttribute('aria-current','page');
 await expect(page.locator('.pf.choose .photo-pane[aria-hidden=false] .photo-thumbs button')).toHaveCount(12);
 await hub(page).getByRole('button',{name:'albums',exact:true}).click();
 await expect(hub(page).locator('.photo-album')).toHaveText(['Camera Roll','People','Scenery']);
 await hub(page).getByRole('button',{name:'Scenery'}).click();
 await expect(hub(page).locator('header p')).toBeHidden();
});

test('a picked background opens the 1:2 crop page: frame x94..386, y73..655, outside x0.39, drag within bounds, saving dims to x0.064',async({page})=>{
 await theme(page);await pick(page);
 const crop=page.locator('.pf.crop');
 expect(await box(crop)).toEqual([0,0,480,800]);
 expect(await box(crop.locator('.crop-frame'))).toEqual([94,73,292,582]);
 // 480x800 scaled to the image-area height (582): 349 wide at x66..415.
 close(await box(crop.locator('.crop-frame img')),[66,73,349,582]);
 expect(await box(crop.getByRole('button',{name:'accept'}))).toEqual([216,739,48,48]);
 const frame=await crop.locator('.crop-frame').evaluate(el=>{const s=getComputedStyle(el,'::after');return [s.borderTopWidth,s.borderTopColor,s.boxShadow]});
 expect(frame[0]).toBe('1px');expect(frame[1]).toBe('rgb(255, 255, 255)');expect(frame[2]).toContain('rgba(0, 0, 0, 0.61)');
 // Only the signal bars stay above the page: no clock, no battery.
 expect(await box(crop.locator('.crop-signal'))).toEqual([24,5,29,27]);
 await expect(crop.locator('time')).toHaveCount(0);
 const shot=await screen(page);
 for(const [x,y] of [[400,16],[430,12],[450,20]])expect(pixel(shot,x,y),`clock and battery area ${x},${y}`).toEqual([0,0,0]);
 // Dragging moves the photo sideways only, by at most (349-292)/2 = 28.5 px each way.
 await page.mouse.move(240,360);await page.mouse.down();await page.mouse.move(340,200,{steps:6});
 close(await box(crop.locator('.crop-frame img')),[94,73,349,582]);
 await page.mouse.move(100,500,{steps:6});
 close(await box(crop.locator('.crop-frame img')),[37,73,349,582]);
 await page.mouse.move(240,360,{steps:4});await page.mouse.up();
 close(await box(crop.locator('.crop-frame img')),[66,73,349,582]);
 await page.evaluate(()=>{
  window.__dim=[];const frame=document.querySelector('.pf.crop .crop-frame'),tick=()=>{if(!frame.isConnected)return;window.__dim.push(getComputedStyle(frame,'::after').boxShadow);requestAnimationFrame(tick)};tick();
 });
 await page.getByRole('button',{name:'accept'}).click();
 await expect(crop.locator('.crop-stage')).toHaveAttribute('data-saving','');
 await expect(crop.getByRole('button',{name:'accept'})).toBeDisabled();
 await expect(crop).toHaveCount(0);
 // The dimming deepens from x0.39 (alpha .61) to x0.064 (alpha .936) before the page is left.
 const dim=await page.evaluate(()=>window.__dim);
 expect(dim[0]).toContain('rgba(0, 0, 0, 0.61)');expect(dim.at(-1)).toMatch(/rgba\(0, 0, 0, 0\.9\d*\)/);
});

test('Back from the crop page returns to the Backgrounds album, then the albums, then start+theme',async({page})=>{
 await theme(page);await pick(page,5);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.pf.crop')).toHaveCount(0);
 await expect(hub(page).getByRole('heading',{name:'backgrounds'})).toBeVisible();
 await expect(thumbs(page)).toHaveCount(16);
 await navigationButton(page,'Back').click();
 await expect(hub(page).getByRole('button',{name:'Backgrounds'})).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(page.locator('.pf')).toHaveCount(0);
 await expect(page.locator('.native-setting-theme')).toBeVisible();
 await expect(page.locator('.phone')).not.toHaveAttribute('data-photo','');
 // The next Back leaves Settings instead of reopening anything.
 await navigationButton(page,'Back').click();await expect(page.locator('.native-setting-theme')).toHaveCount(0);
});

test('leaving Settings with the picker open closes it',async({page})=>{
 await theme(page);await pick(page);
 await navigationButton(page,'Start').click();
 await expect(page.locator('.pf')).toHaveCount(0);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});

test('the saved photo fills the preview with a remove link; Start tiles window onto one display-aligned photo dimmed to x0.8',async({page})=>{
 await theme(page);await setBackground(page);
 // Preview: the top square of the 1:2 image at x0.8, plus an underlined remove link under the button.
 const remove=page.getByRole('button',{name:'remove'});
 await expect(remove).toBeVisible();
 expect(await remove.evaluate(el=>getComputedStyle(el).textDecorationLine)).toBe('underline');
 const [button,link]=[await box(page.getByRole('button',{name:'choose photo'})),await box(remove)];
 expect(link[0]).toBe(button[0]);expect(link[1]).toBeGreaterThan(button[1]+button[3]);expect(link[1]+link[3]).toBeLessThan(730);
 expect(await box(page.locator('.setting-start-photo>div'))).toEqual([24,570,160,160]);
 const sample=await photo(page,[[240,10],[240,100],[240,200]],0,1);
 expect(sample.size).toEqual([480,960]);expect(sample.type).toBe('image/jpeg');
 // Preview pixel (x,y) shows the photo at ((x-24)*3, (y-570)*3) (160 px wide -> 480), dimmed to x0.8.
 const shown=await screen(page),preview=await photo(page,[[240,60],[240,240],[120,120]],0,.8);
 [[104,590],[104,650],[64,610]].forEach(([x,y],i)=>close(pixel(shown,x,y),preview.colors[i],10));
 await start(page);
 const image=await screen(page);
 const accent=[62,101,255];
 for(const [name,points] of Object.entries(tiles)){
  const expected=(await photo(page,points,0,.8)).colors;
  points.forEach(([x,y],i)=>{
   const got=pixel(image,x,y);
   close(got,expected[i],8);
   expect(got.join(),`${name} no longer the accent color`).not.toBe(accent.join());
  });
 }
 for(const [name,[x,y,rgb]] of Object.entries(colored))expect(close(pixel(image,x,y),rgb,3),name).toBeUndefined();
 // Gaps between tiles keep the theme background.
 expect(pixel(image,240,100)).toEqual([0,0,0]);expect(pixel(image,240,300)).toEqual([0,0,0]);
});

test('People mosaic cells darken the same photo to x0.4, x0.6 and x0.8',async({page})=>{
 await theme(page);await setBackground(page);await start(page);
 // At animation time 0 the nine cells show shades p0,p1,p0,p0,p1,p1,p1,p2,p0.
 await page.evaluate(()=>document.querySelectorAll('.native-people-mosaic i').forEach(cell=>cell.getAnimations().forEach(a=>{a.pause();a.currentTime=0})));
 await page.waitForTimeout(100);
 const image=await screen(page),factors=[.4,.6,.4,.4,.6,.6,.6,.8,.4];
 const points=factors.map((_,i)=>[24+70*(i%3)+8,278+70*Math.floor(i/3)+8]);
 const source=(await photo(page,points,0,1)).colors;
 points.forEach(([x,y],i)=>close(pixel(image,x,y),source[i].map(v=>Math.round(v*factors[i])),9));
});

test('scrolling Start moves the photo up a third as far, clamped to the scroll range; tiles scroll as usual',async({page})=>{
 await theme(page);await setBackground(page);await start(page);
 const pane=page.locator('.home-pane-start');
 const range=await pane.evaluate(el=>el.scrollHeight-el.clientHeight);
 expect(range).toBe(226);
 for(const scroll of [0,66,160,226]){
  await pane.evaluate((el,top)=>{el.scrollTop=top},scroll);
  await expect.poll(()=>page.locator('.native-start').evaluate(el=>el.style.getPropertyValue('--sy'))).toBe(`${scroll-scroll/3}px`);
  const image=await screen(page);
  // Kid's Corner and Calendar move up by `scroll`, the photo by scroll/3: the same photo point sits scroll*2/3 lower in the tile.
  const points=[[262,516-scroll],[440,516-scroll],[40,516-scroll],[200,600-scroll]].filter(([,y])=>y>60&&y<700);
  const expected=(await photo(page,points,scroll/3,.8)).colors;
  expect(points.length).toBeGreaterThan(0);
  points.forEach(([x,y],i)=>close(pixel(image,x,y),expected[i],9));
 }
 // Past the end (spring overscroll, programmatic overshoot) the photo does not drift any further.
 await pane.evaluate(el=>{el.scrollTop=400});
 await expect.poll(()=>page.locator('.native-start').evaluate(el=>el.style.getPropertyValue('--sy'))).toBe(`${226-226/3}px`);
 await pane.evaluate(el=>{el.scrollTop=0});
 await expect.poll(()=>page.locator('.native-start').evaluate(el=>el.style.getPropertyValue('--sy'))).toBe('0px');
});

test('the chosen background survives a reload and an accent change; remove restores the accent tiles',async({page})=>{
 await theme(page);await setBackground(page);
 await page.reload();await page.evaluate(()=>document.fonts.ready);
 await expect(page.locator('.phone')).toHaveAttribute('data-photo','');
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('phone.startBackground')?.slice(0,23))).toBe('data:image/jpeg;base64,');
 await start(page);
 let image=await screen(page);
 const expected=(await photo(page,tiles.phone,0,.8)).colors;
 tiles.phone.forEach(([x,y],i)=>close(pixel(image,x,y),expected[i],8));
 // Accent changes keep the photo.
 await page.evaluate(()=>document.querySelector('.phone').style.setProperty('--accent','#e51400'));
 image=await screen(page);
 tiles.phone.forEach(([x,y],i)=>close(pixel(image,x,y),expected[i],8));
 await page.reload();await page.evaluate(()=>document.fonts.ready);
 await page.goto('/?inspect=settings&view=theme');await expect(page.locator('.native-setting-theme')).toBeVisible();await settled(page);
 await page.getByRole('button',{name:'remove'}).click();
 await expect(page.getByRole('button',{name:'remove'})).toHaveCount(0);
 await expect(page.locator('.phone')).not.toHaveAttribute('data-photo','');
 await expect(page.locator('.setting-start-photo>div')).toHaveCSS('background-color','rgb(61, 61, 61)');
 expect(await page.evaluate(()=>localStorage.getItem('phone.startBackground'))).toBeNull();
 await start(page);
 image=await screen(page);
 for(const [x,y] of tiles.phone)close(pixel(image,x,y),[62,101,255],2);
 await page.reload();await page.evaluate(()=>document.fonts.ready);
 await expect(page.locator('.phone')).not.toHaveAttribute('data-photo','');
});

test('a held tile tilts with its photo and keeps it inside the face',async({page})=>{
 await theme(page);await setBackground(page);await start(page);
 const slot=page.locator('.native-start-slot[data-tile-id=phone]'),rect=await slot.boundingBox();
 await page.mouse.move(rect.x+50,rect.y+40);await page.mouse.down();
 await expect(slot.locator('.native-start-tile')).toHaveAttribute('data-tile-contact','');
 const held=readScreenshot(await page.locator('.display').screenshot());
 await page.mouse.up();
 // The face is tilted, so its corner pixel may fall outside it; its interior is still the photo, never the accent.
 for(const [x,y] of [[rect.x+50,rect.y+40],[rect.x+160,rect.y+60],[rect.x+40,rect.y+150]])expect(pixel(held,Math.round(x),Math.round(y)).join(),`held ${x},${y}`).not.toBe('62,101,255');
});

test('Start edit mode keeps the photo in accent tiles and colored tiles unchanged; Recents previews Start with the photo',async({page})=>{
 await theme(page);await setBackground(page);await start(page);
 const tile=page.locator('.native-start-grid').getByRole('button',{name:'Phone',exact:true}),box0=await tile.boundingBox();
 await page.mouse.move(box0.x+box0.width/2,box0.y+box0.height/2);await page.mouse.down();
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true',{timeout:1800});
 await page.mouse.up();
 await expect(page.locator('.native-start')).toHaveAttribute('data-presented','true');
 await page.waitForTimeout(800);
 const editing=await screen(page);
 // The grid is scaled to .9: its accent tiles are still windows onto the photo (never the accent color), the green Music tile is not.
 for(const [x,y] of [[200,100],[100,520],[330,545]])expect(pixel(editing,x,y).join(),`edit mode ${x},${y}`).not.toBe('62,101,255');
 await navigationButton(page,'Back').click();
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
 await page.waitForTimeout(800);
 const back=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(back.x+back.width/2,back.y+back.height/2);await page.mouse.down();
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 await expect(page.locator('.task-image .phone[data-photo]:has(.native-start)')).toHaveCount(1);
});

test('the camera command in the Start picker photographs, saves to Camera Roll and goes on to the 1:2 crop page',async({page})=>{
 await theme(page);
 await page.getByRole('button',{name:'choose photo'}).click();
 await choose(page).locator('.pf-bar').getByRole('button',{name:'camera'}).click();
 const cam=page.locator('.pf.cam');await expect(cam.locator('video.cam-feed')).toBeVisible();
 await expect.poll(()=>cam.locator('video.cam-feed').evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
 await navigationButton(page,'Back').click();await expect(hub(page)).toBeVisible();
 await choose(page).locator('.pf-bar').getByRole('button',{name:'camera'}).click();
 await expect(cam.getByRole('button',{name:'take photo'})).toBeEnabled();
 await cam.getByRole('button',{name:'take photo'}).click();await cam.getByRole('button',{name:'accept',exact:true}).click();
 const crop=page.locator('.pf.crop');await expect(crop).toBeVisible();
 expect(await box(crop.locator('.crop-frame'))).toEqual([94,73,292,582]);
 // The 3:4 still fills the frame height (436 px wide), and Back returns to the picker, where the shot is the Camera Roll cover.
 await expect.poll(()=>box(crop.locator('.crop-frame img')).then(b=>b[3])).toBe(582);
 await navigationButton(page,'Back').click();
 await expect(crop).toHaveCount(0);
 await expect(hub(page).getByRole('button',{name:'Camera Roll'}).locator('img')).toHaveAttribute('src',/^blob:/);
});
