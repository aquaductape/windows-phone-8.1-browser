import {test,expect,boot,navigationButton,apps,launch,settled} from './phone.js';
import {readScreenshot} from './png-ink.js';

test('Calculator Back restores the original AppList scroll indicator through both recorded rest checkpoints',async({page})=>{
 await page.clock.install();await boot(page);await apps(page);await launch(page,'Calculator','.utility-calculator');
 await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await navigationButton(page,'Back').click();await page.clock.runFor(750);
 const indicator=page.locator('.native-app-scroll-indicator');
 //828 f2566(+748.32ms)/f2608(+1040.02ms),965 f2339(+749.65ms):
 //original native gray102 rectangle x475,y32,width3,height195.
 for(const elapsed of [750,1040]){
  if(elapsed>750)await page.clock.runFor(elapsed-750);
  const box=await indicator.boundingBox();
  for(const[key,value]of Object.entries({x:475,y:32,width:3,height:195}))expect(Math.abs(box[key]-value),`native indicator ${key} at${elapsed}ms`).toBeLessThanOrEqual(1);
  await expect(indicator).toHaveCSS('opacity','1');
  const image=readScreenshot(await page.locator('.display').screenshot());let matched=0;
  for(let y=32;y<227;y++)for(let x=475;x<478;x++){const p=(y*image.width+x)*image.channels;if(image.pixels[p]===102&&image.pixels[p+1]===102&&image.pixels[p+2]===102)matched++}
  expect(matched).toBe(585);
 }
 await navigationButton(page,'Start').click();await page.clock.runFor(1200);await settled(page);
 await expect(indicator).toHaveCSS('opacity','0');
 await page.clock.runFor(1500);await expect(indicator).toHaveCSS('opacity','0');
});
