import {test,expect,boot,navigationButton} from './phone.js';

// Native recording 2d5b9dd6ada24820b7f114d8be8b7c71 ("people tiles"): no People cell flips for 30 s after
// the last touch (the last flip, 46.5-47.1 s, completed normally), hovering is not input, and the first
// flip after a touch begins 1.35 s after the finger comes down.
// The 30 s wait runs on page.clock; the animations stay on the real document timeline, as in the product.
const cells='.native-people-mosaic i';
const tracked='.native-people-mosaic i,.native-start-photo-scene,.native-start-photo';

// Page-side helpers. `snapshot` reports each tracked animation: its progress, whether the CSS stopped it, and
// whether it is inside one of the `--live-busy` flips.
const install=()=>{
 const parse=text=>text.trim().split(/\s+/).map(Number);
 const wrap=x=>(x%1+1)%1;
 window.liveTiles={
  animations:selector=>[...document.querySelectorAll(selector)].map(element=>element.getAnimations().find(a=>a.animationName)).filter(Boolean),
  busy(a){
   const {duration,delay,progress}=a.effect.getComputedTiming(),list=parse(getComputedStyle(a.effect.target).getPropertyValue('--live-busy'));
   const p=a.currentTime<delay?null:progress%1;
   let inside=false;if(p!==null)for(let i=0;i<list.length;i+=2)if(wrap(p-list[i])<wrap(list[i+1]-list[i]))inside=true;
   return{p,inside,duration,delay,list};
  },
  snapshot(selector){
   return this.animations(selector).map(a=>({...this.busy(a),state:a.playState,rested:a.effect.target.hasAttribute('data-tile-rest'),time:a.currentTime,transform:getComputedStyle(a.effect.target).transform,rotate:getComputedStyle(a.effect.target).rotate}));
  },
  // The animation's current time cannot be negative, so a negative delay is wound forward whole iterations.
  place(a,progress){const {delay,duration}=a.effect.getComputedTiming();let time=delay+progress*duration;while(time<0)time+=duration;a.currentTime=time},
  seed(selector,progress){this.animations(selector).forEach((a,i)=>this.place(a,progress[i%progress.length]))}
 };
};
async function startPage(page,time='2026-12-11T09:00:00-08:00'){
 await page.clock.install({time:new Date(time)});
 await boot(page);await page.evaluate(install);
 await expect(page.locator(cells)).toHaveCount(9);
}
// Real ms from the last pointerdown to the first moment any matching animation is inside a flip.
async function firstFlip(page,selector){
 const begin=Date.now();
 while(Date.now()-begin<4000){
  const lead=await page.evaluate(selector=>{const item=window.liveTiles.snapshot(selector).find(item=>item.inside);return item&&document.timeline.currentTime-window.downAt},selector);
  if(lead!==null&&lead!==undefined)return lead;
  await page.waitForTimeout(10);
 }
 throw new Error('no flip began');
}
const grid=page=>page.locator('.native-start-grid');
const snapshot=(page,selector=cells)=>page.evaluate(selector=>window.liveTiles.snapshot(selector),selector);

