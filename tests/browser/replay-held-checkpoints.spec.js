import {readFile} from 'node:fs/promises';
import {test,expect} from './phone.js';
import {replayRecording} from '../replay/runner.js';

test('replay saves separate checkpoints while a held pointer moves, before releasing it',async({page},info)=>{
 // A synthetic input surface isolates the runner contract from the app's tile
 // implementation. Native pixels are deliberately absent; no parity is claimed.
 await page.route('**/',route=>route.fulfill({contentType:'text/html',body:`<!doctype html>
  <style>body{margin:0}.display{width:480px;height:800px}.tile{width:400px;height:300px;background:#333}</style>
  <main class="phone native-start-phone"><div class="home-pane-start"><div class="display">
   <div class="tile"><h1>Released</h1></div>
  </div></div></main>
  <script>
   const tile=document.querySelector('.tile'),title=document.querySelector('h1');
   function update(event){if(event.buttons===1){title.textContent='Held at '+event.clientX;tile.style.background=event.clientX<200?'#a22':'#2a2';}}
   tile.addEventListener('pointerdown',event=>{tile.setPointerCapture(event.pointerId);update(event);});
   tile.addEventListener('pointermove',update);
   tile.addEventListener('pointerup',()=>{title.textContent='Released';tile.style.background='#333';});
  </script>`}));
 const held=(time,index,x)=>({stage:'during_contact',videoTimeMs:time,frameIndex:index,sourcePts:String(time*10000),sourceTimeBase:'1/10000000',
  pixelSha256:'synthetic-no-native-pixel-hash',contactIndex:0,contactStartVideoTimeMs:200,contactEndVideoTimeMs:2000,contactOffsetMs:time-200,
  pointerState:{buttons:1,x,y:160,source:'last_observed_contact_point'},selectionReasons:['periodic_held_sample'],exactPixelEqualityExpected:false});
 const fixture={schemaVersion:1,recordingId:'held-checkpoint-regression',sourceDirectory:'synthetic-test',sourceSha256:'synthetic-test',
  nativeViewport:{width:480,height:800},quality:{},initial:{startScrollTop:0,caveat:'Synthetic held capture regression; no native reference or fidelity assertion.'},
  steps:[{id:'held-contact',startMs:200,endMs:2000,button:'left',mapping:{space:'native_display_pixels'},
   points:[[120,160,0],[120,160,200],[280,160,850],[280,160,1800]],checkpoints:[held(600,60,120),held(1400,140,280)]}]};
 const roi={x:110,y:150,width:20,height:20},targetId='synthetic-held-control';
 fixture.visualTargets=[{id:targetId,roi}];
 fixture.steps[0].visualTargetIds=[targetId];
 fixture.steps[0].checkpoints[0].visualProbe={targetId,roi};
 const outputDir=info.outputPath('held-report');
 const report=await replayRecording(page,fixture,{outputDir,nativeDir:info.outputPath('unused-native')});
 expect(report.visualTargets).toEqual(fixture.visualTargets);
 expect(report.checkpoints[0]).toMatchObject({stepVisualTargetIds:[targetId],visualProbe:{targetId,roi}});
 const review=await readFile(info.outputPath('held-report/comparison.html'),'utf8');
 expect(review).toContain('Measured source region');
 expect(review).toContain(targetId);
 expect(report.errors).toEqual([]);
 expect(report.checkpoints).toHaveLength(2);
 expect(report.checkpoints.map(cp=>cp.browserPointerState)).toEqual([
  expect.objectContaining({buttons:1,x:report.display.x+120,y:report.display.y+160,type:'pointermove'}),
  expect.objectContaining({buttons:1,x:report.display.x+280,y:report.display.y+160,type:'pointermove'})
 ]);
 expect(report.checkpoints.map(cp=>cp.dom.headings)).toEqual([['Held at 120'],['Held at 280']]);
 expect(report.checkpoints.every(cp=>cp.browserContactHeldAtDomSample&&cp.domSampledAtMs<2000)).toBe(true);
 expect(report.checkpoints.every(cp=>cp.browserHeldContact.matched&&cp.browserHeldContact.reason===null
  &&Math.abs(cp.browserHeldContact.observedContactStartVideoTimeMs-200)<.5)).toBe(true);
 expect(report.heldCheckpointCoverage).toMatchObject({expected:2,sampledWhileHeld:2});
 expect(new Set(report.checkpoints.map(cp=>cp.browserImage)).size).toBe(2);
 const images=await Promise.all(report.checkpoints.map(cp=>readFile(`${outputDir}/${cp.browserImage}`)));
 expect(images[0].equals(images[1])).toBe(false);
 expect(report.receivedEvents.filter(event=>event.type==='pointerup')).toHaveLength(1);
 expect(report.dispatches.map(event=>event.scheduledAtMs)).toEqual([200,400,1050,2000]);
 expect(report.captureComplete).toBe(false); // Missing native images remain explicit.
});

