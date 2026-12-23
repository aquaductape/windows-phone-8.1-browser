import {test,expect,boot,apps,settled} from './phone.js';

// A Lumia 735's own screenshots (Notebookcheck, 720 px wide): the #1f1f1f app bar has no border; the navigation bar opens
// with a hairline of the same grey, then is black.
const bars=[['Calendar','.calendar-footer'],['Alarms','.native-alarms .app-bar'],['Messaging','.message-bar'],['People','.people-bottom-bar'],['Music','.music-native-bar']];
for(const [name,selector] of bars)test(`${name} app bar meets the black navigation bar without a border`,async({page},info)=>{
 await boot(page);await apps(page);await settled(page);
 await page.locator('.native-app-column').getByRole('button',{name,exact:true}).click();
 const bar=page.locator(selector).first();await expect(bar).toBeVisible();await settled(page);
 const line=async state=>{
  await page.waitForTimeout(700);
  const box=await bar.boundingBox(),buttons=await page.locator('.navigation-bar').boundingBox();
  expect(Math.abs(box.y+box.height-buttons.y)).toBeLessThan(1);
  const shot=await page.screenshot({path:info.outputPath(`${state}.png`)});
  // Read the column of pixels around the bar's bottom edge, clear of every icon.
  const reds=await page.evaluate(async([src,x,y])=>{
   const image=new Image();image.src=src;await image.decode();
   const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
   const context=canvas.getContext('2d');context.drawImage(image,0,0);
   return Array.from({length:7},(_,i)=>context.getImageData(x,y+i-4,1,1).data[0]);
  },['data:image/png;base64,'+shot.toString('base64'),Math.round(box.x+8),Math.round(buttons.y)]);
  // People's bar is black, the others' grey; either way its colour runs unbroken to the hairline.
  const own=name==='People'?0:0x1f;
  for(const red of reds.slice(0,4))expect(Math.abs(red-own),`${state} edge pixels ${reds}`).toBeLessThan(4);
  expect(reds[4],`${state} hairline ${reds}`).toBe(0x1f);
  expect(reds.slice(5),`${state} navigation bar pixels ${reds}`).toEqual([0,0]);
 };
 await line('collapsed');
 await bar.locator('.ellipsis,[aria-label*="ore"]').first().click();
 await line('expanded');
});
