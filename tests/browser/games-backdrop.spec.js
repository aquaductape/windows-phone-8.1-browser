import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
import {readScreenshot} from './png-ink.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-backdrop-audit/games-back-circle.json',import.meta.url)));
test('Games Back exposes the original faint Apps search arc and restores its existing inert pane',async({page},info)=>{
 await boot(page);
 const before=await page.locator('.home-pane-apps').evaluate(p=>{p.scrollTop=800;return{scroll:p.scrollTop,left:p.style.left,transform:p.style.transform,opacity:p.style.opacity}});
 for(const sample of source.samples){
  await page.evaluate(async time=>{
   window.gamesBackdrop?.();const{playStartBackdrop}=await import('/src/start-backdrop.js');
   window.gamesBackdrop=playStartBackdrop(document,{mode:'games-back',frame:time});
   // Isolate the exposed underlay: incoming Start occludes the rest in native.
   document.querySelector('.home-pane-start').style.visibility='hidden';
  },sample.afterUpMs-source.incomingEpochAfterUpMs);
  const image=readScreenshot(await page.locator('.display').screenshot()),found=[];let max=0;
  for(let y=33;y<180;y++)for(let x=458;x<480;x++){
   const at=(y*image.width+x)*image.channels,[r,g,b]=image.pixels.subarray(at,at+3);
   if(Math.max(r,g,b)-Math.min(r,g,b)>2)continue;max=Math.max(max,r);
   if(Math.min(r,g,b)>8)found.push([x,y]);
  }
  if(sample.bounds){
   expect(found.length,`native${sample.frameIndex} arc exists`).toBeGreaterThan(50);
   const xs=found.map(p=>p[0]),ys=found.map(p=>p[1]),actual=[Math.min(...xs),Math.min(...ys),Math.max(...xs)+1,Math.max(...ys)+1];
   actual.forEach((v,i)=>expect(Math.abs(v-sample.bounds[i]),`native${sample.frameIndex} arc bound${i}`).toBeLessThanOrEqual(2));
   expect(Math.abs(max-sample.maxGray),`native${sample.frameIndex} original faint intensity`).toBeLessThanOrEqual(3);
  }else expect(found.length,`native${sample.frameIndex} no exposed arc`).toBe(0);
  await info.attach(`native-${sample.frameIndex}-arc`,{body:JSON.stringify({pixels:found.length,max}),contentType:'application/json'});
 }
 await page.evaluate(()=>{window.gamesBackdrop();document.querySelector('.home-pane-start').style.visibility=''});
 expect(await page.locator('.home-pane-apps').evaluate(p=>({scroll:p.scrollTop,left:p.style.left,transform:p.style.transform,opacity:p.style.opacity}))).toEqual(before);
 await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','true');
 expect(await page.locator('.home-pane-apps').evaluate(p=>p.inert)).toBe(true);
});
