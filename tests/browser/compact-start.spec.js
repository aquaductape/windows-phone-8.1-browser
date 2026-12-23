import {readFileSync} from 'node:fs';
import {test,expect,boot,navigationButton,settled} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';
import {readScreenshot,whiteInk} from './png-ink.js';

const source=JSON.parse(readFileSync(new URL('../fixtures/native-compact-start-replays.json',import.meta.url)));
const slot=(page,id)=>page.locator(`[data-tile-id="${id}"]`);
const face=(page,id)=>page.locator(`.native-start-${id}`);
async function theme(page){
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();await settled(page);
 await page.locator('.settings-native-list>button').filter({hasText:'start+theme'}).click();await settled(page);
}
async function dimensions(page,id,expected){
 const box=await face(page,id).boundingBox();
 for(const[key,value]of Object.entries(expected))expect(Math.abs(box[key]-value),`${id}.${key}=${box[key]}, native${value}`).toBeLessThan(2);
}
async function replay(page,sample,info){
 const late=await replayPointerPath(page,sample.points);await page.waitForTimeout(sample.checkpoint.timeAfterReleaseMs);
 const received=await page.evaluate(()=>window.__compactContacts?.at(-1));
 await info.attach(`${sample.step}-dispatch`,{body:JSON.stringify({originalPoints:sample.points.length,maxDispatchLatenessMs:late,received,quality:source.quality,nativeCheckpoint:sample.checkpoint}),contentType:'application/json'});
}

test('native six-column contacts resize and move Calendar, then preserve density-off overflow and outside-display scrolling',async({page},info)=>{
 test.setTimeout(90000);await boot(page);await theme(page);
 const toggle=page.getByRole('switch',{name:'Show more Tiles',exact:true});await toggle.click();
 await expect(toggle).toHaveAttribute('aria-checked','true');await navigationButton(page,'Start').click();await settled(page);
 const start=page.locator('.native-start');await expect(start).toHaveAttribute('data-more-tiles','true');
 await page.evaluate(()=>{
  window.__compactContacts=[];let current;
  for(const type of ['pointerdown','pointermove','pointerup'])window.addEventListener(type,event=>{
   if(type==='pointerdown'){current={downStamp:event.timeStamp,fromY:event.clientY,fromScroll:document.querySelector('.home-pane-start').scrollTop};window.__compactContacts.push(current)}
   else if(type==='pointermove'&&current&&event.clientY>=0&&event.clientY<800&&event.clientX>=0&&event.clientX<480){current.lastY=event.clientY;current.lastStamp=event.timeStamp}
   else if(type==='pointerup'&&current){current.upStamp=event.timeStamp;current.releaseScroll=document.querySelector('.home-pane-start').scrollTop;current.elapsed=event.timeStamp-current.downStamp;current=null}
  },true);
 });
 await dimensions(page,'phone',{x:12,y:56,width:144,height:144});
 await dimensions(page,'messages',{x:168,y:56,width:66,height:66});
 await dimensions(page,'photos',{x:12,y:524,width:300,height:144});
 const selected=[['mail',312.3,87.1,66],['kidcorner',168,364,144],['kidcorner',171.9,367.9,66],['kidcorner',168,364,144],['kidcorner',171.9,367.9,66],null,['calendar',27.6,364,144],['calendar',31.5,367.9,66],['calendar',19.8,364,300],['calendar',160.2,364,300],null];
 for(const[index,sample]of source.cases.slice(0,11).entries()){
  await replay(page,sample,info);const expected=selected[index];
  if(expected){
   const[id,x,y,width]=expected;await expect(start).toHaveAttribute('data-editing','true');
   await expect(slot(page,id)).toHaveClass(/native-start-selected/);await dimensions(page,id,{x,y,width});
   const control=await slot(page,id).locator('[data-tile-control]').first().boundingBox(),size=await slot(page,id).getAttribute('data-tile-size');expect(Math.abs(control.width-(size==='medium'?36.4:34.4))).toBeLessThan(1);
  }else await expect(start).toHaveAttribute('data-editing','false');
  if(index===7){
   const png=await page.locator('.display').screenshot({path:info.outputPath('calendar-small.png')}),image=readScreenshot(png);
   // Native6cbe frame4374: filled calendar header, excluding its ring holes.
   const ink=whiteInk(image,{x:58,y:382,width:14,height:13});
   expect(Math.abs(ink.top-384)).toBeLessThanOrEqual(1);expect(Math.abs(ink.bottom-392)).toBeLessThanOrEqual(1);
   await info.attach('native-small-calendar-header',{body:JSON.stringify(ink),contentType:'application/json'});
  }
  await expect(page.locator('.home-pane-start')).toBeVisible();expect(await page.evaluate(()=>getSelection().toString())).toBe('');
 }
 await dimensions(page,'calendar',{x:168,y:368,width:300,height:144});
 await dimensions(page,'kidcorner',{x:90,y:368,width:66,height:66});
 await expect(face(page,'calendar').locator('.native-start-label')).toHaveText('Calendar');
 // Native step20 Back returns the retained theme page after the Start button.
 await navigationButton(page,'Back').click();await expect(page.locator('.native-setting-theme')).toBeVisible();await settled(page);
 await toggle.click();await expect(toggle).toHaveAttribute('aria-checked','false');
 await navigationButton(page,'Start').click();await settled(page);await expect(start).toHaveAttribute('data-more-tiles','false');
 await dimensions(page,'photos',{x:24,y:611,width:432,height:210});
 await dimensions(page,'kidcorner',{x:135,y:500,width:99,height:99});
 await dimensions(page,'mail',{x:24,y:833,width:99,height:99});
 await dimensions(page,'calendar',{x:24,y:944,width:432,height:210});
 for(const[index,sample]of source.cases.slice(11).entries()){
  await replay(page,sample,info);
  const actual=await page.locator('.home-pane-start').evaluate(element=>element.scrollTop);
  const received=await page.evaluate(()=>window.__compactContacts.at(-1));
  expect(Math.abs(actual-[448,94,0,448,448][index]),`${sample.step}: native scroll, received${actual}; input${JSON.stringify(received)}`).toBeLessThanOrEqual(4);
  await expect(start).toHaveAttribute('data-editing','false');await expect(page.locator('.home-pane-start')).toBeVisible();
 }
});
