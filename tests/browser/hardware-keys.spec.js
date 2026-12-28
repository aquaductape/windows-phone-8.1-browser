import {test,expect,boot,apps,settled,navigationButton} from './phone.js';

test.use({viewport:{width:1300,height:900}});
test.beforeEach(async({context})=>{await context.grantPermissions(['camera']).catch(()=>{})});
const key=(page,name)=>page.getByRole('button',{name,exact:true}),screen=page=>page.locator('html');
async function framed(page,model='920'){
 await page.addInitScript(model=>localStorage.setItem('wp81.phone.frame',JSON.stringify({model})),model);
 await boot(page);await expect(screen(page)).toHaveAttribute('data-frame',model);await settled(page);
}
const bar=page=>page.getByRole('region',{name:'Volume'}),level=page=>page.getByRole('slider',{name:'Ringer + Notifications'}),sheet=page=>page.getByRole('button',{name:/^Lock screen/});
const moved=(page,name)=>page.locator(`.phone-frame [data-key="${name}"]`).evaluate(el=>new DOMMatrix(getComputedStyle(el).transform));
async function swipe(page,by,{hold=0}={}){
 const at=await page.locator('.display').boundingBox(),x=at.x+at.width/2,y=at.y+at.height*.85;
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y-by*at.width/480,{steps:8});await page.waitForTimeout(hold);await page.mouse.up();
}

test('every model has its own working keys, and hidden ones slide out for the pointer',async({page})=>{
 for(const [model,names,tucked] of [['520',['up','down','power','camera'],['volume','power']],['610',['up','down','power','camera'],[]],['630',['up','down','power'],['volume','power']],['800',['up','down','power','camera'],[]],['820',['up','down','power','camera'],[]],['822',['up','down','power','camera'],[]],['900',['up','down','power','camera'],[]],['920',['up','down','power','camera'],[]],['1020',['up','down','power','camera'],[]]]){
  await page.mouse.move(5,5);await framed(page,model);
  await expect(page.locator('.side-keys button')).toHaveCount(names.length);
  expect(await page.locator('.phone-frame .tuck').evaluateAll(all=>all.map(el=>el.dataset.key)),model).toEqual(tucked);
  const drawn=model==='800'?'up':'volume';
  if(tucked.length)expect((await moved(page,drawn)).e).toBe(-14);
  await key(page,'Volume up').hover();await expect.poll(async()=>(await moved(page,drawn)).e).toBe(0);
  await page.mouse.down();
  // A rocker leans at the pressed end; the 800's separate halves go straight in.
  await expect.poll(async()=>{const m=await moved(page,drawn);return model==='800'?m.e===-6:m.e===-2&&m.b<0}).toBe(true);
  if(model==='800'){
   // Its chrome sinks behind the lip of a slot in the case instead of sliding across it.
   const lip=page.locator('.phone-frame [data-key=up]+.lip');await expect(lip).toHaveCSS('opacity','1');
   expect(await lip.evaluate(el=>{const p=el.ownerSVGElement.querySelector('#slot path'),slot=p.getBBox(),x=slot.width?slot.x:p.getPointAtLength(0).x;return el.parentElement.getAttribute('clip-path')==='url(#slot)'&&x>el.previousElementSibling.getBBox().x-6})).toBe(true);
  }
  await page.mouse.up();await expect.poll(async()=>(await moved(page,drawn)).e).toBe(0);
 }
});

test('the rocker goes in on every press, however quickly up and down alternate',async({page})=>{
 await framed(page);
 // The furthest each press leans, read every frame.
 await page.evaluate(()=>{
  window.leans=[];const rocker=document.querySelector('.phone-frame [data-key=volume]');
  document.addEventListener('pointerdown',event=>{if(event.target.closest('.side-keys'))leans.push([event.target.ariaLabel,0])},true);
  const sample=()=>{const lean=new DOMMatrix(getComputedStyle(rocker).transform).b,last=leans.at(-1);if(last&&Math.abs(lean)>Math.abs(last[1])&&Math.sign(lean)===(last[0]==='Volume up'?-1:1))last[1]=lean;requestAnimationFrame(sample)};sample();
 });
 for(const name of ['Volume up','Volume down','Volume up','Volume up','Volume down','Volume down','Volume up','Volume down']){await key(page,name).click();await page.waitForTimeout(170)}
 const leans=await page.evaluate(()=>window.leans);expect(leans).toHaveLength(8);
 for(const [name,lean] of leans)expect(Math.abs(lean),name).toBeGreaterThan(.02);
 await expect.poll(async()=>(await moved(page,'volume')).e).toBe(0);
 // Switching from one end of the rocker to the other keeps hover shading active while pointed at.
 await expect(page.locator('.phone-frame [data-key=volume]')).toHaveClass(/\bnear\b/);
 // Moving to the other end and holding it still repeats.
 await key(page,'Volume down').hover();await page.mouse.down();await page.waitForTimeout(1900);await page.mouse.up();await expect(bar(page)).toContainText('00/10');
});

