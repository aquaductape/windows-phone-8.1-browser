import {test,expect,boot,settled} from './phone.js';

test.use({viewport:{width:412,height:860},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'});

async function finger(page){
 const client=await page.context().newCDPSession(page);let x,y;
 const send=type=>client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
 return {
  async down(...at){[x,y]=at;await send('touchStart')},
  async to(nx,ny,steps=8,wait=16){const from=[x,y];for(let i=1;i<=steps;i++){x=from[0]+(nx-from[0])*i/steps;y=from[1]+(ny-from[1])*i/steps;await page.waitForTimeout(wait);await send('touchMove')}},
  up:()=>send('touchEnd')
 };
}
// How far an element's content is drawn from where its scroll position puts it.
const stretch=(page,selector)=>page.locator(selector).evaluate(el=>{const m=new DOMMatrix(getComputedStyle(el).transform);return m.f+(parseFloat(getComputedStyle(el).translate.split(' ')[1])||0)});
const scroll=(page,selector)=>page.locator(selector).evaluate(el=>el.scrollTop);
const start='.home-pane-start',startBody='.home-pane-start > :first-child';

test('Start stretches at its top, springs back and leaves the held tile alone',async({page})=>{
 await boot(page);const touch=await finger(page);
 await touch.down(110,250);await touch.to(112,430);
 expect(await stretch(page,startBody)).toBeGreaterThan(30);expect(await scroll(page,start)).toBe(0);
 await expect(page.locator('.native-start [data-tile-contact]')).toHaveCount(0);
 await touch.up();
 await expect.poll(()=>stretch(page,startBody)).toBe(0);
 await expect(page.locator('.route-session[data-active=true]')).toHaveCount(0);
 await expect(page.locator('.native-start')).not.toHaveAttribute('data-editing','true');
});

test('pulling back from a stretch scrolls on, and an ordinary swipe still scrolls without stretching',async({page})=>{
 await boot(page);const touch=await finger(page);
 await touch.down(200,300);await touch.to(200,360);await touch.to(200,265);
 expect(await stretch(page,startBody)).toBe(0);expect(await scroll(page,start)).toBeGreaterThan(20);await touch.up();
 const before=await scroll(page,start);
 await touch.down(200,500);await touch.to(200,455);
 expect(await stretch(page,startBody)).toBe(0);expect(await scroll(page,start)).toBeGreaterThan(before+10);await touch.up();
});

test('a scroll that runs into the end stretches there',async({page})=>{
 await boot(page);const touch=await finger(page);
 await page.locator(start).evaluate(el=>{el.scrollTop=el.scrollHeight-el.clientHeight-60});
 await touch.down(200,600);await touch.to(200,250,14);
 expect(await stretch(page,startBody)).toBeLessThan(-15);await touch.up();
 await expect.poll(()=>stretch(page,startBody)).toBe(0);
});

test('a glide that reaches the end bounces',async({page})=>{
 await boot(page);const touch=await finger(page);
 await page.locator(start).evaluate(el=>{el.scrollTop=420;window.most=0;(function look(){const s=el.firstElementChild;most=Math.max(most,parseFloat(getComputedStyle(s).translate.split(' ')[1])||0);requestAnimationFrame(look)})()});
 await touch.down(200,250);await touch.to(200,420,5,10);await touch.up();
 await expect.poll(()=>scroll(page,start)).toBe(0);
 await expect.poll(()=>page.evaluate(()=>window.most)).toBeGreaterThan(5);
 await expect.poll(()=>stretch(page,startBody)).toBe(0);
});

test('a sideways swipe from the top still opens the App list, which stretches too',async({page})=>{
 await boot(page);const touch=await finger(page),list=page.locator('.home-pane-apps');
 await touch.down(330,400);await touch.to(120,412);expect(await stretch(page,startBody)).toBe(0);await touch.up();
 await expect(list).toHaveAttribute('aria-hidden','false');await settled(page);await page.waitForTimeout(900);
 await touch.down(200,300);await touch.to(200,440);
 expect(await stretch(page,'.native-app-column')).toBeGreaterThan(30);await touch.up();
 await expect.poll(()=>stretch(page,'.native-app-column')).toBe(0);
 await expect(page.locator('.native-app-context')).toHaveCount(0);
});

test('Settings stretches at the end of its list and still opens a row',async({page})=>{
 await boot(page,'/?inspect=settings&view=settings');const touch=await finger(page),scroller='.native-settings-scroll',body='.native-settings-body';
 await touch.down(200,300);await touch.to(200,450);expect(await stretch(page,body)).toBeGreaterThan(30);
 await touch.up();await expect.poll(()=>stretch(page,body)).toBe(0);
 await page.locator(scroller).evaluate(el=>{el.scrollTop=el.scrollHeight});
 await touch.down(200,600);await touch.to(200,450);expect(await stretch(page,body)).toBeLessThan(-30);
 await touch.up();await expect.poll(()=>stretch(page,body)).toBe(0);
 await page.waitForTimeout(400);await page.locator('.settings-native-list button').last().tap();
 await expect(page.getByRole('heading',{name:'browser',exact:true})).toBeVisible();
});

test('a page that fits the screen stays put, title and app bar included',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'All apps',exact:true}).tap();await settled(page);await page.waitForTimeout(700);
 await page.locator('.native-app-column').getByRole('button',{name:'Phone',exact:true}).tap();
 const app=page.locator('.route-session[data-active=true] .native-phone');await expect(app).toBeVisible();await settled(page);await page.waitForTimeout(700);
 const top=()=>app.evaluate(el=>el.getBoundingClientRect().top),rest=await top(),touch=await finger(page);
 await touch.down(200,380);await touch.to(200,540);expect(await top()).toBe(rest);await touch.up();
});
