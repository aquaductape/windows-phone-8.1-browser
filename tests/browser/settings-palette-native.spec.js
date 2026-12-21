import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
import {readScreenshot} from './png-ink.js';

const native=JSON.parse(readFileSync(new URL('../fixtures/settings-palette-native.json',import.meta.url)));
const tray=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-palette-audit/independent-tray.json',import.meta.url)));
const dialog=page=>page.getByRole('dialog',{name:'ACCENTS',exact:true});
function colorBounds(image,color,band){
 const {width,height,channels,pixels}=image,top=band*144,bottom=Math.min(height,top+144),mask=new Uint8Array(width*(bottom-top));
 for(let y=top;y<bottom;y++)for(let x=0;x<width;x++){
  const p=(y*width+x)*channels;if(color.every((c,i)=>pixels[p+i]===c))mask[(y-top)*width+x]=1;
 }
 let best;
 for(let p=0;p<mask.length;p++)if(mask[p]){
  const queue=[p];mask[p]=0;let count=0,left=width,right=0,low=height,high=0;
  for(let head=0;head<queue.length;head++){
   const pos=queue[head],x=pos%width,y=Math.floor(pos/width)+top;
   count++;left=Math.min(left,x);right=Math.max(right,x+1);low=Math.min(low,y);high=Math.max(high,y+1);
   for(const next of [pos-width,pos+width,x?pos-1:-1,x+1<width?pos+1:-1])if(next>=0&&next<mask.length&&mask[next]){mask[next]=0;queue.push(next)}
  }
  if(!best||count>best.count)best={count,bounds:[left,low,right-left,high-low]};
 }
 return best?.bounds;
}
const colorFor=sample=>sample.band===5?[31,31,31]:sample.band===3?[130,90,44]:sample.band===4?[135,121,78]:sample.band===2?[229,20,0]:[0,171,169];

for(const phase of ['entry','exit'])test(`native palette ${phase} retains measured split-swatch bounds and tray background`,async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');await page.locator('.setting-choice').nth(1).click();await expect(dialog(page)).toHaveAttribute('data-palette-phase','open');
 if(phase==='exit'){
  await dialog(page).getByRole('button',{name:'crimson',exact:true}).click();await expect(dialog(page)).toHaveCount(0);
  await page.locator('.setting-choice').nth(1).click();await expect(dialog(page)).toHaveAttribute('data-palette-phase','open');
 }
 const samples=native.samples.filter(sample=>sample.phase===phase),frames=[...new Set([...samples.map(sample=>sample.frame),...(phase==='entry'?[1292,1294]:[1707])])];
 for(const frame of frames){
  const rows=samples.filter(sample=>sample.frame===frame),sourceTray=tray.samples.find(sample=>sample.frameIndex===frame);
  await page.evaluate(async options=>{
   window.paletteProbe?.();const {playSettingsPalette}=await import('/src/settings-palette-motion.js');
   window.paletteProbe=playSettingsPalette(document.querySelector('.route-session[data-active="true"] .setting-accents[role="dialog"]'),options);
  },{closing:phase==='exit',frame:rows[0]?.time??sourceTray.elapsedAfterContactReleaseMs});
  const png=await page.locator('.display').screenshot();const image=readScreenshot(png);
  if(sourceTray)tray.centerX240ProbeY.forEach((y,index)=>{
   const offset=(y*image.width+240)*image.channels;
   // A subpixel projection edge at the screen clip can partially cover row0.
   for(let channel=0;channel<3;channel++)expect(Math.abs(image.pixels[offset+channel]-sourceTray.centerX240ProbeValues[index]),`native${frame} tray y${y}`).toBeLessThanOrEqual(y===0?8:1);
  });
  for(const sample of rows){
   const actual=colorBounds(image,colorFor(sample),sample.band);expect(actual,`Original native frame${frame} band${sample.band}`).toBeTruthy();
   actual.forEach((value,i)=>expect(Math.abs(value-sample.nativePixelBounds[i]),`native${frame} band${sample.band} bound${i}`).toBeLessThanOrEqual(3));
  }
  await page.screenshot({path:test.info().outputPath(`palette-${frame}.png`)});
 }
 await page.evaluate(()=>window.paletteProbe?.());
 await expect(page.locator('.setting-palette-band')).toHaveCount(0);
});
