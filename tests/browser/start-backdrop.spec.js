import {readFileSync} from 'node:fs';
import {test,expect,boot} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-backdrop-audit/independent-geometry.json',import.meta.url)));

async function freeze(page,time){
 await page.evaluate(async time=>{
  window.backdropProbe?.();window.featherProbe?.();
  const[{playStartBackdrop},{playStartFeather}]=await Promise.all([import('/src/start-backdrop.js'),import('/src/start-feather.js')]);
  window.featherProbe=playStartFeather('home',{time});window.backdropProbe=playStartBackdrop(document,{frame:time});
 },time);
}
test('the Apps-only plane retains original native62px app corners without becoming an interactive route',async({page})=>{
 await boot(page);
 for(const sample of source.rectangles.filter(s=>s.step===6)){
  await freeze(page,sample.afterUpMs-source.calibrationEpochMs);
  const quad=await page.locator('.native-app-item').filter({hasText:'Alarms'}).locator('.native-app-tile').evaluate(icon=>{
   const pane=icon.closest('.home-pane-apps'),value=pane.style.transform;pane.style.transform='none';const box=icon.getBoundingClientRect(),base=pane.getBoundingClientRect();pane.style.transform=value;
   const m=new DOMMatrix(value);return[[box.x,box.y],[box.right,box.y],[box.right,box.bottom],[box.x,box.bottom]].map(([x,y])=>{const q=new DOMPoint(x-base.x,y-base.y).matrixTransform(m);return[base.x+q.x/q.w,base.y+q.y/q.w]});
  });
  for(let point=0;point<4;point++)for(let axis=0;axis<2;axis++)expect(Math.abs(quad[point][axis]-sample.alarmNativeQuad[point][axis]),`native${sample.frame} corner${point}.${axis}`).toBeLessThanOrEqual(1.6);
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','true');expect(await page.locator('.home-pane-apps').evaluate(p=>p.inert)).toBe(true);
 }
 await page.evaluate(()=>{window.backdropProbe();window.featherProbe()});
});
test('the isolated Apps search arc survives after the colored column leaves and matches independently measured native pixels',async({page},info)=>{
 await boot(page);const times={2157:243.0952,2159:256.9863,2161:270.8686,2163:284.7667,2165:298.6387};
 for(const sample of source.circles.filter(s=>times[s.frame]!==undefined)){
  await freeze(page,times[sample.frame]);
  const png=await page.locator('.phone').screenshot(),actual=whiteInk(readScreenshot(png),{x:458,y:33,width:22,height:147},150);
  const box=[actual.left,actual.top,actual.right-actual.left,actual.bottom-actual.top];
  for(let axis=0;axis<4;axis++)expect(Math.abs(box[axis]-sample.bounds[axis]),`native${sample.frame} arc axis${axis}`).toBeLessThanOrEqual(2);
  await info.attach(`native-${sample.frame}-arc`,{body:png,contentType:'image/png'});
 }
 await page.evaluate(()=>{window.backdropProbe();window.featherProbe()});
});
test('cancellation and natural finish restore Apps scroll, backgrounds, input ownership, and transforms',async({page})=>{
 await page.clock.install();await boot(page);await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 const before=await page.evaluate(()=>{
  const apps=document.querySelector('.home-pane-apps');apps.scrollTop=1500;
  return{scroll:apps.scrollTop,start:document.querySelector('.home-pane-start').style.background,native:document.querySelector('.native-start').style.background,left:apps.style.left,transform:apps.style.transform};
 });
 await freeze(page,298.6387);await page.evaluate(()=>{window.backdropProbe();window.featherProbe()});
 const state=()=>page.evaluate(()=>{const apps=document.querySelector('.home-pane-apps');return{scroll:apps.scrollTop,start:document.querySelector('.home-pane-start').style.background,native:document.querySelector('.native-start').style.background,left:apps.style.left,transform:apps.style.transform}});
 expect(await state()).toEqual(before);
 await page.evaluate(async()=>{const{playStartBackdrop}=await import('/src/start-backdrop.js');window.backdropProbe=playStartBackdrop()});await page.clock.runFor(360);await page.evaluate(()=>window.backdropProbe.finished);expect(await state()).toEqual(before);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','true');expect(await page.locator('canvas').count()).toBe(0);
});
