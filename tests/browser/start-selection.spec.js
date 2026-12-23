import {readFileSync} from 'node:fs';
import {test,expect,boot,navigationButton} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-selection.json',import.meta.url)));
const tile=(page,id)=>page.locator(`.native-start-${id}`),selected=(page,id)=>expect(tile(page,id)).toHaveAttribute('aria-pressed','true');
async function editor(page){
 await page.addInitScript(()=>{for(const type of ['pointerdown','pointermove','pointerup','click'])window.addEventListener(type,event=>Object.defineProperty(event,'timeStamp',{value:performance.now()}),true)});
 await page.clock.install();await boot(page);await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await page.evaluate(async()=>{const{setMoreTiles,setStartLayout}=await import('/src/start-density.js');setMoreTiles(true);setStartLayout(rows=>rows.map(tile=>tile.id==='mail'?{...tile,column:4,row:0}:tile))});
 const box=await tile(page,'mail').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.clock.runFor(1600);await page.mouse.up();await page.clock.runFor(450);await selected(page,'mail');
 // Reconstruct the source's already-settled editor, independent of how the
 // fake clock batches the preceding hold's asynchronous Solid settlement.
 await page.locator('.native-start-grid').evaluate(grid=>grid.getAnimations({subtree:true}).forEach(a=>a.effect.getTiming().iterations===Infinity?a.cancel():a.finish()));await page.clock.runFor(1);
}
async function press(page,id){const b=await tile(page,id).boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down()}
async function tapKid(page){await press(page,'kidcorner');await page.clock.runFor(116.6968);await page.mouse.up()}
async function alpha(page,id){return tile(page,id).evaluate(el=>Number(getComputedStyle(el).opacity))}

test('native edit tap keeps old selection through down and release, then stages controls before face transfer',async({page},info)=>{
 await editor(page);await press(page,'kidcorner');await page.clock.runFor(100);
 await selected(page,'mail');await expect(page.getByRole('button',{name:'Resize Outlook',exact:true})).toBeVisible();expect(await alpha(page,'kidcorner')).toBe(.6);
 await page.mouse.up();let elapsed=0;const measured=[];
 for(const sample of source.samples.filter(row=>[3104,3106,3109,3111,3113,3115,3117,3122,3126,3135,3161].includes(row.frame))){
  await page.clock.runFor(sample.afterUp-elapsed);elapsed=sample.afterUp;
  // Isolate the actual rendered DOM for frozen production playback: browser
  // animation time runs independently of the paused JS gesture clock, and a
  // late Solid settlement must not create a competing live effect on the pose.
  if(sample.frame>=3111)await page.evaluate(async time=>{let grid=document.querySelector('.native-start-grid');if(!window.selectionGrid){const clone=grid.cloneNode(true);grid.replaceWith(clone);window.selectionGrid=grid=clone}window.selectionProbe?.cancel();const{playStartSelection}=await import('/src/start-selection-motion.js');window.selectionProbe=playStartSelection(grid,'mail','kidcorner',0,time-49.22)},sample.afterUp);
  const kid=await tile(page,'kidcorner').boundingBox(),mail=await tile(page,'mail').boundingBox();measured.push({frame:sample.frame,kid,mail,kidAlpha:await alpha(page,'kidcorner'),mailAlpha:await alpha(page,'mail')});
  if(sample.frame===3104)await expect(page.getByRole('button',{name:'Resize Outlook',exact:true})).toBeVisible();
  if(sample.frame===3106||sample.frame===3109)await expect(page.locator('.native-start-edit-control')).toHaveCount(0);
  if(sample.frame>=3111)await expect(page.getByRole('button',{name:"Resize Kid's Corner",exact:true})).toBeVisible();
  if(sample.frame<=3111){expect(await alpha(page,'kidcorner')).toBeCloseTo(.6,2);expect(await alpha(page,'mail')).toBeCloseTo(1,2)}
  if(sample.frame>=3113){
   for(const[name,box]of [['kid',kid],['mail',mail]]){const[x,y,w,h]=sample[name];for(const[key,native]of Object.entries({x,y,width:w,height:h}))expect(Math.abs(box[key]-native),`frame${sample.frame} ${name}.${key}`).toBeLessThanOrEqual(2.1)}
   expect(Math.abs(await alpha(page,'kidcorner')-sample.kid[6]/255)).toBeLessThan(.025);expect(Math.abs(await alpha(page,'mail')-sample.mail[6]/255)).toBeLessThan(.025);
  }
  if(sample.frame>=3111){const image=readScreenshot(await page.locator('.display').screenshot()),ink=whiteInk(image,{x:280,y:345,width:55,height:55},100);[ink.left,ink.top,ink.right,ink.bottom].forEach((v,i)=>expect(Math.abs(v-sample.unpinBounds[i]),`source${sample.frame} control edge${i}`).toBeLessThanOrEqual(2))}
 }
 await page.evaluate(()=>window.selectionProbe?.cancel());await selected(page,'kidcorner');await expect(page.locator('.page-kidcorner')).toHaveCount(0);
 await info.attach('native-selection-source-and-DOM',{body:JSON.stringify({source,measured}),contentType:'application/json'});
});