test('after 30 s without input the People cells stop at the end of their current flip',async({page})=>{
 await startPage(page);
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Animation.enable');
 // Quarter speed makes the 630 ms flips last 2.5 s, so the seeded flips are certainly still running at idle.
 // The wait markers live on the same timeline and slow with them.
 await cdp.send('Animation.setPlaybackRate',{playbackRate:.25});
 await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 expect((await snapshot(page)).every(cell=>cell.state==='running'&&!cell.rested)).toBe(true);
 // Cell 0 has just started a flip, cell 1 is half way, cell 2 starts its second flip; the rest sit between flips.
 // Each cell lists its own flips in --live-busy, so the positions are taken from that list.
 await page.evaluate(()=>{
  const people=window.liveTiles.animations('.native-people-mosaic i'),flips=people.map(a=>getComputedStyle(a.effect.target).getPropertyValue('--live-busy').trim().split(/\s+/).map(Number));
  window.expectedEnds=[flips[0][1],flips[1][1],flips[2][3]];
  people.forEach((a,i)=>{const [from1,to1,from2]=flips[i];window.liveTiles.place(a,i===0?from1+.0003:i===1?(from1+to1)/2:i===2?from2+.0003:(to1+from2)/2)});
  window.stops=[];
  new MutationObserver(records=>{for(const record of records){const cell=record.target;if(cell.hasAttribute('data-tile-rest')){const a=cell.getAnimations()[0];window.stops.push({index:[...cell.parentElement.children].indexOf(cell),...window.liveTiles.busy(a)})}}})
   .observe(document.querySelector('.native-people-mosaic'),{subtree:true,attributes:true,attributeFilter:['data-tile-rest']});
  new MutationObserver(()=>{window.atIdle=window.liveTiles.snapshot('.native-people-mosaic i')}).observe(document.querySelector('.native-start-grid'),{attributes:true,attributeFilter:['data-live-idle']});
 });
 // The page clock also flows in real time, so leave slack below 30 s; the exact edge is in the unit tests.
 await page.clock.runFor(20000);
 await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 expect(await page.evaluate(()=>window.atIdle)).toBeUndefined();
 await page.clock.runFor(12000);
 await expect(grid(page)).toHaveAttribute('data-live-idle','true');
 // At the moment of going idle three cells were mid-flip (including one that began a flip a few frames before).
 const atIdle=await page.evaluate(()=>window.atIdle.map(({inside,rested})=>({inside,rested})));
 expect(atIdle.filter(cell=>cell.inside&&!cell.rested).length,'flips still running at idle').toBe(3);
 expect(atIdle.filter(cell=>!cell.inside&&cell.rested).length,'cells between flips stop at once').toBe(6);
 // Each flip finishes; then every animation is stopped, none half turned.
 await expect.poll(async()=>(await snapshot(page)).filter(cell=>cell.rested).length,{timeout:8000}).toBe(9);
 const stopped=await snapshot(page);
 // A stopped cell is flat: the turn is a whole number of half turns, so its face is the full cell.
 for(const cell of stopped){expect(cell.inside,`progress ${cell.p}`).toBe(false);expect(cell.state).toBe('paused');expect(cell.transform).toBe('none');expect(cell.rotate).toMatch(/^(none|0deg|x (180|360|540)deg)$/)}
 const stops=await page.evaluate(()=>window.stops),ends=await page.evaluate(()=>window.expectedEnds);expect(stops).toHaveLength(9);
 // The three seeded flips ended where their own lists say: the first flips of cells 0 and 1, the second of cell 2.
 for(const [index,end] of ends.entries()){
  const stop=stops.find(stop=>stop.index===index);
  expect(stop.p,`cell ${index} stopped at ${stop.p}`).toBeGreaterThanOrEqual(end);
  expect(stop.p-end,`cell ${index} stopped promptly`).toBeLessThan(.01);
 }
 // Nothing moves any more.
 const before=stopped.map(cell=>cell.time);await page.waitForTimeout(600);
 expect((await snapshot(page)).map(cell=>cell.time)).toEqual(before);
});