test('every key on every model visibly changes shade under the pointer',async({page})=>{
 for(const model of ['520','610','630','800','820','822','900','920','1020']){
  await page.mouse.move(5,5);await framed(page,model);
  for(const button of await page.locator('.side-keys button').all()){
   const name=await button.getAttribute('aria-label'),at=await button.boundingBox(),clip={x:at.x+at.width/2-10,y:at.y+at.height*.3,width:18,height:at.height*.4};
   // The largest change of any pixel of the key, out of 255.
   const look=async()=>(await page.screenshot({clip})).toString('base64');
   await page.mouse.move(5,5);await expect(page.locator('.phone-frame .near')).toHaveCount(0);await page.waitForTimeout(150);const before=await look();
   await button.hover();await expect(page.locator('.phone-frame .near')).toHaveCount(1);await page.waitForTimeout(150);const after=await look();
   const change=await page.evaluate(async shots=>{
    const [a,b]=await Promise.all(shots.map(async shot=>{const image=new Image();image.src='data:image/png;base64,'+shot;await image.decode();const canvas=new OffscreenCanvas(image.width,image.height).getContext('2d');canvas.drawImage(image,0,0);return canvas.getImageData(0,0,image.width,image.height).data}));
    return a.reduce((most,value,i)=>Math.max(most,Math.abs(value-b[i])),0);
   },[before,after]);
   expect(change,`${model} ${name}`).toBeGreaterThan(15);
  }
 }
});

for(const model of ['520','630'])test(`the Lumia ${model}'s hidden keys come out from the edge of the display on, but press only at the side`,async({page})=>{
 await framed(page,model);const up=await key(page,'Volume up').boundingBox(),display=await page.locator('.display').boundingBox(),edge=display.x+display.width;
 const out=async name=>(await moved(page,name)).e;
 await page.mouse.move(edge-6,up.y+20);await page.waitForTimeout(250);expect(await out('volume'),'over the display').toBe(-14);
 // Every step from the black border to the key keeps it out.
 for(let x=edge+4;x<up.x+up.width;x+=6){await page.mouse.move(x,up.y+20);await expect.poll(()=>out('volume'),{message:`${Math.round(x-edge)} px past the display`}).toBe(0)}
 expect(await out('power')).toBe(-14);
 await page.mouse.click(edge+6,up.y+20);await page.waitForTimeout(200);await expect(bar(page)).toHaveCount(0);
 await page.mouse.click(up.x+up.width/2,up.y+20);await expect(bar(page)).toBeVisible();
 await page.mouse.move(edge+6,(await key(page,'Power').boundingBox()).y+20);await expect.poll(()=>out('power')).toBe(0);await expect.poll(()=>out('volume')).toBe(-14);
});

test('volume: the first press shows the level, later ones change it, and it leaves by itself',async({page})=>{
 await framed(page);const width=(await page.locator('.display').boundingBox()).width;
 await key(page,'Volume down').click();await expect(bar(page)).toContainText('08/10');
 await expect.poll(async()=>(await bar(page).boundingBox()).height).toBeCloseTo(56*width/480,0);
 await key(page,'Volume down').click();await key(page,'Volume down').click();await expect(bar(page)).toContainText('06/10');
 await key(page,'More volume settings').click();
 await expect.poll(async()=>(await bar(page).boundingBox()).height).toBeCloseTo(303*width/480,0);
 const track=await level(page).boundingBox();await page.mouse.click(track.x+track.width*.3,track.y+track.height/2);
 await expect(level(page)).toHaveAttribute('aria-valuenow','3');
 await key(page,'Mute Ringer + Notifications').click();await expect(level(page)).toHaveAttribute('aria-valuenow','0');
 await key(page,'Unmute Ringer + Notifications').click();await expect(level(page)).toHaveAttribute('aria-valuenow','3');
 await expect(bar(page)).toHaveCount(0,{timeout:4500});
 // Held down, it keeps going and stops at the end.
 await key(page,'Volume up').hover();await page.mouse.down();await page.waitForTimeout(1700);await page.mouse.up();await expect(bar(page)).toContainText('10/10');
});