for(const mode of ['Back','navigation','density'])for(const phase of [25,90])test(`${mode} cancels in-edit selection at${phase}ms without stale controls`,async({page})=>{
 await editor(page);await tapKid(page);await page.clock.runFor(phase);
 if(mode==='Back')await page.keyboard.press('Escape');
 if(mode==='navigation')await navigationButton(page,'Search').dispatchEvent('click');
 if(mode==='density')await page.evaluate(async()=>{const{setMoreTiles}=await import('/src/start-density.js');setMoreTiles(false)});
 await page.clock.runFor(800);await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');await expect(page.locator('.native-start-edit-control')).toHaveCount(0);await expect(tile(page,'kidcorner')).toHaveAttribute('aria-pressed','false');
 expect(await page.locator('.native-start-grid').evaluate(grid=>grid.getAnimations({subtree:true}).some(a=>Math.abs(a.effect.getTiming().duration-354.2402)<1))).toBe(false);
});

test('an unselected tile still claims an edit drag before release',async({page})=>{
 await editor(page);await press(page,'kidcorner');await page.clock.runFor(40);await selected(page,'mail');
 const b=await tile(page,'kidcorner').boundingBox();await page.mouse.move(b.x+b.width/2+35,b.y+b.height/2);await selected(page,'kidcorner');await expect(page.locator('.native-start')).toHaveAttribute('data-dragging','true');
 await page.mouse.up();await page.clock.runFor(700);await selected(page,'kidcorner');await expect(page.locator('.native-start')).toHaveAttribute('data-dragging','false');
});

test('a replacement tile tap supersedes an already queued selection',async({page})=>{
 await editor(page);await tapKid(page);await page.clock.runFor(25);await press(page,'messages');await page.clock.runFor(20);await page.mouse.up();await page.clock.runFor(600);
 await selected(page,'messages');await expect(tile(page,'kidcorner')).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('button',{name:'Resize Messaging',exact:true})).toBeVisible();
});

test('compact medium Kid and Calendar retain independently measured native control anchors',async({page})=>{
 await editor(page);
 for(const[id,native]of [['kidcorner',[291,352,325,386]],['calendar',source.compactMediumControlCorroboration.unpinWhiteBounds]]){
  await press(page,id);await page.clock.runFor(116.6968);await page.mouse.up();await page.clock.runFor(500);
  await page.locator('.native-start-grid').evaluate(grid=>grid.getAnimations({subtree:true}).forEach(a=>a.effect.getTiming().iterations===Infinity?a.cancel():a.finish()));
  const image=readScreenshot(await page.locator('.display').screenshot()),ink=whiteInk(image,{x:id==='calendar'?140:280,y:340,width:55,height:60},180);
  [ink.left,ink.top,ink.right,ink.bottom].forEach((value,i)=>expect(Math.abs(value-native[i]),`${id} ring${i}`).toBeLessThanOrEqual(2));
 }
});

for(const live of [false,true])test(`${live?'live':'initial'} reduced motion retains release gating and removes the selection player`,async({page})=>{
 await editor(page);if(!live)await page.emulateMedia({reducedMotion:'reduce'});await tapKid(page);await page.clock.runFor(live?90:56);
 if(live)await page.emulateMedia({reducedMotion:'reduce'});
 await selected(page,'kidcorner');expect(await alpha(page,'kidcorner')).toBe(1);expect(await alpha(page,'mail')).toBe(.6);
 expect(await page.locator('.native-start-grid').evaluate(grid=>grid.getAnimations({subtree:true}).some(a=>Math.abs(a.effect.getTiming().duration-354.2402)<1))).toBe(false);
});

test('real browser edit tap remains on Outlook until release and honors both measured control brackets',async({page},info)=>{
 await boot(page);await page.evaluate(async()=>{const{setMoreTiles,setStartLayout}=await import('/src/start-density.js');setMoreTiles(true);setStartLayout(rows=>rows.map(tile=>tile.id==='mail'?{...tile,column:4,row:0}:tile))});
 await press(page,'mail');await expect(page.getByRole('button',{name:'Resize Outlook',exact:true})).toBeVisible();await page.mouse.up();await page.waitForTimeout(600);
 await page.evaluate(()=>{window.selectionTimes={};const root=document.querySelector('.native-start');for(const type of ['pointerdown','pointerup'])window.addEventListener(type,event=>{window.selectionTimes[type]=event.timeStamp},{once:true});new MutationObserver(()=>{if(!root.querySelector('[data-tile-id="mail"] [data-tile-control]'))window.selectionTimes.oldGone??=performance.now();if(root.querySelector('[data-tile-id="kidcorner"] [data-tile-control]'))window.selectionTimes.newShown??=performance.now()}).observe(root,{subtree:true,childList:true})});
 await press(page,'kidcorner');await page.waitForTimeout(116.6968);await selected(page,'mail');await expect(page.getByRole('button',{name:'Resize Outlook',exact:true})).toBeVisible();await page.mouse.up();await selected(page,'kidcorner');
 const measured=await page.evaluate(()=>window.selectionTimes);expect(measured.oldGone-measured.pointerup).toBeGreaterThanOrEqual(source.oldControlsCutBoundsMs[0]);expect(measured.oldGone-measured.pointerup).toBeLessThan(source.oldControlsCutBoundsMs[1]+30);expect(measured.newShown-measured.pointerup).toBeGreaterThanOrEqual(source.newControlsCutBoundsMs[0]);expect(measured.newShown-measured.pointerup).toBeLessThan(source.newControlsCutBoundsMs[1]+30);
 await info.attach('native-release-brackets-and-real-timing',{body:JSON.stringify({source:{old:source.oldControlsCutBoundsMs,new:source.newControlsCutBoundsMs},measured}),contentType:'application/json'});
});
