import {test,expect,boot,apps,settled} from './phone.js';

test.use({viewport:{width:412,height:705},hasTouch:true,isMobile:true});

// A finger is first captured by the control under it, so a swipe that starts on a button must survive the hand-over.
async function swipe(page,target,dx,dy=0){
 const box=await target.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2,client=await page.context().newCDPSession(page);
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
 for(let i=1;i<=12;i++){await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/12,y:y+dy*i/12}]});await page.waitForTimeout(16)}
 await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(900);
}
async function open(page,name){
 await boot(page,'/?empty=1');await apps(page);await settled(page);
 await page.locator('.native-app-column').getByRole('button',{name,exact:true}).tap();await settled(page);await page.waitForTimeout(1200);
}

test('Xbox Music swipes between its pages and scrolls the store by finger',async({page})=>{
 await open(page,'Music');
 const active=page.locator('.music-panel[aria-hidden=false]');
 await expect(active.locator('h2')).toHaveText('collection');
 await swipe(page,active.getByRole('button',{name:'songs',exact:true}),-150);
 await expect(active.locator('h2')).toHaveText('get music');
 await swipe(page,active.getByRole('button',{name:'How to add music',exact:true}),0,-120);
 expect(await active.locator('.music-get-scroll').evaluate(el=>el.scrollTop)).toBeGreaterThan(20);
 await expect(active.locator('h2')).toHaveText('get music');
 await swipe(page,active.getByRole('button',{name:'Top music',exact:true}),150);
 await expect(active.locator('h2')).toHaveText('collection');
 // The swipe did not press the row it started on.
 await expect(page.locator('.music-detail')).toHaveCount(0);
});

test('People swipes between its pages when the finger lands on a button',async({page})=>{
 await open(page,'People');
 const pane=page.locator('.people-pane[aria-hidden=false]'),first=await pane.getAttribute('aria-label');
 await swipe(page,pane.getByRole('button').first(),-150);
 const second=await pane.getAttribute('aria-label');
 expect(second).not.toBe(first);
 await swipe(page,pane,150);
 expect(await pane.getAttribute('aria-label')).toBe(first);
});
