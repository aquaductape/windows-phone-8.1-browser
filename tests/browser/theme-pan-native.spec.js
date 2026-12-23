import {readFileSync} from 'node:fs';
import {test,expect,boot,settled,navigationButton} from './phone.js';
import {readScreenshot} from './png-ink.js';
import {replayPointerPath} from './replay-pointer-path.js';
import {installThemePanClock,advanceThemePan} from './theme-pan-clock.js';
const evidence=JSON.parse(readFileSync(new URL('../fixtures/measurements/theme-resume-audit/pan-source-pixels.json',import.meta.url)));
const load=id=>JSON.parse(readFileSync(new URL(`../replay/fixtures/${id}.json`,import.meta.url)));
const ba=load('ba3f24e38cee4f8ea1fbb983f4a9a233'),six=load('6cbe8e249c894c7894bcd6ea7e19f350');
function anchor(image,kind){
 const {pixels,width,channels}=image,found=[];
 for(let y=194;y<800;y++){
  let count=0;for(let x=kind==='square'?30:185;x<(kind==='square'?180:295);x++){
   const at=(y*width+x)*channels,[r,g,b]=pixels.subarray(at,at+3);
   if(kind==='square'?r===61&&g===61&&b===61:r>=115&&r<=145&&r===g&&r===b)count++;
  }
  if(count>(kind==='square'?120:60))found.push(y);
 }
 const runs=[];for(const y of found){const last=runs.at(-1);if(last&&last.at(-1)===y-1)last.push(y);else runs.push([y])}
 return runs.find(run=>run.length>=3)?.[0];
}
for(const [name,source,number,initial,frames,tolerance]of[
 ['slow BA16',ba,16,0,[4681,4688,4695,4703,4705,4707,4709,4711],16],
 ['held BA17',ba,17,287,[4795,4803,4810,4817,4824],12],
 ['fast BA26 coast',ba,26,0,[6746,6748,6750,6752,6754,6756,6761,6770,6784,6816],12],
 ['independent6c21',six,21,0,[5990,6004,6011],18]
])test(`Theme actual ${name} follows original intermediate pan pixels instead of painting its final position early`,async({page},info)=>{
 await boot(page,'/?inspect=settings&view=theme');await settled(page);
 await page.evaluate(async({initial,more})=>{const{setMoreTiles}=await import('/src/start-density.js');setMoreTiles(more);document.querySelector('.native-settings-scroll').scrollTop=initial},{initial,more:number===26||source===six});
 await installThemePanClock(page);const step=source.steps[number-1];
 await replayPointerPath(page,step.points.map(([x,y,t])=>[t,x,y]));
 const measured=[];
 for(const frame of frames){
  const sample=evidence.samples.find(row=>row.frameIndex===frame),kind=sample.square.length&&sample.square[0][0]>194?'square':'grip',expected=sample[kind][0][0];
  await advanceThemePan(page,sample.afterDownMs);
  const actual=anchor(readScreenshot(await page.locator('.display').screenshot()),kind);measured.push({frame,expected,actual});
  expect(Number.isFinite(actual),`source${frame} ${kind} exists`).toBe(true);
  expect(Math.abs(actual-expected),`source${frame} ${kind}; source presentation interval bound`).toBeLessThanOrEqual(tolerance);
 }
 await info.attach('source-and-runtime-pan-anchors',{body:JSON.stringify(measured),contentType:'application/json'});
});

test('Theme pending presentation and coast cannot write after physical Start makes the route inert',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');await settled(page);await installThemePanClock(page);
 await replayPointerPath(page,ba.steps[25].points.map(([x,y,t])=>[t,x,y]));await advanceThemePan(page,25,true);
 const scroll=page.locator('.native-setting-theme .native-settings-scroll'),surface=scroll.locator(':scope>.native-settings-body'),before=await scroll.evaluate(node=>node.scrollTop);
 await navigationButton(page,'Start').click();await page.waitForTimeout(0);await advanceThemePan(page,900,true);
 expect(await scroll.evaluate(node=>node.scrollTop)).toBe(before);
 expect(await surface.evaluate(node=>[node.style.translate,node.style.scale,node.style.transformOrigin])).toEqual(['','','']);
});
