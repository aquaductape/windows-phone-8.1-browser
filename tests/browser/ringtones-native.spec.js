import {test,expect,boot} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

test('settled Ringtones controls and caption retain native1369 geometry',async({page},testInfo)=>{
 await boot(page,'/?inspect=settings&view=ringtones');
 await expect(page.locator('.native-setting-ringtones')).toBeVisible();await page.waitForTimeout(600);
 const choices=page.locator('.native-setting-ringtones .setting-choice');
 for(const[i,y]of[[0,342],[1,546]]){
  const r=await choices.nth(i).boundingBox();for(const[k,v]of Object.entries({x:24,y,width:432,height:48}))expect(Math.abs(r[k]-v),`native1369 choice${i} ${k}`).toBeLessThanOrEqual(.1);
 }
 const frames=page.locator('.native-setting-ringtones .setting-check>i');
 for(const[i,y]of[[0,687],[1,759]]){
  const r=await frames.nth(i).boundingBox();for(const[k,v]of Object.entries({x:24,y,width:32,height:32}))expect(Math.abs(r[k]-v),`native1369 checkbox${i} ${k}`).toBeLessThanOrEqual(.1);
 }
 const image=readScreenshot(await page.locator('.display').screenshot({path:testInfo.outputPath('native-1369-ringtones.png')}));
 // Literal original pixels from6c's BEFORE step4. Post3 still contains a
 // six-pixel perspective residual and is deliberately not a settled baseline.
 const caption=whiteInk(image,{x:20,y:645,width:175,height:30},120);
 for(const[k,v]of Object.entries({left:24,top:651,right:164,bottom:670}))expect(Math.abs(caption[k]-v),`native1369 caption ${k}`).toBeLessThanOrEqual(1);
 const link=whiteInk(image,{x:20,y:425,width:300,height:38},120);
 for(const[k,v]of Object.entries({left:24,top:435,right:256,bottom:455}))expect(Math.abs(link[k]-v),`native1369 link ${k}`).toBeLessThanOrEqual(1);
 const tick=whiteInk(image,{x:27,y:690,width:26,height:26},120);
 for(const[k,v]of Object.entries({left:29,top:694,right:52,bottom:713}))expect(Math.abs(tick[k]-v),`native1369 tick ${k}`).toBeLessThanOrEqual(1);
 for(const[region,bounds,label]of[[{x:66,y:685,width:150,height:45},{left:68,top:696,right:160,bottom:717},'Key press'],[{x:30,y:350,width:100,height:30},{left:35,top:356,right:82,bottom:374},'Pure'],[{x:30,y:554,width:300,height:35},{left:35,top:559,right:246,bottom:578},'Windows reminder'],[{x:20,y:228,width:100,height:38},{left:24,top:236,right:62,bottom:259},'On']]){
  const actual=whiteInk(image,region,120);for(const[k,v]of Object.entries(bounds))expect(Math.abs(actual[k]-v),`native1369 ${label} ${k}`).toBeLessThanOrEqual(1);
 }
});