// b05f704b
test('a click anywhere on the volume bar opens it, and a pull from it opens the action center instead',async({page})=>{
 await framed(page);const unit=(await page.locator('.display').boundingBox()).width/480,center=page.locator('.native-action-center');
 const drag=async(from,to)=>{const at=await bar(page).boundingBox();await page.mouse.move(at.x+250*unit,at.y+from*unit);await page.mouse.down();await page.mouse.move(at.x+250*unit,at.y+to*unit,{steps:12})};
 const show=async()=>{await key(page,'Volume up').click();await expect.poll(async()=>(await bar(page).boundingBox()).height).toBeCloseTo(56*unit,0);await page.waitForTimeout(250)};
 // A click that slips a little is still a click.
 await show();await drag(20,24);await page.mouse.up();await expect(key(page,'Close volume')).toBeVisible();
 await expect(bar(page)).toHaveCount(0,{timeout:4500});
 // An upward drag does nothing.
 await show();await drag(45,8);await page.mouse.up();await expect(key(page,'More volume settings')).toBeVisible();await expect(center).toHaveAttribute('data-state','closed');
 await drag(45,240);await expect(center).toHaveAttribute('data-state','open');await expect(bar(page)).toHaveCount(0);await page.mouse.up();
});

test('power blacks the screen, wakes to the lock screen, and a swipe returns to the same app',async({page})=>{
 await framed(page);await apps(page);await settled(page);await page.locator('.native-app-column').getByRole('button',{name:'Messaging',exact:true}).click();await settled(page);
 await key(page,'Power').click();await expect(screen(page)).toHaveAttribute('data-screen','off');
 // Nothing underneath, nor Back, hears a touch while the screen is off.
 await navigationButton(page,'Back').click({force:true});await page.locator('.display').click({position:{x:120,y:640},force:true});await expect(screen(page)).toHaveAttribute('data-screen','off');
 await key(page,'Power').click();await expect(sheet(page)).toContainText(/\d+:\d\d/);
 await navigationButton(page,'Back').click();await expect(sheet(page)).toBeVisible();
 const lift=()=>sheet(page).evaluate(el=>-new DOMMatrix(getComputedStyle(el).transform).f);
 await swipe(page,80,{hold:150});await expect(sheet(page)).toBeVisible();await expect.poll(lift,{timeout:4000}).toBeCloseTo(0,1);
 await swipe(page,420);await expect(screen(page)).toHaveAttribute('data-screen','on');
 await expect(page.locator('.page-messages')).toBeVisible();
});

test('Start wakes a dark screen and only hops on the lock screen',async({page})=>{
 await framed(page);await key(page,'Power').click();await navigationButton(page,'Start').click({force:true});
 await expect(screen(page)).toHaveAttribute('data-screen','lock');
 await expect.poll(()=>sheet(page).evaluate(el=>-new DOMMatrix(getComputedStyle(el).transform).f)).toBeGreaterThan(10);
 await expect(sheet(page)).toBeVisible();
 // Leaving the frame, and so its power key, never strands a locked phone.
 await page.getByRole('combobox',{name:'phone model'}).click();await page.getByRole('option',{name:'screen only'}).click();
 await expect(screen(page)).toHaveAttribute('data-screen','on');await expect(page.locator('.side-keys')).toHaveCount(0);
});

test('the camera key opens the camera, then takes the photo, and is dead while the screen is off',async({page})=>{
  await page.addInitScript(()=>{
   const media=navigator.mediaDevices;if(!media)return;
   media.getUserMedia=async()=>{
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;const context=canvas.getContext('2d');
    const paint=()=>{context.fillStyle='#0a4';context.fillRect(0,0,320,240);requestAnimationFrame(paint)};paint();
    return canvas.captureStream(30);
   };
  });
  await framed(page);await key(page,'Power').click();await key(page,'Camera').click();await expect(screen(page)).toHaveAttribute('data-screen','off');
  await key(page,'Power').click();await swipe(page,420);await expect(screen(page)).toHaveAttribute('data-screen','on');
  await key(page,'Camera').click();const shutter=page.getByRole('button',{name:'take photo'});await expect(shutter).toBeEnabled();
  await expect.poll(()=>page.locator('.route-session[data-active=true] video.cam-feed').evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
  await key(page,'Camera').click();await expect(page.getByRole('button',{name:/accept/i})).toBeVisible();
});

test.describe('on a touch mobile phone',()=>{
 test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 test('side keys press cleanly without sticking in hover state on touch',async({page})=>{
  for(const model of ['520','800','920']){
   await page.addInitScript(model=>{localStorage.setItem('wp81.browser.ui',JSON.stringify({frame:true}));localStorage.setItem('wp81.phone.frame',JSON.stringify({model}))},model);
   await boot(page);await expect(screen(page)).toHaveAttribute('data-frame',model);await settled(page);
   const drawn=model==='800'?'up':'volume';
   await key(page,'Volume up').tap();
   await expect(bar(page)).toBeVisible();
   await expect.poll(async()=>(await moved(page,drawn)).e).toBe(model==='520'?-14:0);
   if(model==='800')await expect(page.locator('.phone-frame [data-key=up]+.lip')).toHaveCSS('opacity','0');
   await expect(page.locator('.phone-frame .near')).toHaveCount(0);
  }
 });
});
