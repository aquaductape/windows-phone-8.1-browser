import {readFileSync} from 'node:fs';
import {test,expect,boot,settled} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';
import {readScreenshot} from './png-ink.js';

const source=JSON.parse(readFileSync(new URL('../replay/fixtures/ba3f24e38cee4f8ea1fbb983f4a9a233.json',import.meta.url)));
const native=JSON.parse(readFileSync(new URL('../fixtures/native-theme-flick.json',import.meta.url)));
const affine=JSON.parse(readFileSync(new URL('../fixtures/native-theme-affine.json',import.meta.url)));
function blueBands(image){
 const runs=[];
 for(let y=300;y<800;y++){const at=(y*image.width+380)*image.channels,[r,g,b]=image.pixels.subarray(at,at+3);if(b>245&&r>50&&r<75&&g>90&&g<115){if(!runs.length||y>runs.at(-1).at(-1)+1)runs.push([y]);else runs.at(-1).push(y)}}
 return runs.filter(x=>x.length>7).slice(0,3).map(x=>[x[0],x.at(-1)+1]);
}
async function contact(page,index){const step=source.steps[index];await replayPointerPath(page,step.points.map(([x,y,t])=>[t,x,y]));await page.waitForTimeout(step.checkpoints.at(-1).videoTimeMs-step.endMs)}

test('literal fast BA26 Theme flick from top reaches the native toggle before its next recorded tap',async({page},info)=>{
 await boot(page,'/?inspect=settings&view=theme');await settled(page);
 await page.evaluate(async()=>{const{setMoreTiles}=await import('/src/start-density.js');setMoreTiles(true)});
 const scroll=page.locator('.native-setting-theme .native-settings-scroll'),toggle=page.getByRole('switch',{name:'Show more Tiles',exact:true});
 expect(await scroll.evaluate(el=>el.scrollTop)).toBe(0);
 await contact(page,25);
 expect(Math.abs(await scroll.evaluate(el=>el.scrollTop)-native.settledScroll)).toBeLessThanOrEqual(1);
 expect(Math.abs((await toggle.boundingBox()).y-native.settledToggleTop)).toBeLessThanOrEqual(2);
 await contact(page,26);await expect(toggle).toHaveAttribute('aria-checked','false');
 await info.attach('original-native-theme-coast',{body:JSON.stringify(native,null,2),contentType:'application/json'});
});

test('literal slower BA16/17 Theme drags consume20px and reach the original native intermediate and bottom rows',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');await settled(page);
 const scroll=page.locator('.native-setting-theme .native-settings-scroll'),toggle=page.getByRole('switch',{name:'Show more Tiles',exact:true});
 await contact(page,15);
 expect(Math.abs(await scroll.evaluate(el=>el.scrollTop)-native.slowStep16Scroll)).toBeLessThanOrEqual(1);
 // The native anchor is an integer painted border; CSS layout retains1/64px.
 expect(Math.abs(Math.round((await toggle.boundingBox()).y)-native.slowStep16ToggleTop)).toBeLessThanOrEqual(2);
 await contact(page,16);
 expect(Math.abs((await toggle.boundingBox()).y-native.slowStep17ToggleTop)).toBeLessThanOrEqual(3);
 await expect(toggle).toHaveAttribute('aria-checked','false');
});

test('frozen Theme overshoot preserves independent native toggle, preview and grip pixels at peak and tail',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');await settled(page);
 await page.evaluate(async()=>{const{setMoreTiles}=await import('/src/start-density.js');setMoreTiles(true);const scroll=document.querySelector('.native-setting-theme .native-settings-scroll');scroll.scrollTop=534});
 await page.locator('.setting-more-phone>img').evaluate(img=>img.decode());
 const base=blueBands(readScreenshot(await page.locator('.display').screenshot({path:test.info().outputPath('theme-native-rest.png')}))),rest=affine.independent.samples.find(x=>x.frame===6816);
 for(const frame of [6784,6800,6816]){
  const sample=affine.independent.samples.find(x=>x.frame===frame),time=sample.elapsedAfterReleaseMs-affine.originAfterUpMs;
  await page.evaluate(async ms=>{const{themeOvershootPose}=await import('/src/theme-scroll-motion.js'),scroll=document.querySelector('.native-setting-theme .native-settings-scroll'),surface=scroll.firstElementChild,[s,y]=themeOvershootPose(ms);surface.style.transformOrigin=`0 ${scroll.scrollTop}px`;surface.style.scale=`1 ${s}`;surface.style.translate=`0 ${y}px`},time);
  const image=readScreenshot(await page.locator('.display').screenshot()),bands=blueBands(image);let gripTop=800,gripBottom=0;
  for(let y=sample.previewGripOpaqueBounds[1]-4;y<sample.previewGripOpaqueBounds[1]+sample.previewGripOpaqueBounds[3]+4;y++)for(let x=185;x<295;x++){const p=(y*image.width+x)*image.channels,[r,g,b]=image.pixels.subarray(p,p+3);if(r>=124&&r<=130&&r===g&&g===b){gripTop=Math.min(gripTop,y);gripBottom=Math.max(gripBottom,y+1)}}
  for(const[i,pair]of sample.blueAtX380HalfOpenIntervals.entries())for(let j=0;j<2;j++){
   expect(Math.abs(bands[i][j]-pair[j]),`source${frame} band${i}.${j}`).toBeLessThanOrEqual(2);
   expect(Math.abs((bands[i][j]-base[i][j])-(pair[j]-rest.blueAtX380HalfOpenIntervals[i][j])),`source${frame} band${i}.${j} motion`).toBeLessThanOrEqual(2);
  }
  expect(Math.abs(gripTop-sample.previewGripOpaqueBounds[1]),`source${frame} grip top`).toBeLessThanOrEqual(2);
  expect(Math.abs(gripBottom-sample.previewGripOpaqueBounds[1]-sample.previewGripOpaqueBounds[3]),`source${frame} grip bottom`).toBeLessThanOrEqual(2);
 }
});

test('reduced motion and a new contact cancel the live affine owner without stale style writes',async({page})=>{
 await page.clock.install();await boot(page,'/?inspect=settings&view=theme');await settled(page);
 await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 const surface=page.locator('.native-setting-theme .native-settings-body'),scroll=page.locator('.native-setting-theme .native-settings-scroll');
 const flick=source.steps[25].points.map(([x,y,t])=>[t,x,y]);
 for(const mode of ['reduce','contact']){
  await scroll.evaluate(el=>{el.scrollTop=0});await replayPointerPath(page,flick);await page.clock.runFor(140);
  expect(await surface.evaluate(el=>Number(el.style.scale.split(' ')[1]))).toBeLessThan(.99);
  if(mode==='reduce')await page.emulateMedia({reducedMotion:'reduce'});else{await page.mouse.move(200,500);await page.mouse.down();await page.mouse.up()}
  await page.clock.runFor(600);expect(await surface.evaluate(el=>[el.style.translate,el.style.scale,el.style.transformOrigin])).toEqual(['','','']);
  if(mode==='reduce')await page.emulateMedia({reducedMotion:'no-preference'});
 }
});
