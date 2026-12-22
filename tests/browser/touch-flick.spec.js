import {test,expect,boot,apps,settled} from './phone.js';

test.use({viewport:{width:412,height:705},hasTouch:true,isMobile:true});

// A short, quick finger flick: 55 CSS px in about 60 ms, far below every screen's drag distance.
async function swipe(page,dx,{x=206,y=330,steps=4,pause=0}={}){
 const client=await page.context().newCDPSession(page);
 // Explicit event times keep the finger's speed the same on a busy computer.
 const start=Date.now()/1000,at=i=>start+i*(pause||16)/1000;
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',timestamp:at(0),touchPoints:[{x,y}]});
 for(let i=1;i<=steps;i++){
  if(pause)await page.waitForTimeout(pause);
  await client.send('Input.dispatchTouchEvent',{type:'touchMove',timestamp:at(i),touchPoints:[{x:x+dx*i/steps,y}]});
 }
 await client.send('Input.dispatchTouchEvent',{type:'touchEnd',timestamp:at(steps+.5),touchPoints:[]});await page.waitForTimeout(1000);
}
async function open(page,name){
 await boot(page);await apps(page);await settled(page);
 const app=name==='OneDrive'?'Photos':name;
 await page.locator('.native-app-column').getByRole('button',{name:app,exact:true}).tap();await settled(page);await page.waitForTimeout(1500);
 if(name==='OneDrive'){
  await page.locator('.photo-hub').getByRole('button',{name:'albums',exact:true}).tap();await page.waitForTimeout(1000);
  await page.locator('.photo-hub').getByRole('button',{name,exact:true}).tap();
  await expect(page.getByRole('alertdialog',{name:'Microsoft account required'})).toBeVisible();
  await page.getByRole('button',{name:'Back',exact:true}).last().tap();
  await expect(page.locator('.drive-files')).toHaveAttribute('data-pane','files');await page.waitForTimeout(1000);
 }
}

test('a short flick moves between Start and the App list, and a slow short drag returns',async({page})=>{
 await boot(page);
 const list=page.locator('.home-pane-apps');
 await swipe(page,-55,{steps:6,pause:120});await expect(list).toHaveAttribute('aria-hidden','true');
 await swipe(page,-55);await expect(list).toHaveAttribute('aria-hidden','false');
 await swipe(page,55);await expect(list).toHaveAttribute('aria-hidden','true');
 // Lifting before the pager has claimed the finger still counts, and presses no tile.
 await swipe(page,-30);await expect(list).toHaveAttribute('aria-hidden','false');
 await swipe(page,30);await expect(list).toHaveAttribute('aria-hidden','true');
 await expect(page.locator('.route-session[data-active=true]')).toHaveCount(0);
});

for(const [name,current] of [
 ['Music',page=>page.locator('.music-panel[aria-hidden=false] h2').innerText()],
 ['People',page=>page.locator('.people-pane[aria-hidden=false]').getAttribute('aria-label')],
 ['Photos',page=>page.locator('.photo-tabs [aria-current=page]').innerText()],
 ['OneDrive',page=>page.locator('.route-session[data-active=true] .drive-files').getAttribute('data-pane')],
 ['Phone',page=>page.locator('.native-phone').getAttribute('data-speed')],
 ['Calendar',page=>page.locator('.calendar-heading-item.selected').innerText()],
 ['Settings',page=>page.locator('.settings-native-pivots').innerText()],
 ['Games',page=>page.locator('.native-games').getAttribute('data-social')],
])test(`a short flick changes section in ${name}`,async({page})=>{
 await open(page,name);
 const before=await current(page);
 await swipe(page,-55);
 await expect.poll(()=>current(page)).not.toBe(before);
});
