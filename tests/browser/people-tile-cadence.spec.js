import {readFileSync} from 'node:fs';
import {test,expect,boot,navigationButton} from './phone.js';
import {readScreenshot} from './png-ink.js';

// Native recording 2d5b9dd6ada24820b7f114d8be8b7c71 ("people tiles"). reference-assets/start-customization/
// people-tile-flips.json holds the 23 cell flips measured from the original frames and PTS. The browser replays
// them from CSS keyframes; here the real animations are seeked through a loop (so no wall-clock timing or frame
// drops enter the result) and what Chromium computes and paints is compared with the measurement.
const native=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/people-tile-flips.json',import.meta.url),'utf8'));
const cells='.native-people-mosaic i';

// Pause every cell's animation and seek them together. `rotate` runs 0, 180, 360... degrees: 180 per flip.
const freeze=page=>page.evaluate(()=>{
 const items=[...document.querySelectorAll('.native-people-mosaic i')],animations=items.map(item=>item.getAnimations().find(a=>a.animationName));
 const states=animations.map(a=>a.playState);
 animations.forEach(a=>a.pause());
 const mosaic=document.querySelector('.native-people-mosaic'),probe=document.createElement('i');probe.style.animation='none';mosaic.append(probe);
 // An animated colour is serialized as oklab(...), so shades are compared as the sRGB the canvas resolves them to.
 const context=document.createElement('canvas').getContext('2d',{willReadFrequently:true}),known=new Map();
 const rgb=color=>{if(!known.has(color)){context.clearRect(0,0,1,1);context.fillStyle='#000';context.fillStyle=color;context.fillRect(0,0,1,1);known.set(color,[...context.getImageData(0,0,1,1).data].slice(0,3))}return known.get(color)};
 const palette=[0,1,2].map(n=>{probe.style.background=`var(--p${n})`;return rgb(getComputedStyle(probe).backgroundColor)});probe.remove();
 const shadeOf=color=>palette.findIndex(shade=>rgb(color).every((value,at)=>Math.abs(value-shade[at])<=1));
 const angle=style=>{const match=/^x (-?[\d.e+-]+)deg$/.exec(style.rotate);return match?Number(match[1]):0};
 window.peopleProbe={items,animations,palette,state:ms=>{animations.forEach(a=>{a.currentTime=ms});return items.map(item=>{const style=getComputedStyle(item);return [angle(style),shadeOf(style.backgroundColor)]})}};
 return {states,palette,loop:animations[0].effect.getComputedTiming().duration};
});

// Each cell's angle and shade whenever either changes, sampled every `step` ms across one loop.
const timeline=(page,step)=>page.evaluate(step=>{
 const {state}=window.peopleProbe,loop=window.peopleProbe.animations[0].effect.getComputedTiming().duration,rows=window.peopleProbe.items.map(()=>[]),last=rows.map(()=>'');
 for(let time=0;time<loop;time+=step)state(time).forEach(([angle,shade],index)=>{const key=`${angle}/${shade}`;if(key!==last[index]){rows[index].push([time/1000,angle,shade]);last[index]=key}});
 return rows;
},step);

// A flip starts at the first sample whose angle left the rest angle, its shade changes at one sample, and it ends on the next multiple of 180.
function flipsOf(rows){
 const flips=[];
 rows.forEach((list,index)=>{
  let rest=list[0][1],shade=list[0][2],flip=null;
  for(const [time,angle,now] of list){
   if(!flip&&angle>rest)flip={cell:[Math.floor(index/3),index%3],start:time,from:shade,rest};
   if(flip&&now!==shade){flip.to=now;flip.shadeAt=time;shade=now}
   if(flip&&flip.edge===undefined&&angle>=flip.rest+90)flip.edge=time;
   if(flip&&angle===flip.rest+180){flip.end=time;rest=angle;flips.push(flip);flip=null}
  }
  expect(flip,`cell ${index} ends flat`).toBeNull();
 });
 return flips.sort((a,b)=>a.start-b.start);
}

