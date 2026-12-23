import {test,expect,boot,apps,settled,navigationButton} from './phone.js';

// Messaging on the emulator: 1ea81d5d, 144d54f9 and 0a9e97da. The bar follows the finger from the ellipsis or a blank
// part, 30 px or more finishes the move on release, less springs back, and a command never drags the bar.
const open={Alarms:99,Calendar:327,Messaging:327,Music:192,Office:102,OneNote:192,People:328,Phone:327};
for(const [name,full] of Object.entries(open))test(`${name} app bar can be dragged open and shut`,async({page})=>{
 await boot(page);
 if(name==='Phone')await page.getByRole('button',{name,exact:true}).first().click();
 else{await apps(page);await settled(page);await page.locator('.native-app-column').getByRole('button',{name,exact:true}).click()}
 const more=page.locator('[aria-label^=More]:visible').last(),bar=more.locator('xpath=..');
 await expect(more).toBeVisible();await settled(page);await page.waitForTimeout(900);
 const height=async()=>(await bar.boundingBox()).height;
 const near=async(value,label)=>expect.poll(async()=>Math.abs(await height()-value),{message:label}).toBeLessThan(2);
 const drag=async(distance,{blank}={})=>{
  const at=await more.boundingBox(),x=blank?12:at.x+at.width/2,y=at.y+Math.min(20,at.height/2);
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+distance,{steps:Math.ceil(Math.abs(distance)/6)});
 };
 await near(72,'at rest');
 await drag(-40);expect(await height(),'follows the finger').toBeGreaterThan(80);await page.mouse.up();await near(72,'a short pull springs back');
 await drag(-100);await page.mouse.up();await near(full,'a longer pull opens the bar');
 await drag(40);expect(await height(),'follows the finger down').toBeLessThan(full-5);await page.mouse.up();await near(full,'a short push springs back');
 await drag(90);await page.mouse.up();await near(72,'a longer push closes the bar');
 await drag(-100,{blank:true});await page.mouse.up();await near(full,'the blank part drags too');
 await more.click();await near(72,'a tap still closes the bar');
});

test('dragging from a command leaves the bar alone, and a new message shows only its labels',async({page})=>{
 await boot(page);await apps(page);await settled(page);
 await page.locator('.native-app-column').getByRole('button',{name:'Messaging',exact:true}).click();
 const bar=page.locator('.message-bar'),plus=page.getByRole('button',{name:'new',exact:true});
 await expect(plus).toBeVisible();await settled(page);await page.waitForTimeout(700);
 const at=await plus.boundingBox();
 await page.mouse.move(at.x+20,at.y+20);await page.mouse.down();await page.mouse.move(at.x+20,at.y-120,{steps:12});
 expect((await bar.boundingBox()).height).toBe(72);await page.mouse.up();
 await plus.click();await settled(page);await page.waitForTimeout(700);
 await page.locator('.message-more').click();
 await expect.poll(async()=>Math.round((await bar.boundingBox()).height)).toBe(102);
});

// Office 6783d8f0 and Calendar 0a9e97da: Back drops the bar while the page turns; Office's rows follow its title in turn.
for(const name of ['Office','Calendar'])test(`Back turns ${name} away before the app list returns`,async({page})=>{
 await boot(page);await apps(page);await settled(page);
 await page.locator('.native-app-column').getByRole('button',{name,exact:true}).click();
 await expect(page.locator(`.native-${name.toLowerCase()}`)).toBeVisible();await settled(page);await page.waitForTimeout(900);
 await page.evaluate(name=>{
  window.exit=[];const root=document.querySelector(`.native-${name.toLowerCase()}`),bar=root.querySelector('.app-bar');
  const planes=name==='Office'?['.office-background','.office-pane[aria-hidden=false] .office-document:last-of-type']:['.calendar-projection'];
  const sample=()=>{if(!root.isConnected||root.getClientRects().length===0)return;
   exit.push([...planes.map(s=>getComputedStyle(root.querySelector(s)).transform.startsWith('matrix3d')),getComputedStyle(bar).translate!=='none'&&getComputedStyle(bar).translate!=='0px']);requestAnimationFrame(sample)};
  sample();
 },name);
 await navigationButton(page,'Back').click();await settled(page);
 const frames=await page.evaluate(()=>exit),first=i=>frames.findIndex(frame=>frame[i]);
 expect(first(0),'the page turns').toBeGreaterThanOrEqual(0);
 expect(first(frames[0].length-1),'the bar drops').toBeGreaterThanOrEqual(0);
 if(name==='Office')expect(first(1),'rows follow the title').toBeGreaterThan(first(0));
 await expect(page.locator('.home-session')).toBeVisible();
});