test('hardware-area holds and post-release frames retain separate images and the correct contact phase',async({page},info)=>{
 // The explicit Back mapping belongs to this synthetic surface. It does not
 // identify an unreviewed native skin interaction by its coordinates alone.
 await page.route('**/',route=>route.fulfill({contentType:'text/html',body:`<!doctype html>
  <style>body,h1{margin:0}.display{width:480px;height:800px;background:#333}.navigation-bar{position:absolute;left:20px;top:820px}.navigation-bar button{width:80px;height:44px}</style>
  <main class="phone native-start-phone"><div class="home-pane-start"><div class="display"><h1>Idle</h1></div></div>
   <nav class="navigation-bar"><button aria-label="Back">Back</button></nav>
  </main>
  <script>
   const button=document.querySelector('button'),display=document.querySelector('.display'),title=document.querySelector('h1');
   button.addEventListener('pointerdown',event=>{button.setPointerCapture(event.pointerId);title.textContent='Hardware held';display.style.background='#a22';});
   button.addEventListener('pointerup',()=>{
    title.textContent='Released';display.style.background='#333';
    setTimeout(()=>{title.textContent='Early release motion';display.style.background='#2a2';},80);
    setTimeout(()=>{title.textContent='Late release motion';display.style.background='#22a';},600);
   });
  </script>`}));
 const source=(stage,time,index)=>({stage,videoTimeMs:time,frameIndex:index,sourcePts:String(time*10000),sourceTimeBase:'1/10000000',
  pixelSha256:'synthetic-no-native-pixel-hash',exactPixelEqualityExpected:false});
 const held={...source('during_frame_contact',650,65),contactIndex:0,contactStartVideoTimeMs:200,contactEndVideoTimeMs:1200,contactOffsetMs:450,
  contactScope:'emulator_frame',coordinateSpace:'native_display_relative_emulator_skin_pixels',
  pointerState:{buttons:1,x:60,y:840,source:'last_observed_contact_point'},selectionReasons:['periodic']};
 const released=(time,index)=>({...source('after_release',time,index),releaseVideoTimeMs:1200,releaseOffsetMs:time-1200,
  observationEndVideoTimeMs:2200,selectionReasons:['periodic']});
 const fixture={schemaVersion:1,recordingId:'hardware-release-checkpoint-regression',sourceDirectory:'synthetic-test',sourceSha256:'synthetic-test',
  nativeViewport:{width:480,height:800},quality:{},initial:{startScrollTop:0,caveat:'Synthetic phase regression; no native reference or fidelity assertion.'},
  steps:[{id:'hardware-contact',startMs:200,endMs:1200,button:'left',mapping:{space:'observed_emulator_hardware_pixels',button:'Back'},
   points:[[60,840,0],[60,840,200],[60,840,1000]],checkpoints:[held,released(1500,150),released(2100,210)]}]};
 const outputDir=info.outputPath('phase-report');
 const report=await replayRecording(page,fixture,{outputDir,nativeDir:info.outputPath('unused-native')});
 expect(report.errors).toEqual([]);
 expect(report.hardwareVerification).toHaveLength(2);
 expect(report.checkpoints).toHaveLength(3);
 expect(report.checkpoints.map(cp=>cp.dom.headings)).toEqual([['Hardware held'],['Early release motion'],['Late release motion']]);
 const [heldResult,...releaseResults]=report.checkpoints;
 expect(heldResult.contactScope).toBe('emulator_frame');
 expect(heldResult.browserHeldContact).toMatchObject({matched:true,reason:null});
 expect(heldResult.browserContactHeldAtDomSample).toBe(true);
 expect(heldResult.browserPointerState).toMatchObject({buttons:1,x:60,y:840});
 expect(releaseResults.every(cp=>cp.browserContactReleasedAtDomSample&&cp.browserReleasedContact.matched&&cp.browserReleasedContact.reason===null)).toBe(true);
 expect(releaseResults.every(cp=>cp.browserPointerState.buttons===0&&Math.abs(cp.browserReleasedContact.observedReleaseVideoTimeMs-1200)<.5)).toBe(true);
 expect(new Set(report.checkpoints.map(cp=>cp.browserImage)).size).toBe(3);
 const images=await Promise.all(report.checkpoints.map(cp=>readFile(`${outputDir}/${cp.browserImage}`)));
 expect(images[0].equals(images[1])).toBe(false);
 expect(images[1].equals(images[2])).toBe(false);
 expect(report.dispatches.map(event=>event.scheduledAtMs)).toEqual([200,400,1200]);
 expect(report.receivedEvents.filter(event=>event.type==='pointerup')).toHaveLength(1);
 expect(report.captureComplete).toBe(false); // Missing native images remain explicit.
});