test('hover is not input; a press resumes the tiles and their first flip begins 1.35 s later',async({page}) => {
 await startPage(page);
 await page.evaluate(()=>{window.liveTiles.seed('.native-people-mosaic i',[.1,.5,.8,.2,.45,.9,.15,.6,.7])});
 // Hovering all the while does not keep the tiles awake.
 for(let i=0;i<3;i++){await page.mouse.move(120+i*40,300);await page.clock.runFor(10000)}
 await page.clock.runFor(2000);
 await expect(grid(page)).toHaveAttribute('data-live-idle','true');
 await expect.poll(async()=>(await snapshot(page)).filter(cell=>cell.rested).length).toBe(9);
 const rest=await snapshot(page);
 // The host mouse hovers over the phone, with no button, for a long time.
 for(let i=0;i<10;i++){await page.mouse.move(100+i*20,300+i*10);await page.clock.runFor(5000)}
 await expect(grid(page)).toHaveAttribute('data-live-idle','true');
 expect((await snapshot(page)).map(cell=>cell.time)).toEqual(rest.map(cell=>cell.time));
 // A real press resumes the tiles.
 await page.evaluate(()=>window.addEventListener('pointerdown',()=>{window.downAt=document.timeline.currentTime}));
 await page.mouse.move(240,520);await page.mouse.down();
 await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 const lead=await firstFlip(page,'.native-people-mosaic i');
 expect(lead,'ms from the finger down to the first flip').toBeGreaterThan(1300);
 expect(lead).toBeLessThan(1500);
 await page.mouse.up();
 // The press restarted the 30 s wait: still running 29 s after the release.
 await page.clock.runFor(29000);await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 await page.clock.runFor(1500);await expect(grid(page)).toHaveAttribute('data-live-idle','true');
});

test('every kind of shell input resumes idle tiles',async({page})=>{
 await startPage(page);
 const idle=async()=>{await page.clock.runFor(31000);await expect(grid(page)).toHaveAttribute('data-live-idle','true')};
 await idle();
 await navigationButton(page,'Start').click();await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 await idle();
 await page.keyboard.press('Shift');await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 await idle();
 await page.mouse.move(240,300);await page.mouse.wheel(0,40);await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 await idle();
 // Moving with a button down is a drag, not a hover.
 await page.mouse.move(240,300);await page.mouse.down();await idle();
 await page.mouse.move(250,310);await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 await page.mouse.up();
});

test('the task switcher still pauses live tiles, with or without the idle stop',async({page})=>{
 await startPage(page);
 await page.clock.runFor(31000);await expect(grid(page)).toHaveAttribute('data-live-idle','true');
 await expect.poll(async()=>(await snapshot(page,tracked)).every(cell=>cell.rested)).toBe(true);
 // Hold Back: the press wakes the tiles, and the switcher then owns the pause.
 const box=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
 await expect.poll(async()=>(await snapshot(page,tracked)).every(cell=>cell.state==='paused')).toBe(true);
 const frozen=(await snapshot(page,tracked)).map(cell=>cell.time);await page.waitForTimeout(500);
 expect((await snapshot(page,tracked)).map(cell=>cell.time)).toEqual(frozen);
 // The wake-up hold ends while the switcher is open: only the switcher's rule is left.
 await expect.poll(async()=>(await snapshot(page,tracked)).every(cell=>!cell.rested)).toBe(true);
 await page.locator('.task-card[data-task="start"]').getByRole('button',{name:'Return to Start'}).click();
 await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
 await expect.poll(async()=>(await snapshot(page,tracked)).every(cell=>cell.state==='running')).toBe(true);
});

test('the Photos slideshow stops between slides and resumes on touch',async({page})=>{
 await startPage(page);
 const slides='.native-start-photo-scene',pans='.native-start-photo-scene .native-start-photo';
 await expect(page.locator(slides)).not.toHaveCount(0);
 // One scene is entering at 0.1% of its cycle, the next pan is part way through.
 await page.evaluate(()=>{window.liveTiles.seed('.native-start-photo-scene',[.0005,.12,.0003,.6,.9,.3,.5,.7,.2]);window.liveTiles.seed('.native-start-photo-scene .native-start-photo',[.0005,.04,.0003,.6,.9,.3,.5,.7,.2])});
 await page.clock.runFor(31000);await expect(grid(page)).toHaveAttribute('data-live-idle','true');
 await expect.poll(async()=>(await snapshot(page,`${slides},${pans}`)).every(item=>item.rested),{timeout:12000}).toBe(true);
 const stopped=await snapshot(page,`${slides},${pans}`);
 for(const item of stopped){expect(item.inside,`progress ${item.p}`).toBe(false);expect(item.state).toBe('paused')}
 await page.evaluate(()=>window.addEventListener('pointerdown',()=>{window.downAt=document.timeline.currentTime}));
 await page.mouse.move(240,300);await page.mouse.down();
 await expect(grid(page)).not.toHaveAttribute('data-live-idle','true');
 const lead=await firstFlip(page,`${slides},${pans}`);
 expect(lead,'ms from the finger down to the first slide or pan').toBeGreaterThan(1300);expect(lead).toBeLessThan(1500);
 await page.mouse.up();
});

