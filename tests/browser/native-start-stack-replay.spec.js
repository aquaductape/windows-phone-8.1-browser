import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {test,expect} from './phone.js';
import {replayRecording} from '../replay/runner.js';
import {setup} from '../replay/observed-setup.mjs';

const source=JSON.parse(readFileSync(new URL('../replay/fixtures/0b1b7deef408472f93a8861d2c32649b.json',import.meta.url)));
test.use({viewport:{width:608,height:884}});

const nativeDir=fileURLToPath(new URL(`../../reference-assets/emulator-recordings/${source.sourceDirectory}`,import.meta.url));

test('all14 literal0b contacts preserve the native recent-app stack, delayed resize templates and outside exit',async({page},info)=>{
 // The replay copies original frames from the ignored local recording; like the other replay checks, skip without it.
 test.skip(!existsSync(nativeDir),'original recording 0b1b7dee is not present locally');
 test.setTimeout(90000);
 const report=await replayRecording(page,source,{outputDir:info.outputPath('original0b'),nativeDir,setup});
 expect(report.errors).toEqual([]);expect(report.captureComplete).toBe(true);
 const post=report.checkpoints.filter(cp=>cp.stage==='post_input_observation');expect(post).toHaveLength(14);
 for(const[index,cp]of post.entries()){
  expect(cp.dom.editing[0]?.editing,cp.stepId).toBe(index>=8&&index<13?'true':'false');
  expect(cp.dom.panes.find(pane=>pane.classes.includes('home-pane-start')).scrollTop,cp.stepId).toBe(0);
  expect(cp.dom.selectedText,cp.stepId).toBe('');expect(cp.dom.canvasCount).toBe(0);
 }
 for(const[index,names]of [[3,['Battery Saver','Calendar','Start']],[4,['Battery Saver','Calendar','Start']],[5,['Battery Saver','Start']],[6,['Start']]]){
  expect(post[index].dom.taskCards.map(card=>card.caption)).toEqual(names);
  const center=post[index].dom.taskCards.reduce((a,b)=>Math.abs(a.rect.x-report.display.x-110)<Math.abs(b.rect.x-report.display.x-110)?a:b);
  expect(center.caption).toBe(['Start','Calendar','Battery Saver','Start'][index-3]);
 }
 for(const[index,width]of [[8,210],[9,210],[10,99],[11,432],[12,210],[13,210]]){
  const tile=post[index].dom.tiles.find(tile=>tile.label==='Phone');expect(Math.abs(tile.rect.width-width),post[index].stepId).toBeLessThanOrEqual(1);
 }
 for(const[step,width]of [['step-0011',210],['step-0012',99],['step-0013',432]]){
  const cp=report.checkpoints.find(cp=>cp.stepId===step&&cp.stage==='first_frame_after_input'),tile=cp.dom.tiles.find(tile=>tile.label==='Phone');
  expect(cp.domSampledAtMs-source.steps.find(s=>s.id===step).endMs,`${step} checkpoint must precede its70ms cut`).toBeLessThan(70);
  expect(Math.abs(tile.rect.width-width),`${step} keeps the old template before its cut`).toBeLessThanOrEqual(1);
 }
 const outside=report.checkpoints.find(cp=>cp.stepId==='step-0014'&&cp.stage==='first_frame_after_input');
 expect(outside.domSampledAtMs-source.steps[13].endMs).toBeLessThan(56.54);expect(outside.dom.editing[0].editing).toBe('true');
 await info.attach('original0b-summary',{body:JSON.stringify({captureComplete:report.captureComplete,dispatchTiming:report.dispatchTiming,checkpointCaptureBracket:report.checkpointCaptureBracket,contactTiming:report.contactTiming},null,2),contentType:'application/json'});
});