test('the People tile replays the native flip sequence in the browser and closes its loop',async({page})=>{
 await boot(page);
 await expect(page.locator(cells)).toHaveCount(9);
 const {states,palette,loop}=await freeze(page);
 expect(states,'the cells animate by themselves').toEqual(Array(9).fill('running'));
 expect(new Set(palette.map(shade=>shade.join())).size).toBe(3);
 const rows=await timeline(page,5);
 // Between flips the face is flat; during a flip it only turns forward; and the shade is always one of the three, never a blend.
 for(const [index,list] of rows.entries()){
  expect(list.every(([,,shade])=>shade>=0),`cell ${index} shows only palette shades`).toBe(true);
  expect(list.every(([,angle],at)=>!at||angle>=list[at-1][1]),`cell ${index} turns one way`).toBe(true);
  expect(list.at(-1)[2],`cell ${index} ends on its opening shade`).toBe(list[0][2]);
 }
 const flips=flipsOf(rows);
 expect(flips).toHaveLength(29);
 const first=flips[0].start;
 expect(first,'the first flip starts 1.35 s into the loop').toBeCloseTo(1.35,1);
 // The first 23 are the recorded flips: the same cell, the same shades, the same spacing (5 ms sampling, 3.8 ms keyframe grid).
 native.flips.forEach((measured,index)=>{
  const flip=flips[index];
  expect(flip.cell,`flip ${index+1} cell`).toEqual(measured.cell);
  expect([flip.from,flip.to],`flip ${index+1} shades`).toEqual([measured.fromShade,measured.toShade]);
  expect(Math.abs(flip.start-first-(measured.firstChangedPts-native.flips[0].firstChangedPts)),`flip ${index+1} start`).toBeLessThan(.009);
 });
 // The recorded opening grid.
 const opening=rows.map(list=>list[0][2]);
 expect([opening.slice(0,3),opening.slice(3,6),opening.slice(6)]).toEqual(native.gridAtRest);
 // Every flip: the shade changes when the face is edge-on, and one turn takes 0.63 s.
 for(const flip of flips){
  expect(Math.abs(flip.shadeAt-flip.edge),`shade step against the edge-on sample of ${flip.cell}`).toBeLessThan(.012);
  expect(flip.end-flip.start).toBeGreaterThan(.61);expect(flip.end-flip.start).toBeLessThan(.64);
 }
 // The rules the native cadence follows: no cell twice in a row (also across the loop), at least 2.9 s before the same cell again.
 const order=flips.map(flip=>flip.cell.join());
 order.forEach((cell,index)=>expect(cell).not.toBe(order[(index+1)%order.length]));
 const shortest=Math.min(...native.cadence.sameCellGapsSeconds);
 for(const cell of new Set(order)){
  const times=flips.filter(flip=>flip.cell.join()===cell).map(flip=>flip.start);
  times.forEach((time,index)=>expect(index+1<times.length?times[index+1]-time:times[0]+loop/1000-time,`cell ${cell} repeats`).toBeGreaterThan(shortest-.01));
 }
 const intervals=flips.slice(1).map((flip,index)=>flip.start-flips[index].start);
 expect(Math.min(...intervals)).toBeGreaterThan(native.cadence.minIntervalSeconds-.01);
 expect(Math.max(...intervals)).toBeLessThan(native.cadence.maxIntervalSeconds+.01);
 expect(loop/1000/flips.length,'a flip about every 1.3 s').toBeCloseTo(native.cadence.meanIntervalSeconds,1);
});

// The native cell is squashed vertically about its own centre with no sideways growth; the neighbours and the stationary label do not move.
test('a turning cell squashes about its centre, stays in its box, and leaves the rest of the tile alone',async({page})=>{
 await boot(page);
 await freeze(page);
 const tile={x:24,y:278,width:210,height:210},screenshot=async()=>readScreenshot(await page.screenshot({clip:tile,animations:'allow'}));
 const start=await page.evaluate(()=>{const cell=window.peopleProbe.items[7];return Number(getComputedStyle(cell).getPropertyValue('--live-busy').trim().split(/\s+/)[0])*window.peopleProbe.animations[0].effect.getComputedTiming().duration});
 await page.evaluate(()=>window.peopleProbe.state(0));
 const rest=await screenshot();
 // Cell 7 (row 2, column 1) flips first. Its box is x 70..140, y 140..210 of the tile.
 const box={left:70,top:140,size:70};
 for(const lag of [30,60,90,125,200,330,500]){
  const [angle]=(await page.evaluate(ms=>window.peopleProbe.state(ms),start+lag))[7];
  const image=await screenshot(),{width,channels,pixels}=image;
  const blue=(x,y)=>pixels[(y*width+x)*channels+2];
  // Face height = how much of the column is blue (the mosaic behind a turning face is black; every shade has blue 255).
  let height=0,top=box.size,bottom=-1;
  for(let y=box.top;y<box.top+box.size;y++){const coverage=blue(box.left+35,y)/255;height+=coverage;if(coverage>.5){top=Math.min(top,y-box.top);bottom=Math.max(bottom,y-box.top)}}
  const expected=70*Math.abs(Math.cos(angle*Math.PI/180));
  expect(Math.abs(height-expected),`lag ${lag} ms at ${angle.toFixed(1)} deg: face ${height.toFixed(2)} px vs ${expected.toFixed(2)} px`).toBeLessThan(.8);
  if(height>4)expect(Math.abs(top-(box.size-1-bottom)),'the face closes symmetrically about the cell centre').toBeLessThanOrEqual(1);
  // Nothing outside the box changes: no overflow, no neighbour tilt, and the label stays.
  let changed=0;
  for(let y=0;y<tile.height;y++)for(let x=0;x<tile.width;x++){
   if(x>=box.left&&x<box.left+box.size&&y>=box.top&&y<box.top+box.size)continue;
   const at=(y*width+x)*channels;for(let c=0;c<3;c++)if(pixels[at+c]!==rest.pixels[at+c]){changed++;break}
  }
  expect(changed,`pixels outside the flipping cell at lag ${lag} ms`).toBe(0);
 }
});

