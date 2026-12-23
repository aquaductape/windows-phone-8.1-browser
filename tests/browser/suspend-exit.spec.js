import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
import {readScreenshot} from './png-ink.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/theme-resume-audit/suspend-exit-source.json',import.meta.url)));
function photoComponent(image,gray){
 const width=195,height=200,mask=new Uint8Array(width*height);let best;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const p=((y+550)*image.width+x)*image.channels;
  if(image.pixels[p]===gray&&image.pixels[p+1]===gray&&image.pixels[p+2]===gray)mask[y*width+x]=1;
 }
 for(let seed=0;seed<mask.length;seed++){
  if(!mask[seed])continue;
  const queue=[seed];mask[seed]=0;let left=width,top=height,right=0,bottom=0;
  for(let n=0;n<queue.length;n++){
   const at=queue[n],x=at%width,y=Math.floor(at/width);
   left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
   for(const next of [x?at-1:-1,x+1<width?at+1:-1,y?at-width:-1,y+1<height?at+width:-1])if(next>=0&&mask[next]){mask[next]=0;queue.push(next)}
  }
  if(!best||queue.length>best.count)best={count:queue.length,bounds:[left,top+550,right-left,bottom-top]};
 }
 return best;
}

test('the Start button suspends Theme header and photo as one native page plane',async({page})=>{
 for(const step of [6,10]){
  await boot(page,'/?inspect=settings&view=theme');
  if(step===10)await page.evaluate(async()=>{const{setBackground}=await import('/src/phone-preferences.js');setBackground('light')});
  for(const sample of source.observations.filter(x=>x.step===step&&x.headerPredictedPhotoQuad)){
   await page.evaluate(async time=>{window.suspendProbe?.();const{playSuspendExit}=await import('/src/suspend-motion.js');window.suspendProbe=playSuspendExit(document,{frame:time})},sample.afterUpMs);
   const image=readScreenshot(await page.locator('.display').screenshot()),gray=sample.photo.gray;
   const component=photoComponent(image,gray);expect(component.count).toBeGreaterThan(20000);
   const actual=component.bounds;
   sample.photo.bounds.forEach((expected,i)=>expect(Math.abs(actual[i]-expected),`native${sample.frame} photo bound${i}`).toBeLessThanOrEqual(2));
  }
  await page.evaluate(()=>window.suspendProbe?.());
 }
});
