import {readFileSync} from 'node:fs';
import {test,expect,boot,settled} from './phone.js';
import {readScreenshot} from './png-ink.js';

const native=JSON.parse(readFileSync(new URL('../fixtures/native-phone-command.json',import.meta.url)));
test('Phone contacts command preserves the original native handset-and-book white core',async({page},info)=>{
 await boot(page);await page.getByRole('button',{name:'Phone',exact:true}).click();await expect(page.locator('.native-phone')).toBeVisible();await settled(page);
 await expect(page.locator('.native-phone>footer')).toHaveCSS('transform','none');
 const png=await page.locator('.display').screenshot(),image=readScreenshot(png),[left,top,width,height]=native.region;
 let xor=0,unexpectedInterior=0,actualCount=0;const mismatches=[];
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const index=((top+y)*image.width+left+x)*image.channels;
  const actual=Math.min(...image.pixels.subarray(index,index+3))>=native.threshold,expected=native.rows[y][x]==='1';
  if(actual)actualCount++;if(actual===expected)continue;
  xor++;mismatches.push([x,y]);
  // Only threshold/raster-edge rounding may differ. A whole alternative icon
  // cannot pass by matching a total pixel count or shifting its whole mask.
  let edge=false;
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   const row=native.rows[y+dy];if(row?.[x+dx]!==undefined&&(row[x+dx]==='1')!==expected)edge=true;
  }
  if(!edge)unexpectedInterior++;
 }
 expect(unexpectedInterior,'native1139 mismatches beyond the one-pixel mask edge').toBe(0);
 expect(xor,'native1139 original32x32 white-core XOR; permits only tiny threshold rounding').toBeLessThanOrEqual(4);
 await info.attach('native-Phone-contacts-core',{body:JSON.stringify({frame:native.frameIndex,sourcePts:native.sourcePts,pixelSha256:native.pixelSha256,expectedCount:native.whiteCoreCount,actualCount,xor,unexpectedInterior,mismatches}),contentType:'application/json'});
});