test('the wide People tile runs its second nine cells half a loop behind the first nine',async({page})=>{
 await boot(page);
 await page.evaluate(async()=>{
  const {startLayout,setStartLayout}=await import('/src/start-density.js'),{resizeTile}=await import('/src/start-layout.js');
  const baseline=startLayout();setStartLayout(resizeTile(baseline,'people','wide',baseline));
 });
 await expect(page.locator(cells)).toHaveCount(18);
 expect(await page.locator('.native-people-mosaic').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(6);
 const {loop}=await freeze(page);
 const delays=await page.evaluate(()=>window.peopleProbe.animations.map(a=>a.effect.getComputedTiming().delay));
 expect(delays.slice(0,9)).toEqual(Array(9).fill(0));expect(delays.slice(9)).toEqual(Array(9).fill(-loop/2));
 // Cell n+9 shows at time t what cell n shows half a loop later.
 for(const time of [1000,5000,9000,14000,22000,31000,36000]){
  const state=await page.evaluate(ms=>window.peopleProbe.state(ms),time);
  const later=await page.evaluate(ms=>window.peopleProbe.state(ms),time+loop/2);
  for(let n=0;n<9;n++)expect(state[n+9],`cell ${n+9} at ${time} ms`).toEqual(later[n]);
 }
});

// The task switcher's Start card is a frozen clone. Rotation is its own property, so a clone check that reads only
// transform and background would pass with a cell stuck flat; this one reads rotate as well, with a cell mid-turn.
test('the Start card in the task switcher freezes a People cell mid-turn with its rotation and shade',async({page})=>{
 await boot(page);
 const start=page.locator('.home-pane-start .native-start');
 await start.evaluate(async element=>{
  const animations=element.getAnimations({subtree:true});animations.forEach(a=>a.pause());
  await Promise.all(animations.map(a=>a.ready));animations.forEach(a=>{a.currentTime=12700});
 });
 const pose=element=>[...element.querySelectorAll('.native-people-mosaic i')].map(cell=>{const style=getComputedStyle(cell);return [style.rotate,style.backgroundColor]});
 const original=await start.evaluate(pose);
 expect(original.filter(([rotate])=>/^x [\d.]+deg$/.test(rotate)&&Number(rotate.slice(2,-3))%180!==0),'one cell is part way through its turn').toHaveLength(1);
 const box=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
 expect(await page.locator('.task-card[data-task="start"] .native-start').evaluate(pose)).toEqual(original);
});

// The second nine cells start half a loop in (negative delay), so check the idle stop reaches them too: every cell ends flat.
test('after 30 s without input the wide People tile stops flat as well',async({page})=>{
 await page.clock.install({time:new Date('2026-12-11T09:00:00-08:00')});
 await boot(page);
 await page.evaluate(async()=>{
  const {startLayout,setStartLayout}=await import('/src/start-density.js'),{resizeTile}=await import('/src/start-layout.js');
  const baseline=startLayout();setStartLayout(resizeTile(baseline,'people','wide',baseline));
 });
 await expect(page.locator(cells)).toHaveCount(18);
 await page.clock.runFor(31000);
 await expect(page.locator('.native-start-grid')).toHaveAttribute('data-live-idle','true');
 await expect.poll(()=>page.locator(cells).evaluateAll(items=>items.every(item=>item.hasAttribute('data-tile-rest'))),{timeout:8000}).toBe(true);
 const rotations=await page.locator(cells).evaluateAll(items=>items.map(item=>getComputedStyle(item).rotate));
 expect(rotations.every(rotate=>/^(none|0deg|x (180|360|540)deg)$/.test(rotate)),rotations.join()).toBe(true);
});
