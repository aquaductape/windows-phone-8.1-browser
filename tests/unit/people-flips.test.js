import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resumeLead} from '../../src/live-tile-idle.js';

// The People tile's schedule lives in src/start.css as one keyframes per cell. It replays the 23 flips
// measured in native recording 2d5b9dd6ada24820b7f114d8be8b7c71 (reference-assets/start-customization/
// people-tile-flips.json, built by people-tile-flips.py from the original frames and PTS), then closes the loop.
const css=readFileSync(new URL('../../src/start.css',import.meta.url),'utf8');
const native=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/people-tile-flips.json',import.meta.url),'utf8'));

// The element runs every `rotate` keyframe with one cubic-bezier; shade stops carry their own step-end.
const [,loopText,easing]=/\.native-people-mosaic i\{[^}]*animation:p0 ([\d.]+)s (cubic-bezier\([^)]+\)) infinite/.exec(css);
const loop=Number(loopText);
const keyframes=index=>{
 const open=`@keyframes p${index}{`,start=css.indexOf(open)+open.length;
 let depth=1,end=start;for(;depth;end++)depth+=css[end]==='{'?1:css[end]==='}'?-1:0;
 return css.slice(start,end-1);
};
const near=(actual,expected,tolerance,message)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${message}: ${actual} vs ${expected} (+-${tolerance})`);

// One cell's keyframes: `rotate` climbs 180 degrees per flip and holds between flips, `background` changes
// shade (step-end) at the edge-on instant. Offsets are fractions of the loop.
function cellFlips(index){
 const rotate=[],shades=[];
 for(const [,list,body] of keyframes(index).matchAll(/([\d.%,]+)\{([^{}]*)\}/g)){
  const offsets=list.split(',').map(value=>parseFloat(value)/100);
  const turn=/rotate:x (\d+)deg/.exec(body),shade=/background:var\(--p(\d)\)/.exec(body);
  if(turn)rotate.push({angle:Number(turn[1]),offsets,own:/animation-timing-function/.test(body)});
  if(shade)for(const offset of offsets)shades.push({offset,shade:Number(shade[1]),step:/animation-timing-function:step-end/.test(body)});
 }
 shades.sort((a,b)=>a.offset-b.offset);
 const count=Math.max(...rotate.map(rule=>rule.angle))/180,at=angle=>rotate.find(rule=>rule.angle===angle);
 const flips=[];
 for(let n=0;n<count;n++){
  const start=Math.max(...at(180*n).offsets),end=Math.min(...at(180*(n+1)).offsets),colour=shades[n+1];
  flips.push({cell:[Math.floor(index/3),index%3],start:start*loop,end:end*loop,half:colour.offset*loop,from:shades[n].shade,to:colour.shade});
 }
 return {flips,opening:shades[0].shade,closing:shades.at(-1).shade,rotate,shades};
}
const cells=Array.from({length:9},(_,index)=>cellFlips(index));
const flips=cells.flatMap(cell=>cell.flips).sort((a,b)=>a.start-b.start);
const first=flips[0].start;

test('the loop opens on the recorded grid, replays all 23 native flips, and ends where it began',()=>{
 assert.equal(flips.length,29);
 const grid=[[0,0,0],[0,0,0],[0,0,0]];
 cells.forEach((cell,index)=>{grid[Math.floor(index/3)][index%3]=cell.opening;assert.equal(cell.closing,cell.opening,`cell ${index} returns to its opening shade`)});
 assert.deepEqual(grid,native.gridAtRest,'the opening grid is the one recorded before the first touch');
 // Playing the first 23 flips in order reaches the grid recorded after the last native flip.
 const state=grid.map(row=>[...row]);
 flips.slice(0,23).forEach(flip=>{assert.equal(state[flip.cell[0]][flip.cell[1]],flip.from,'each flip starts from the shade the cell shows');state[flip.cell[0]][flip.cell[1]]=flip.to});
 assert.deepEqual(state,native.gridAfterLastFlip);
 flips.slice(23).forEach(flip=>{assert.equal(state[flip.cell[0]][flip.cell[1]],flip.from);state[flip.cell[0]][flip.cell[1]]=flip.to});
 assert.deepEqual(state,native.gridAtRest);
});

test('the first 23 flips are the native sequence: same cell, same shades, same spacing',()=>{
 near(first,resumeLead/1000,.004,'the first flip starts at the idle module\'s resume lead');
 native.flips.forEach((measured,index)=>{
  const flip=flips[index];
  assert.deepEqual(flip.cell,measured.cell,`flip ${index+1} cell`);
  assert.equal(flip.from,measured.fromShade,`flip ${index+1} from`);assert.equal(flip.to,measured.toShade,`flip ${index+1} to`);
  // Start times keep 2 decimals of a percent of the loop (3.8 ms).
  near(flip.start-first,measured.firstChangedPts-native.flips[0].firstChangedPts,.004,`flip ${index+1} start`);
 });
});

test('six closing flips restore the opening grid using the native rules',()=>{
 const closing=flips.slice(23),measured=native.cadence;
 assert.equal(new Set(closing.map(flip=>flip.cell.join())).size,6,'one flip per mismatched cell');
 const opening=native.gridAtRest.flat(),after=native.gridAfterLastFlip.flat();
 const expected=opening.map((shade,index)=>shade===after[index]?null:[Math.floor(index/3),index%3].join());
 assert.deepEqual(closing.map(flip=>flip.cell.join()).sort(),expected.filter(Boolean).sort());
 // Every interval, including the one across the loop boundary, lies in the native range; the 6 closing ones are measured values.
 const starts=flips.map(flip=>flip.start),gaps=starts.slice(1).map((time,index)=>time-starts[index]);
 gaps.push(loop-starts.at(-1)+first);
 for(const gap of gaps){assert.ok(gap>=measured.minIntervalSeconds-.004&&gap<=measured.maxIntervalSeconds+.004,`interval ${gap}`)}
 assert.deepEqual(gaps.slice(22,28).map(gap=>Math.round(gap*1000)/1000).map(gap=>gap.toFixed(2)),['1.42','1.06','1.89','0.81','1.57','1.24'].map(String));
});

test('cadence rules measured natively hold for the whole loop, across the loop boundary too',()=>{
 const measured=native.cadence;
 // A cell never flips twice in a row, and never flips again sooner than the shortest native same-cell gap.
 const order=flips.map(flip=>flip.cell.join());
 for(let index=0;index<order.length;index++)assert.notEqual(order[index],order[(index+1)%order.length],'no cell flips twice running');
 const seen=new Map();
 for(const flip of flips)seen.set(flip.cell.join(),[...seen.get(flip.cell.join())||[],flip.start]);
 for(const [cell,times] of seen){
  for(let index=0;index<times.length;index++){
   const gap=index+1<times.length?times[index+1]-times[index]:times[0]+loop-times[index];
   assert.ok(gap>=Math.min(...measured.sameCellGapsSeconds)-.004,`cell ${cell} flips again after ${gap} s`);
  }
  assert.ok(times.length>=2&&times.length<=4,`cell ${cell} flips ${times.length} times per loop`);
 }
 // Cadence: one flip about every 1.3 s (native 1.278 s over the measured 28 s).
 near(loop/flips.length,measured.meanIntervalSeconds,measured.meanIntervalSeconds*.1,'mean interval over the loop');
 // The shade never repeats; most steps lighten by one shade (accent > mid > light > accent), as natively (16 of 23).
 assert.ok(flips.every(flip=>flip.from!==flip.to));
 const forward=flips.filter(flip=>(flip.to-flip.from+3)%3===1).length/flips.length;
 near(forward,measured.shadeStepsForward/measured.flipCount,.08,'share of steps that move one shade forward');
 // Two flips overlap only when closer than one flip lasts (natively 2 of 22 pairs).
 const duration=flips[0].end-flips[0].start,overlaps=flips.slice(1).filter((flip,index)=>flip.start-flips[index].start<duration).length;
 assert.ok(overlaps>=1&&overlaps<=4,`${overlaps} overlapping pairs`);
});

// cubic-bezier(x1,y1,x2,y2)
function bezier([x1,y1,x2,y2]){
 return x=>{
  if(x<=0)return 0;if(x>=1)return 1;
  let low=0,high=1,t=x;
  for(let step=0;step<80;step++){
   const at=3*(1-t)**2*t*x1+3*(1-t)*t*t*x2+t**3;if(Math.abs(at-x)<1e-12)break;
   if(at<x)low=t;else high=t;t=(low+high)/2;
  }
  return 3*(1-t)**2*t*y1+3*(1-t)*t*t*y2+t**3;
 };
}
const curve=/cubic-bezier\(([^)]+)\)/.exec(easing)[1].split(',').map(Number),ease=bezier(curve);
const turn=flips[0].end-flips[0].start;

test('every flip has the measured shape: one turn of 0.63 s, the shade changes when the face is edge-on',()=>{
 for(const flip of flips){
  near(flip.end-flip.start,turn,.004,'turn duration');
  // The turn is a single eased 0-180 degree rotation; the edge-on instant (90 degrees) is where the shade steps.
  near(flip.half-flip.start,.13,.004,'shade step');
 }
 let low=0,high=1;for(let step=0;step<60;step++){const mid=(low+high)/2;if(ease(mid)<.5)low=mid;else high=mid}
 near(low*turn,flips[0].half-flips[0].start,.004,'the eased rotation reaches 90 degrees when the shade changes');
 // The rotation holds the face flat (a multiple of 180 degrees) between turns and the keyframes close the loop.
 for(const cell of cells){
  assert.deepEqual(cell.rotate.map(rule=>rule.angle),[...cell.rotate.keys()].map(n=>180*n));
  assert.ok(cell.rotate.every(rule=>!rule.own),'every rotate keyframe runs the element easing');
  assert.ok(cell.shades.every(stop=>stop.step),'every shade holds until its stop');
 }
});

// Compare the browser turn with the measured face heights. A native flip is a 70 px cell squashed vertically about
// its centre: height = 70 |cos(angle)|. The first changed frame follows the true start by about a guest frame, so each flip
// is shifted by its own start lag (0-40 ms; the native mean is about 20 ms).
test('the eased rotation reproduces the native face height frame by frame',()=>{
 const errors=[];
 for(const measured of native.flips){
  if(measured.cell.join()==='2,0')continue; // the stationary label crosses its measuring columns
  let best=Infinity;
  for(let lag=0;lag<=.04;lag+=.0005){
   const squares=measured.heights.map(([ms,height])=>(70*Math.abs(Math.cos(Math.PI*ease((ms/1000+lag)/turn)))-height)**2);
   best=Math.min(best,Math.sqrt(squares.reduce((a,b)=>a+b,0)/squares.length));
  }
  errors.push(best);
 }
 const mean=errors.reduce((a,b)=>a+b,0)/errors.length;
 assert.ok(mean<2.2,`mean error ${mean.toFixed(2)} px of a 70 px cell`);
 assert.ok(Math.max(...errors)<4.5,`worst flip ${Math.max(...errors).toFixed(2)} px`);
});

test('--live-busy lists exactly each flip\'s start and end, and the wide tile runs half a loop apart',()=>{
 for(let index=0;index<9;index++){
  const rule=new RegExp(`\\.native-people-mosaic i:nth-child\\(9n\\+${index+1}\\)\\{animation-name:p${index};--live-busy:([^;}]+)\\}`).exec(css);
  assert.ok(rule,`cell ${index+1} rule`);
  const list=rule[1].trim().split(/\s+/).map(Number),expected=cells[index].flips.flatMap(flip=>[flip.start/loop,flip.end/loop]);
  assert.equal(list.length,expected.length);
  list.forEach((value,at)=>near(value,expected[at],1e-9,`cell ${index+1} busy ${at}`));
 }
 const wide=/\.native-people-mosaic i:nth-child\(n\+10\)\{animation-delay:(-[\d.]+)s\}/.exec(css);
 assert.ok(wide,'cells beyond the ninth carry a phase');near(Number(wide[1]),-loop/2,1e-9,'half a loop');
 assert.ok(!/people-cell-flip|--cell-color|--next-color/.test(css),'the old uniform keyframes are gone');
});
