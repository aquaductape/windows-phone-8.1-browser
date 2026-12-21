import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/resize-independent-bounds.json',import.meta.url)));
const previous={small:'medium',wide:'small',medium:'wide'};

async function prepare(page,size){
 await boot(page);
 const box=await page.locator('.native-start-phone').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.locator('.native-start')).toHaveAttribute('data-presented','true');await page.waitForTimeout(450);await page.mouse.up();await page.waitForTimeout(150);
 await page.evaluate(async size=>{
  const{startLayout,setStartLayout}=await import('/src/start-density.js'),{resizeTile}=await import('/src/start-layout.js'),{captureStartLayout}=await import('/src/start-edit-motion.js');
  const grid=document.querySelector('.native-start-grid');grid.getAnimations({subtree:true}).forEach(a=>a.cancel());
  const baseline=startLayout();let layout=baseline;
  for(const target of ['small','wide','medium']){if(target===size)break;layout=resizeTile(layout,'phone',target,baseline)}
  setStartLayout(layout);window.resizeProbe={grid,baseline,layout,captureStartLayout};
 },size);
 await expect(page.locator('.native-start-phone')).toHaveClass(new RegExp(`native-start-size-${previous[size]}`));
 await page.evaluate(async size=>{
  const{setStartLayout}=await import('/src/start-density.js'),{resizeTile}=await import('/src/start-layout.js'),state=window.resizeProbe;
  state.before=state.captureStartLayout(state.grid);setStartLayout(resizeTile(state.layout,'phone',size,state.baseline));
 },size);
 await expect(page.locator('.native-start-phone')).toHaveClass(new RegExp(`native-start-size-${size}`));
}
function faceBounds(image){
 const{width,channels,pixels}=image;let left=480,top=310,right=0,bottom=0;
 for(let y=50;y<310;y++)for(let x=0;x<480;x++){
  const i=(y*width+x)*channels;if(pixels[i]!==62||pixels[i+1]!==101||pixels[i+2]!==255)continue;
  left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
 }
 return[left,top,right-left,bottom-top];
}
for(const size of ['small','wide','medium'])test(`${size} replacement matches independent native face and handset pixels throughout its distinct curve`,async({page},info)=>{
 await prepare(page,size);
 const samples=source.samples.filter(s=>s.size===size),images=new Set([0,3,7,16]),results=[];
 for(const[index,sample]of samples.entries()){
  const time=sample.elapsedAfterReleaseMs-70;
  await page.evaluate(async({previous,time})=>{const{playStartResize}=await import('/src/start-edit-motion.js'),state=window.resizeProbe;state.player?.cancel();state.player=playStartResize(state.grid,'phone',previous,state.before,time)},{previous:previous[size],time});
  const box=await page.locator('.native-start-phone').boundingBox();
  for(const[i,key]of ['x','y','width','height'].entries())expect(Math.abs(box[key]-sample.faceOpaqueBounds[i]),`frame${sample.frame} face.${key}`).toBeLessThanOrEqual(2);
  if(!images.has(index))continue;
  const image=readScreenshot(await page.locator('.display').screenshot()),face=faceBounds(image),[x,y,w,h]=sample.phoneGlyphBounds;
  const ink=whiteInk(image,{x:x-4,y:y-4,width:w+8,height:h+8},230),glyph=[ink.left,ink.top,ink.right-ink.left,ink.bottom-ink.top];
  for(let i=0;i<4;i++){
   expect(Math.abs(face[i]-sample.faceOpaqueBounds[i]),`frame${sample.frame} opaque face[${i}]`).toBeLessThanOrEqual(2);
   expect(Math.abs(glyph[i]-sample.phoneGlyphBounds[i]),`frame${sample.frame} handset[${i}]`).toBeLessThanOrEqual(2);
  }
  results.push({frame:sample.frame,time,face,glyph,sourceFace:sample.faceOpaqueBounds,sourceGlyph:sample.phoneGlyphBounds});
 }
 await page.evaluate(()=>window.resizeProbe.player.cancel());
 await expect(page.locator('.native-start-phone')).toHaveCSS('transform-origin',`${size==='wide'?216:size==='small'?49.5:105}px ${size==='small'?49.5:105}px`);
 await info.attach('independent-native-resize-pixels',{body:JSON.stringify({recording:source.recordingId,size,results}),contentType:'application/json'});
});
