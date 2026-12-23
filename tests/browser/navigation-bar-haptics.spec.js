import {test,expect,boot,navigationButton,settled} from './phone.js';

test.use({hasTouch:true,isMobile:true});

test('pressing Back, Start or Search buzzes once on contact; screen controls stay silent',async({page})=>{
 await page.addInitScript(()=>{
  window.buzzes=[];
  Object.defineProperty(navigator,'vibrate',{value:length=>{window.buzzes.push(length);return true}});
 });
 const buzzes=()=>page.evaluate(()=>window.buzzes);
 await boot(page);
 await page.getByRole('button',{name:'All apps',exact:true}).tap();await settled(page);
 await page.locator('.native-app-column').getByRole('button',{name:'Settings',exact:true}).tap();
 await expect(page.locator('.settings-native-list')).toBeVisible();await settled(page);
 expect(await buzzes()).toEqual([]);

 // The buzz answers the press itself, before the finger lifts.
 const client=await page.context().newCDPSession(page),box=await navigationButton(page,'Back').boundingBox();
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
 await expect.poll(buzzes).toEqual([30]);
 await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await settled(page);
 await navigationButton(page,'Start').tap();await settled(page);
 await navigationButton(page,'Search').tap();await settled(page);
 expect(await buzzes()).toEqual([30,30,30]);
});

test('without vibration, each button tap toggles its hidden Safari switch once and acts once',async({page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'vibrate',{value:undefined});
  Object.defineProperty(HTMLInputElement.prototype,'switch',{value:true,configurable:true});
  window.ticks=[];window.addEventListener('change',event=>{if(event.target.closest('.navigation-bar'))window.ticks.push(event.target.closest('button').getAttribute('aria-label'))},true);
 });
 await boot(page);
 await page.getByRole('button',{name:'All apps',exact:true}).tap();await settled(page);
 await page.locator('.native-app-column').getByRole('button',{name:'Settings',exact:true}).tap();await settled(page);
 const list=page.locator('.settings-native-list');
 await list.getByRole('button').filter({hasText:'start+theme'}).tap();await settled(page);
 await expect(page.getByRole('switch',{name:'Show more Tiles',exact:true})).toBeVisible();
 // A doubled click would leave Settings altogether instead of returning to its list.
 await navigationButton(page,'Back').tap();await settled(page);
 await expect(list).toBeVisible();await page.waitForTimeout(600);await expect(list).toBeVisible();
 expect(await page.evaluate(()=>window.ticks)).toEqual(['Back']);
 await navigationButton(page,'Start').tap();await settled(page);
 await navigationButton(page,'Search').tap();await settled(page);
 expect(await page.evaluate(()=>window.ticks)).toEqual(['Back','Start','Search']);
});
