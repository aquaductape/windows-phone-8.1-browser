import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-all-apps.json',import.meta.url)));
async function normal(page){
 await page.addInitScript(()=>{for(const type of ['pointerdown','pointermove','pointerup','click'])window.addEventListener(type,event=>Object.defineProperty(event,'timeStamp',{value:performance.now()}),true)});
 await page.clock.install();await boot(page);await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));await page.evaluate(async()=>{const{setMoreTiles}=await import('/src/start-density.js');setMoreTiles(true)});
}
async function ink(page){const image=readScreenshot(await page.locator('.display').screenshot());try{const[x,y,width,height]=source.region,b=whiteInk(image,{x,y,width,height},source.threshold);return[b.left,b.top,b.right,b.bottom]}catch{return null}}
async function visible(page){await expect(page.getByRole('button',{name:'All apps',exact:true})).toBeVisible();const native=source.samples.find(s=>s.frame===2173).bounds,actual=await ink(page);expect(actual).not.toBeNull();actual.forEach((v,i)=>expect(Math.abs(v-native[i])).toBeLessThanOrEqual(1))}
async function hidden(page){await expect(page.locator('.native-all-apps')).toHaveCSS('visibility','hidden');expect(await ink(page)).toBeNull()}
async function hold(page){const b=await page.locator('.native-start-phone').boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.clock.runFor(1001)}
async function editor(page){await normal(page);await hold(page);await page.clock.runFor(60);await page.mouse.up();await page.clock.runFor(450);await hidden(page)}

test('the native All apps raster stays visible during the hold lead and disappears only with presented editing',async({page},info)=>{
 await normal(page);await visible(page);await hold(page);await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true');await expect(page.locator('.native-start')).toHaveAttribute('data-presented','false');await visible(page);
 await page.clock.runFor(50);await visible(page);await page.clock.runFor(10);await hidden(page);await page.mouse.up();
 await info.attach('native-normal-and-edit-arrow-masks',{body:JSON.stringify(source),contentType:'application/json'});
});
test('outside dismissal keeps the arrow hidden through its visual lead, then restores its original layout',async({page})=>{
 await editor(page);await page.mouse.click(470,500);await page.clock.runFor(50);await expect(page.locator('.native-start')).toHaveAttribute('data-presented','true');await hidden(page);
 await page.clock.runFor(10);await expect(page.locator('.native-start')).toHaveAttribute('data-presented','false');
 for(const sample of source.outside){
  await page.evaluate(async time=>{let arrow=document.querySelector('.native-all-apps');if(!window.arrowPoseNode){const clone=arrow.cloneNode(true);arrow.replaceWith(clone);window.arrowPoseNode=arrow=clone}window.arrowPose?.cancel();const{playStartArrowExit}=await import('/src/start-arrow-motion.js');window.arrowPose=playStartArrowExit(arrow,document.querySelector('.display'),{outside:true,frame:time-56.54})},sample.afterUpMs);
  const actual=await ink(page);expect(Boolean(actual)).toBe(Boolean(sample.bounds));if(actual)actual.forEach((v,i)=>expect(Math.abs(v-sample.bounds[i]),`source${sample.frame} edge${i}`).toBeLessThanOrEqual(2));
 }
 await page.evaluate(()=>window.arrowPose.cancel());await visible(page);
});
test('Back during the pending hold retains the arrow and Back from presented editing restores it',async({page})=>{
 await normal(page);await hold(page);await page.keyboard.press('Escape');await page.mouse.up();await page.clock.runFor(500);await visible(page);
 await hold(page);await page.clock.runFor(60);await page.mouse.up();await hidden(page);await page.keyboard.press('Escape');await page.clock.runFor(300);await page.locator('.native-all-apps').evaluate(el=>el.getAnimations().forEach(a=>a.finish()));await visible(page);
});
