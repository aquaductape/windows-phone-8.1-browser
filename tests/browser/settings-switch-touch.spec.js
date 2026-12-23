import {test,expect,boot,navigationButton,settled} from './phone.js';

test.use({hasTouch:true,isMobile:true});

// Toggling can replace the switch element, so the browser's click after a tap lands on a new one.
test('a finger tap toggles Settings switches once, and a drag still sets them',async({page})=>{
 await boot(page);
 await page.getByRole('button',{name:'Open action center',exact:true}).tap();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).tap();await settled(page);
 for(const [row,name] of [['start+theme','Show more Tiles'],['ringtones+sounds','Vibrate']]){
  await page.locator('.settings-native-list>button').filter({hasText:row}).tap();await settled(page);
  const control=page.getByRole('switch',{name,exact:true});
  await control.scrollIntoViewIfNeeded();
  let state=await control.getAttribute('aria-checked');
  for(let i=0;i<4;i++){
   await control.tap();await page.waitForTimeout(120);
   state=state==='true'?'false':'true';
   await expect(control,`${name} tap ${i+1}`).toHaveAttribute('aria-checked',state,{timeout:500});
  }
  const box=await control.boundingBox(),client=await page.context().newCDPSession(page),y=box.y+box.height/2;
  const on=state==='true',from=box.x+box.width*(on?.85:.15),to=box.x+box.width*(on?.1:.9);
  const touch=(type,x)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y}]});
  await touch('touchStart',from);
  for(let i=1;i<=8;i++)await touch('touchMove',from+(to-from)*i/8);
  // Lift at rest: Chromium can drop the first tap after a touch fling.
  await page.waitForTimeout(150);await touch('touchMove',to);await touch('touchEnd');await page.waitForTimeout(250);
  await expect(control,`${name} drag`).toHaveAttribute('aria-checked',on?'false':'true');
  await navigationButton(page,'Back').tap();await settled(page);
 }
});
