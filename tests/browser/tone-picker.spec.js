import {test,expect,boot,apps,navigationButton,settled} from './phone.js';

async function openSounds(page){
 await boot(page);await apps(page);await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.locator('.settings-native-list>button').filter({hasText:'ringtones+sounds'}).click();
 const root=page.locator('.native-setting-ringtones');await expect(root).toBeVisible();await settled(page);return root;
}

test('f0f85e54: both sound fields tilt on hold, and Back closes each picker without applying a preview',async({page})=>{
 const audioRequests=[];page.on('request',r=>{if(/\/native\/(?:alarms|alerts)\//.test(r.url()))audioRequests.push(r.url())});
 const root=await openSounds(page),cdp=await page.context().newCDPSession(page);
 const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
 const dialog=root.getByRole('dialog',{name:'CHOOSE AN ITEM'}),back=navigationButton(page,'Back');
 for(const [name,x,y,mx,my,wait] of [['Pure',45,366,51,365,350],['Windows reminder',42,569,47,570,420]]){
  const field=root.getByRole('button',{name,exact:true});
  await touch('touchStart',x,y);await page.waitForTimeout(wait);
  await expect(field).toHaveAttribute('data-contact-inside','');
  await expect(field).not.toHaveCSS('transform','none');await expect(field).toHaveCSS('background-color','rgb(62, 101, 255)');
  await touch('touchMove',mx,my);await page.waitForTimeout(210);await touch('touchEnd');
  await expect(dialog).toBeVisible();
  const preview=dialog.getByRole('button',{name:'Preview '+name});
  await preview.click();await expect(preview).toHaveAttribute('aria-pressed','true');await expect(dialog).toBeVisible();
  await preview.click();await expect(preview).toHaveAttribute('aria-pressed','false');
  await preview.click();await expect(preview).toHaveAttribute('aria-pressed','true');
  await expect(dialog.getByRole('button',{name,exact:true})).toHaveAttribute('aria-pressed','true');
  await back.click();await expect(dialog).toBeHidden();await expect(field).toBeVisible();
 }
 expect(audioRequests).toEqual([]);
});

test('selecting a sound updates its field and Settings summary; previews toggle visually without audio fetches',async({page})=>{
 const audioRequests=[];page.on('request',r=>{if(/\/native\/(?:alarms|alerts)\//.test(r.url()))audioRequests.push(r.url())});
 const root=await openSounds(page);const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
 await button(root,'Pure').click();const dialog=root.getByRole('dialog',{name:'CHOOSE AN ITEM'});
 await expect(dialog.locator('.tone-name')).toHaveCount(21);
 await button(dialog,'Silk').click();await expect(button(root,'Silk')).toBeVisible();
 await button(root,'Windows reminder').click();await expect(dialog.locator('.tone-name')).toHaveCount(12);
 const previewNone=button(dialog,'Preview none');
 await previewNone.click();await expect(dialog).toBeVisible();await expect(previewNone).toHaveAttribute('aria-pressed','false');
 const previewAlert=button(dialog,'Preview alert 1');
 await previewAlert.click();await expect(previewAlert).toHaveAttribute('aria-pressed','true');
 await button(dialog,'none').click();await expect(button(root,'none')).toBeVisible();
 expect(audioRequests).toEqual([]);
 // f0f85e54: releasing the 252 px drag coasts to the final 342 px scroll.
 const cdp=await page.context().newCDPSession(page),t0=performance.now(),epoch=Date.now();
 const input=(type,y,ms)=>cdp.send('Input.dispatchMouseEvent',{type,x:250,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:type==='mouseMoved'?0:1,timestamp:(epoch+ms)/1000});
 await input('mousePressed',696,0);
 for(let i=1;i<=16;i++){
  const ms=i*390/16;await page.waitForTimeout(Math.max(0,t0+ms-performance.now()));await input('mouseMoved',Math.round(696-252*i/16),ms);
 }
 await input('mouseReleased',444,392);
 await expect.poll(()=>button(root,'manage app sounds').boundingBox().then(r=>r&&Math.round(r.y))).toBe(645);
 const alerts=root.getByRole('checkbox',{name:'System alerts'});await expect(alerts).toBeChecked();await alerts.click();await expect(alerts).not.toBeChecked();
 await button(root,'manage app sounds').click();await expect(page.locator('.native-setting-notifications')).toBeVisible();
 await navigationButton(page,'Back').click();await expect(button(root,'manage app sounds')).toBeInViewport();await expect(alerts).not.toBeChecked();
 await navigationButton(page,'Back').click();
 await expect(page.locator('.settings-native-list>button').filter({hasText:'ringtones+sounds'})).toContainText('Silk');
});
