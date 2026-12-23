import {test,expect,boot,navigationButton,settled} from './phone.js';

test.use({hasTouch:true,isMobile:true});

test('holding a phone button never opens the browser menu, and holding Back lists recent apps',async({page})=>{
 await boot(page);
 await page.getByRole('button',{name:'All apps',exact:true}).tap();await settled(page);
 await page.locator('.native-app-column').getByRole('button',{name:'Settings',exact:true}).tap();
 await expect(page.locator('.settings-native-list')).toBeVisible();await settled(page);
 const client=await page.context().newCDPSession(page);
 for(const name of ['Search','Start','Back']){
  const button=navigationButton(page,name),box=await button.boundingBox();
  // iPhones send no contextmenu event; Safari's own preview and text selection are turned off in CSS.
  await expect(button.locator('img')).toHaveCSS('user-select','none');
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
  // Android Chrome sends contextmenu to the glyph while the finger is still down, and opens its image menu unless the
  // event is cancelled. Desktop Chromium's emulated touch never sends it, so the test does.
  await page.waitForTimeout(500);
  expect(await button.locator('img').evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))),`${name} opens the menu`).toBe(false);
  if(name==='Back')await expect(page.locator('.native-task-switcher')).toBeVisible();
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  // The list stays after the finger lifts; the page behind it is inert.
  if(name==='Back'){await page.waitForTimeout(500);await expect(page.locator('.native-task-switcher')).toBeVisible()}
  else await settled(page);
 }
});
