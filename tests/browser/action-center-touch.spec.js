import {test,expect,boot,launch,settled} from './phone.js';

// Android and iOS open their own tray from the very top, so on phones the pull may start up to 96 native pixels down.
test.use({viewport:{width:480,height:853},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'});
const tray=page=>page.locator('.native-action-center');
async function finger(page){
 const client=await page.context().newCDPSession(page);let x,y;
 const send=type=>client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
 return {
  async down(...at){[x,y]=at;await send('touchStart')},
  async to(nx,ny,steps=10){const from=[x,y];for(let i=1;i<=steps;i++){x=from[0]+(nx-from[0])*i/steps;y=from[1]+(ny-from[1])*i/steps;await page.waitForTimeout(16);await send('touchMove')}},
  up:()=>send('touchEnd')
 };
}
const pane='.home-pane-start',scroll=page=>page.locator(pane).evaluate(el=>el.scrollTop);

test('a pull from below the status bar opens the tray over a tile and follows the finger',async({page})=>{
 await boot(page);const touch=await finger(page);
 await touch.down(120,80);await touch.to(120,330);
 await expect.poll(async()=>Math.abs((await tray(page).boundingBox()).height-322)).toBeLessThan(5);
 await expect(page.locator('.native-start-tile[data-contact=true]')).toHaveCount(0);
 await touch.to(120,600);await touch.up();
 await expect.poll(async()=>Math.round((await tray(page).boundingBox()).height)).toBe(800);
 await expect(page.locator('.home-session')).toBeVisible();
});

test('a scrolled Start stays put while the tray is pulled, and still scrolls up from there',async({page})=>{
 await boot(page);const touch=await finger(page);
 await page.locator(pane).evaluate(el=>{el.scrollTop=200});await settled(page);const before=await scroll(page);
 expect(before).toBeGreaterThan(100);
 await touch.down(240,70);await touch.to(240,10,6);await touch.up();
 await expect(tray(page)).toHaveAttribute('data-state','closed');
 await expect.poll(()=>scroll(page)).toBeGreaterThan(before);
 await page.waitForTimeout(800);const rest=await scroll(page);
 await touch.down(240,70);await touch.to(240,400);
 await expect(tray(page)).toHaveAttribute('data-state','open');expect(await scroll(page)).toBe(rest);
 await touch.up();
});

test('taps, sideways swipes, lower pulls and held presses near the top do not open the tray',async({page})=>{
 await boot(page);const touch=await finger(page),closed=()=>expect(tray(page)).toHaveAttribute('data-state','closed');
 await touch.down(240,120);await touch.to(240,300);await closed();await touch.up();await page.waitForTimeout(700);
 await touch.down(400,80);await touch.to(80,90);await closed();await touch.up();await settled(page);
 await expect(page.locator('.native-app-column')).toBeVisible();
 await touch.down(240,80);await page.waitForTimeout(500);await touch.to(240,260);await closed();await touch.up();
});

test('the pull works over a page title in an app',async({page})=>{
 await boot(page);await launch(page,'Office','.native-office');await settled(page);const touch=await finger(page);
 await touch.down(200,85);await touch.to(200,500);await touch.up();
 await expect.poll(async()=>Math.round((await tray(page).boundingBox()).height)).toBe(800);
});
