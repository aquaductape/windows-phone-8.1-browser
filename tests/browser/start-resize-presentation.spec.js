import {readFileSync} from 'node:fs';
import {test,expect,boot,navigationButton} from './phone.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-resize-onset.json',import.meta.url)));
async function editor(page){
 await page.addInitScript(()=>{for(const type of ['pointerdown','pointermove','pointerup','click'])window.addEventListener(type,event=>Object.defineProperty(event,'timeStamp',{value:performance.now()}),true)});
 await page.clock.install();await boot(page);await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 const box=await page.locator('.native-start-phone').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.clock.runFor(1600);await page.mouse.up();await page.clock.runFor(150);
}
test('all3 recorded resize templates remain old until their independently bounded70ms cut',async({page})=>{
 await editor(page);const face=page.locator('.native-start-phone');
 for(const sample of source.samples){
  await page.getByRole('button',{name:'Resize Phone',exact:true}).click();await page.clock.runFor(sample.lastOldMs);
  await expect(face).toHaveClass(new RegExp(`native-start-size-${sample.from}`));
  await page.clock.runFor(sample.firstNewMs-sample.lastOldMs);await expect(face).toHaveClass(new RegExp(`native-start-size-${sample.to}`));
  await page.clock.runFor(450);
 }
});
test('rapid queued resize requests cycle cumulatively and Back cancels an unpresented replacement',async({page})=>{
 await editor(page);const resize=page.getByRole('button',{name:'Resize Phone',exact:true}),face=page.locator('.native-start-phone');
 await resize.dispatchEvent('click');await resize.dispatchEvent('click');await page.clock.runFor(69);await expect(face).toHaveClass(/native-start-size-medium/);
 await page.clock.runFor(2);await expect(face).toHaveClass(/native-start-size-wide/);await page.clock.runFor(450);
 await resize.dispatchEvent('click');await page.keyboard.press('Escape');await page.clock.runFor(500);
 await expect(face).toHaveClass(/native-start-size-wide/);await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
});
for(const cancel of ['unpin','density','navigation'])test(`a pending resize is canceled by ${cancel} without a stale later commit`,async({page})=>{
 await editor(page);await page.getByRole('button',{name:'Resize Phone',exact:true}).dispatchEvent('click');
 if(cancel==='unpin')await page.getByRole('button',{name:'Unpin Phone',exact:true}).dispatchEvent('click');
 if(cancel==='density')await page.evaluate(async()=>{const{setMoreTiles}=await import('/src/start-density.js');setMoreTiles(true);setMoreTiles(false)});
 if(cancel==='navigation')await navigationButton(page,'Search').dispatchEvent('click');
 await page.clock.runFor(1000);
 if(cancel==='unpin')await expect(page.locator('.native-start-phone')).toHaveCount(0);else await expect(page.locator('.native-start-phone')).toHaveClass(/native-start-size-medium/);
 if(cancel==='density'){
  await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');await expect(page.locator('.native-start')).toHaveAttribute('data-presented','false');
  await page.mouse.move(430,650);await page.mouse.down();await page.mouse.move(100,650,{steps:12});await page.mouse.up();await page.clock.runFor(1000);
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');
 }
});