// A stop is only correct if the picture cannot change between flips: sample the keyframes
// across every gap of each --live-busy list.
test('the picture is constant everywhere --live-busy says an animation may stop',async({page})=>{
 await startPage(page);
 const failures=await page.evaluate(()=>{
  const parse=text=>text.trim().split(/\s+/).map(Number),wrap=x=>(x%1+1)%1,problems=[];
  // Every People cell has its own keyframes and list.
  const elements=[...document.querySelectorAll('.native-people-mosaic i'),document.querySelector('.native-start-photo-scene'),document.querySelector('.native-start-photo-scene .native-start-photo')];
  for(const element of elements){
   const selector=element.localName==='i'?`People cell ${[...element.parentElement.children].indexOf(element)}`:element.className,a=element.getAnimations().find(a=>a.animationName);
   const list=parse(getComputedStyle(element).getPropertyValue('--live-busy'));
   // An interpolated identity matrix is the same picture as none.
   const flat=transform=>{
    const values=transform.match(/^matrix(3d)?\((.*)\)$/);if(!values)return transform;
    const identity=values[1]?i=>i%5?0:1:i=>[1,0,0,1,0,0][i];
    return values[2].split(',').every((v,i)=>Math.abs(v-identity(i))<1e-6)?'none':transform;
   };
   const look=p=>{a.pause();window.liveTiles.place(a,p);const s=getComputedStyle(element);return JSON.stringify([s.visibility,flat(s.transform),s.translate,s.rotate,s.backgroundColor])};
   for(let i=0;i<list.length;i+=2){
    const to=list[i+1],next=list[(i+2)%list.length],gap=wrap(next-to);
    // The iteration boundary restarts the keyframes, so each side of it is compared on its own.
    const spans=[[to,Math.min(1,to+gap)]];if(to+gap>1)spans.push([1,to+gap]);
    for(const [from,end] of spans){
     const reference=look(wrap(from));
     for(const fraction of [.001,.1,.25,.5,.75,.9,.999]){
      const p=wrap(from+(end-from)*fraction),seen=look(p);
      if(seen!==reference)problems.push(`${selector} stopped after ${to}: at ${p} ${seen} != ${reference}`);
     }
    }
   }
   a.play();
  }
  return problems;
 });
 expect(failures).toEqual([]);
});

test.describe('reduced motion',()=>{
 test.use({reducedMotion:'reduce'});
 test('keeps its own rules and still stops the tiles that animate',async({page})=>{
  await startPage(page);
  // Unchanged: reduced motion shows one slide and leaves the People flips alone.
  const hidden=await page.evaluate(()=>[...document.querySelectorAll('.native-start-photo-scene')].map(el=>getComputedStyle(el).display));
  expect(hidden[0]).not.toBe('none');expect(hidden.slice(1).every(display=>display==='none')).toBe(true);
  expect((await snapshot(page)).every(cell=>cell.state==='running')).toBe(true);
  await page.clock.runFor(31000);await expect(grid(page)).toHaveAttribute('data-live-idle','true');
  await expect.poll(async()=>(await snapshot(page)).every(cell=>cell.rested&&!cell.inside)).toBe(true);
 });
});
