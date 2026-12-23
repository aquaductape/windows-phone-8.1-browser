import {test,expect,boot,navigationButton,launch} from './phone.js';
import {readScreenshot} from './png-ink.js';
import {replayPointerPath} from './replay-pointer-path.js';
import {readFileSync} from 'node:fs';

const [pan,reverse]=JSON.parse(readFileSync(new URL('../fixtures/games-pan.json',import.meta.url),'utf8'));

async function hold(page,x,y,moveX,moveY) {
 await page.mouse.move(x,y);await page.mouse.down();await page.waitForTimeout(160);
 await page.mouse.move(moveX,moveY);await page.waitForTimeout(100);
}

async function expectStoreBounds(page, expected) {
 const image=readScreenshot(await page.locator('.display').screenshot());
 const bounds=[480,800,0,0];
 for(let y=365;y<460;y++)for(let x=10;x<120;x++){
  const i=(y*image.width+x)*image.channels;
  if(image.pixels[i+1]-image.pixels[i]<=65)continue;
  bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
  bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
 }
 expected.forEach((value,i)=>expect(Math.abs(bounds[i]-value)).toBeLessThanOrEqual(2));
}

test('f46b7fb8 holds the Games store tile and Social row, and horizontal manipulation cancels the store press',async({page})=>{
 await boot(page);await launch(page,'Games','.native-games');
 const store=page.locator('.games-store'),hub=page.locator('.native-games');
 await expect(hub).toHaveAttribute('data-social','false');
 await expect.poll(async()=>Math.round((await store.boundingBox()).x)).toBe(24);
 await expectStoreBounds(page,[24,384,85,445]);
 await hold(page,46,411,53,413);await expect(store).not.toHaveCSS('transform','none');
 await expectStoreBounds(page,[34,385,91,444]);
 await expect(page.getByRole('alertdialog')).toHaveCount(0);await page.mouse.up();
 let dialog=page.getByRole('alertdialog');await expect(dialog).toContainText("Can't connect");
 await navigationButton(page,'Back').click();await expect(dialog).toHaveCount(0);
 await hold(page,46,411,53,413);await page.mouse.move(365,407,{steps:12});await page.mouse.up();
 const join=page.locator('.games-join');
 await expect(hub).toHaveAttribute('data-social','true');await expect.poll(async()=>Math.round((await join.boundingBox()).x)).toBe(24);
 await expect(dialog).toHaveCount(0);
 await hold(page,39,223,47,224);await expect(join).not.toHaveCSS('transform','none');
 await expect(page.locator('.games-profile')).toHaveCSS('transform','none');
 await page.mouse.up();await expect(dialog).toContainText('Microsoft account required');
 await expect(dialog.getByRole('button',{name:'sign in'})).toBeVisible();
 await dialog.getByRole('button',{name:'cancel'}).click();await expect(dialog).toHaveCount(0);
 await expect(hub).toHaveAttribute('data-social','true');
});

async function tracePan(page,points){
 await page.evaluate(()=>{
  const hub=document.querySelector('.native-games'),social=hub.querySelector('.games-join'),heading=hub.querySelector('h1');
  const samples=[];window.gameTrace=samples;hub.addEventListener('pointerdown',e=>{
   const start=e.timeStamp,frame=now=>{
    samples.push({t:now-start,x:social.getBoundingClientRect().x-24,title:heading.getBoundingClientRect().x-31});
    if(now-start<1650)requestAnimationFrame(frame);
   };requestAnimationFrame(frame);
  },{once:true});
 });
 await replayPointerPath(page,points);await page.waitForTimeout(575);
 return page.evaluate(()=>window.gameTrace);
}

test('Games preserves the held reversal origin and the measured release decay',async({page})=>{
 await boot(page);await launch(page,'Games','.native-games');
 const trace=await tracePan(page,pan.points),up=pan.points.at(-1)[0];
 const nearest=(rows,t)=>rows.reduce((a,b)=>Math.abs(a.t-t)<Math.abs(b.t-t)?a:b);
 // Native f46b7fb8: heading travels half the distance of the pane; once
 // released, the remaining distance decays exponentially (~100 ms constant).
 const held=nearest(trace,265);expect(Math.abs(held.title-held.x/2)).toBeLessThan(2);
 const a=nearest(trace,up+155),b=nearest(trace,up+310);
 expect((b.t-a.t)/Math.log(a.x/b.x)).toBeGreaterThan(80);
 expect((b.t-a.t)/Math.log(a.x/b.x)).toBeLessThan(120);
 const reversed=await tracePan(page,reverse.points);
 // Native c475661e, frames 647, 661, 676, 690, 705 and 716.
 for(const [t,x] of [[502,0],[600,80],[704,121],[801,73],[906,-3],[982,-37]]){
  const window=reversed.filter(s=>Math.abs(s.t-t)<22);
  expect(window.some(s=>Math.abs(s.x-x)<3),`held/release geometry around ${t} ms`).toBe(true);
 }
 await expect(page.locator('.native-games')).toHaveAttribute('data-social','true');
 await expect.poll(()=>page.locator('.games-join').evaluate(el=>Math.round(el.getBoundingClientRect().x))).toBe(24);
});
