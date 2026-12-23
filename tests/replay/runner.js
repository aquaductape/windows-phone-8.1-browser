import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {planReplay,mapPoint,latenessSummary,isAppSourceUpdate,isHeldCheckpoint,copyVisualEvidence} from './plan.js';
import {readDomSummary} from './dom-summary.js';
import {readScreenshot} from '../browser/png-ink.js';
import {comparePixels,hashBgraPixels} from './pixels.js';
import {scheduleAbsolute} from './scheduler.js';
import {recordedMouseEvent,contactTimingSummary} from './input.js';

const safeError=error=>error?.stack||String(error);
const html=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/** Match the active browser contact to its source down event, rather than
 * allowing an unrelated later held contact to satisfy a delayed checkpoint. */
export function verifyHeldCheckpointContact(checkpoint,pointer,epochOrigin,replayInputSupported=true){
 const expected=checkpoint.contactStartVideoTimeMs;
 const observed=Number.isFinite(pointer?.contactDownEventEpochMs)&&Number.isFinite(epochOrigin)
  ?pointer.contactDownEventEpochMs-epochOrigin:null;
 const difference=Number.isFinite(expected)&&observed!==null?observed-expected:null;
 const timestampToleranceMs=.5;
 const reason=!replayInputSupported?'replay_input_unsupported':!Number.isFinite(expected)?'source_contact_start_unavailable'
  :!pointer||!Number.isInteger(pointer.buttons)||(pointer.buttons&1)!==1?'left_button_not_held'
   :observed===null?'active_pointerdown_unavailable'
    :Math.abs(difference)>=timestampToleranceMs?'contact_start_mismatch':null;
 return{matched:reason===null,reason,expectedContactStartVideoTimeMs:Number.isFinite(expected)?expected:null,
  observedContactStartVideoTimeMs:observed,startDifferenceMs:difference,timestampToleranceMs,
  explanation:'Match the active pointerdown source event time within the stated tolerance; unmatched contacts remain unmatched. This DOM observation does not establish the exact screenshot render time.'};
}

/** A released sample must still belong to this input's source release. */
export function verifyReleasedCheckpointContact(checkpoint,pointer,epochOrigin,replayInputSupported=true){
 const expected=checkpoint.releaseVideoTimeMs;
 const observed=Number.isFinite(pointer?.contactUpEventEpochMs)&&Number.isFinite(epochOrigin)
  ?pointer.contactUpEventEpochMs-epochOrigin:null;
 const difference=Number.isFinite(expected)&&observed!==null?observed-expected:null;
 const timestampToleranceMs=.5;
 const reason=!replayInputSupported?'replay_input_unsupported':!Number.isFinite(expected)?'source_contact_release_unavailable'
  :!pointer||pointer.buttons!==0?'pointer_not_released'
   :observed===null?'pointerup_unavailable'
    :Math.abs(difference)>=timestampToleranceMs?'contact_release_mismatch':null;
 return{matched:reason===null,reason,expectedReleaseVideoTimeMs:Number.isFinite(expected)?expected:null,
  observedReleaseVideoTimeMs:observed,releaseDifferenceMs:difference,timestampToleranceMs,
  explanation:'Match the latest observed pointerup source event time while no pointer button is pressed. This DOM observation does not establish animation completion or the exact screenshot render time.'};
}

/** Own a fresh BrowserContext per fixture. No app imports, production hooks,
 * virtual clock, path interpolation, coordinate clamping, or screenshot baseline.
 * setup(page, fixture) may reconstruct explicitly documented preconditions; its
 * returned metadata is written verbatim alongside the fresh-context caveat.
 */
export async function replayRecording(page,fixture,{outputDir,nativeDir,setup,signal,runtime={mode:'caller-owned'}}={}) {
 await mkdir(outputDir,{recursive:true});
 const errors=[],pending=[],dispatches=[],checkpoints=[],sourceUpdates=[],sourceMessages=[],capturedImages=[],mainFrameNavigations=[];
 let monitoring=false;
 page.on('framenavigated',frame=>{
  if(monitoring&&frame===page.mainFrame())mainFrameNavigations.push({time:Date.now(),url:frame.url()});
 });
 page.on('websocket',socket=>socket.on('framereceived',event=>{
  try{
   const message=JSON.parse(String(event.payload));
   if(message.type==='update'||message.type==='full-reload')sourceMessages.push({time:Date.now(),type:message.type,path:message.path,updates:message.updates});
   if(isAppSourceUpdate(message,new URL(page.url()).pathname))sourceUpdates.push({time:Date.now(),type:message.type,path:message.path,updates:message.updates});
  }catch{}
 }));
 page.on('pageerror',error=>errors.push({kind:'pageerror',message:error.message}));
 page.on('console',message=>{
  if(message.type()==='error'||message.type()==='warning'&&/\[[A-Z][A-Z0-9_]+\]/.test(message.text()))errors.push({kind:message.type(),message:message.text()});
 });
 // Observe before application capture listeners can stopImmediatePropagation
 // (Action Center owns its release at window capture). Observation is passive.
 await page.addInitScript(()=>{
  window.__nativeReplayEvents=[];
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','click'])window.addEventListener(type,event=>{
   const receiptTimeStamp=performance.now();
   window.__nativeReplayEvents.push({type,x:event.clientX,y:event.clientY,buttons:event.buttons,pointerId:event.pointerId,
    eventTimeStamp:event.timeStamp,eventEpochMs:performance.timeOrigin+event.timeStamp,receiptTimeStamp,
    time:performance.timeOrigin+receiptTimeStamp,target:event.target.closest?.('[aria-label]')?.getAttribute('aria-label')||event.target.className});
  },{capture:true,passive:true});
 });
 await page.goto('/');
 // Recorded Back and Start presses land on the emulator skin's buttons, in a taller area than the phone's own bar.
 // Give the bar everything below the native 800 px display: 84 px in the 884 px replay viewport.
 await page.evaluate(()=>document.documentElement.style.setProperty('--navigation-bar-row',`${innerHeight-800}px`));
 await page.evaluate(()=>document.fonts.ready);
 await page.locator('.native-start-phone').waitFor();
 const reconstructedSetup=setup?await setup(page,fixture):null;
 await page.locator('.home-pane-start').evaluate((el,top)=>{el.scrollTop=top},fixture.initial.startScrollTop);
 await page.waitForTimeout(80);
 const initialTimeOrigin=await page.evaluate(()=>performance.timeOrigin);
 const environment=await page.evaluate(()=>({userAgent:navigator.userAgent,devicePixelRatio,viewport:{width:innerWidth,height:innerHeight},reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches}));
 monitoring=true;
 const display=await page.locator('.display').boundingBox();
 if(!display||display.width!==480||display.height!==800)throw new Error(`Expected native 480x800 content rect, got ${JSON.stringify(display)}`);
 const cdp=await page.context().newCDPSession(page);
 // Verify raw skin coordinates hit the observed physical glyph's real button;
 // never replace a path/hold with a semantic center click.
 const hardwareVerification=[];
 for(const step of fixture.steps.filter(s=>s.mapping?.space==='observed_emulator_hardware_pixels')){
  for(const point of [step.points[0],step.points.at(-1)]){
   const position=mapPoint(point,display,fixture.nativeViewport);
   const hit=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('.navigation-bar button')?.getAttribute('aria-label'),position);
   if(hit!==step.mapping.button)throw new Error(`Recorded hardware coordinate does not hit ${step.mapping.button}: ${step.id} ${JSON.stringify(position)} hit ${hit}`);
   hardwareVerification.push({stepId:step.id,nativePoint:point,mappedPoint:position,button:hit});
  }
 }
 // Explicitly documented setup is observed, then discarded before the original
 // timeline. Its contacts must never satisfy a recorded contact's down/up pair.
 const setupEventsDiscarded=await page.evaluate(()=>{
  const count=window.__nativeReplayEvents.length;window.__nativeReplayEvents=[];return count;
 });
 const events=planReplay(fixture),start=performance.now()+200,epochOrigin=Date.now()+200;
 async function capture(event,requestedAtMs){
  const cp=event.checkpoint,legacy=['before_input','first_frame_after_input','post_input_observation'].includes(cp.stage);
  const key=`${event.stepId}-${cp.stage}${legacy?'':`${isHeldCheckpoint(cp.stage)?`-contact${cp.contactIndex}`:''}-frame${cp.frameIndex}`}`;
  const row={stepId:event.stepId,...(event.stepVisualTargetIds?{stepVisualTargetIds:event.stepVisualTargetIds}:{}),
   ...cp,requestedAtMs,replayInputSupported:event.replayInputSupported,
   timingCaveat:'Screenshot and DOM are asynchronous real-browser captures; request/response brackets are measured, not exact source-frame synchronization.'};
  checkpoints.push(row);
  // Independent CDP calls do not pause the absolute-time input scheduler. The
  // resulting brackets expose renderer/PNG overhead instead of shifting input.
  const screenshot=cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true,optimizeForSpeed:true,
   captureBeyondViewport:false,clip:{...display,scale:1}}).then(result=>({buffer:Buffer.from(result.data,'base64'),responseAtMs:performance.now()-start}));
  const dom=cdp.send('Runtime.evaluate',{expression:`(()=>{
   const summary=(${readDomSummary.toString()})();
   const history=window.__nativeReplayEvents||[];
   const pointer=history.findLast(event=>['pointerdown','pointermove','pointerup','pointercancel'].includes(event.type));
   const down=pointer?history.findLast(event=>event.type==='pointerdown'&&event.pointerId===pointer.pointerId):null;
   const up=pointer?history.findLast(event=>event.type==='pointerup'&&event.pointerId===pointer.pointerId):null;
   return{summary,pointer:pointer?{type:pointer.type,buttons:pointer.buttons,x:pointer.x,y:pointer.y,pointerId:pointer.pointerId,
    eventTimeStamp:pointer.eventTimeStamp,receiptTimeStamp:pointer.receiptTimeStamp,
    contactDownEventEpochMs:down?.eventEpochMs??null,contactDownEventTimeStamp:down?.eventTimeStamp??null,
    contactDownReceiptTimeStamp:down?.receiptTimeStamp??null,
    contactUpEventEpochMs:up?.eventEpochMs??null,contactUpEventTimeStamp:up?.eventTimeStamp??null,
    contactUpReceiptTimeStamp:up?.receiptTimeStamp??null}:null};
  })()`,returnByValue:true})
   .then(result=>({value:result.result.value,error:result.exceptionDetails,responseAtMs:performance.now()-start}));
  const [shot,state]=await Promise.all([screenshot,dom]);
  row.screenshotResponseAtMs=shot.responseAtMs;row.domResponseAtMs=state.responseAtMs;
  row.dom=state.value?.summary;row.browserPointerState=state.value?.pointer??null;
  if(isHeldCheckpoint(cp.stage)){
   row.browserHeldContact=verifyHeldCheckpointContact(cp,row.browserPointerState,epochOrigin,event.replayInputSupported);
   row.browserContactHeldAtDomSample=row.browserHeldContact.matched;
  }
  if(cp.stage==='after_release'){
   row.browserReleasedContact=verifyReleasedCheckpointContact(cp,row.browserPointerState,epochOrigin,event.replayInputSupported);
   row.browserContactReleasedAtDomSample=row.browserReleasedContact.matched;
  }
  if(state.error){row.domError=state.error;errors.push({kind:'dom',stepId:event.stepId,message:state.error.text})}
  if(row.dom)row.domSampledAtMs=row.dom.timeOrigin+row.dom.performanceNow-epochOrigin;
  row.browserImage=`${key}-browser.png`;
  capturedImages.push({row,key,buffer:shot.buffer});
 }
 await scheduleAbsolute(events,{origin:start,signal,dispatch(event,dispatchedAtMs){
   if(event.kind==='checkpoint'){
    pending.push(capture(event,dispatchedAtMs).catch(error=>errors.push({kind:'checkpoint',stepId:event.stepId,message:safeError(error)})));
   }else{
    const position=mapPoint(event.point,display,fixture.nativeViewport);
    const row={stepId:event.stepId,pointIndex:event.pointIndex,type:event.type,
     scheduledAtMs:event.atMs,eventTimestampSeconds:(epochOrigin+event.atMs)/1000,dispatchedAtMs,latenessMs:dispatchedAtMs-event.atMs,...position};
    dispatches.push(row);
    pending.push(cdp.send('Input.dispatchMouseEvent',recordedMouseEvent(event,display,fixture.nativeViewport,epochOrigin))
     .then(()=>{row.acknowledgedAtMs=performance.now()-start})
     .catch(error=>errors.push({kind:'input',stepId:event.stepId,pointIndex:event.pointIndex,message:safeError(error)})));
   }
 }});
 await Promise.all(pending);
 const finalBrowserState=await page.evaluate(()=>({events:window.__nativeReplayEvents||[],timeOrigin:performance.timeOrigin}));
 const receivedEvents=finalBrowserState.events;
 for(const event of receivedEvents){event.replayTimeMs=event.time-epochOrigin;event.eventReplayTimeMs=event.eventEpochMs-epochOrigin}
 await cdp.detach();
 // PNG decoding, source-hash verification and pixel comparisons are CPU work.
 // Run them only after input ends so they cannot delay recorded path samples.
 for(const {row,key,buffer} of capturedImages){
  try{
   await writeFile(path.join(outputDir,row.browserImage),buffer);
   const nativePath=path.join(nativeDir,'frames',`${String(row.frameIndex).padStart(8,'0')}.png`);
   let native;
   try{native=await readFile(nativePath)}catch(error){if(error.code!=='ENOENT')throw error;row.nativeImageMissing=true;continue}
   const nativePixels=readScreenshot(native);
   row.nativePixelSha256=hashBgraPixels(nativePixels);row.nativePixelsVerified=row.nativePixelSha256===row.pixelSha256;
   if(!row.nativePixelsVerified)throw new Error(`Original native pixel hash differs at frame ${row.frameIndex}`);
   row.nativeImage=`${key}-native.png`;await writeFile(path.join(outputDir,row.nativeImage),native);
   row.pixelDifference=comparePixels(nativePixels,readScreenshot(buffer));
  }catch(error){errors.push({kind:'pixel_comparison',stepId:row.stepId,message:safeError(error)})}
 }
 checkpoints.sort((a,b)=>a.videoTimeMs-b.videoTimeMs);
 const timeOriginUnchanged=initialTimeOrigin===finalBrowserState.timeOrigin&&checkpoints.every(cp=>cp.dom?.timeOrigin===initialTimeOrigin);
 const report={schemaVersion:1,recordingId:fixture.recordingId,sourceDirectory:fixture.sourceDirectory,
  sourceScenarioSha256:fixture.sourceSha256,nativeViewport:fixture.nativeViewport,display,
  initial:fixture.initial,...copyVisualEvidence(fixture),reconstructedSetup,quality:fixture.quality,runtime,environment,replayEpochOriginMs:epochOrigin,
  inputObserver:{installation:'page-init-before-application',capture:true,passive:true,setupEventsDiscarded},
  limitations:[
   'Host observations are not guest-processing acknowledgements.',
   'Fresh browser history omits any native app stack that existed before recording unless explicitly reconstructed by setup.',
   'Every recorded point and duration is dispatched without resampling; CDP timestamps preserve original event time. Browser coalescing, dispatch lateness and DOM receipt timing are measured separately.',
   'Checkpoint screenshots and DOM reads have recorded capture brackets; completion is not an assertion of visual or timing parity.',
   'Full-display RGB differences include dynamic clocks, mock content, tile phases, and unknown preconditions; no threshold is a pass condition.'
  ],hardwareVerification,unsupported:fixture.steps.filter(s=>s.unsupported).map(s=>({stepId:s.id,reason:s.unsupported})),
  dispatchTiming:latenessSummary(dispatches.map(d=>d.latenessMs)),
  contactTiming:contactTimingSummary(fixture,dispatches,receivedEvents),
  checkpointRequestTiming:latenessSummary(checkpoints.map(cp=>cp.requestedAtMs-cp.videoTimeMs)),
  checkpointCaptureBracket:latenessSummary(checkpoints.map(cp=>cp.screenshotResponseAtMs-cp.requestedAtMs)),
  heldCheckpointCoverage:{expected:events.filter(event=>event.kind==='checkpoint'&&isHeldCheckpoint(event.checkpoint.stage)).length,
   sampledWhileHeld:checkpoints.filter(cp=>isHeldCheckpoint(cp.stage)&&cp.browserContactHeldAtDomSample===true).length,
   unsupportedInputs:checkpoints.filter(cp=>isHeldCheckpoint(cp.stage)&&cp.replayInputSupported===false).length,
   contactIdentityMismatches:checkpoints.filter(cp=>cp.browserHeldContact?.reason==='contact_start_mismatch').length,
   explanation:'The passive browser observer must report a pressed left button belonging to the recorded contact, matched by its pointerdown source event time. Screenshot timing remains bounded by its asynchronous request/response bracket.'},
  postReleaseCheckpointCoverage:{expected:events.filter(event=>event.kind==='checkpoint'&&event.checkpoint.stage==='after_release').length,
   sampledAfterMatchingRelease:checkpoints.filter(cp=>cp.stage==='after_release'&&cp.browserContactReleasedAtDomSample===true).length,
   unsupportedInputs:checkpoints.filter(cp=>cp.stage==='after_release'&&cp.replayInputSupported===false).length,
   contactIdentityMismatches:checkpoints.filter(cp=>cp.browserReleasedContact?.reason==='contact_release_mismatch').length,
   explanation:'The passive browser observer must report no pressed buttons and the matching source pointerup. These samples inspect release recovery without asserting that an animation is complete.'},
  sourceMessages,sourceUpdates,mainFrameNavigations,initialTimeOrigin,finalTimeOrigin:finalBrowserState.timeOrigin,timeOriginUnchanged,
  validWithoutHmr:sourceUpdates.length===0&&mainFrameNavigations.length===0&&timeOriginUnchanged,
  errors,checkpoints,dispatches,receivedEvents};
 report.captureComplete=checkpoints.length===fixture.steps.reduce((n,s)=>n+s.checkpoints.length,0)
  &&report.contactTiming.missingDowns===0&&report.contactTiming.missingUps===0
  &&checkpoints.every(cp=>cp.browserImage&&cp.nativeImage&&cp.nativePixelsVerified&&!cp.domError
   &&(!isHeldCheckpoint(cp.stage)||cp.browserContactHeldAtDomSample===true)
   &&(cp.stage!=='after_release'||cp.browserContactReleasedAtDomSample===true))
  &&report.unsupported.length===0&&errors.length===0&&report.validWithoutHmr;
 await writeFile(path.join(outputDir,'report.json'),JSON.stringify(report,null,2));
 await writeFile(path.join(outputDir,'comparison.html'),comparisonHtml(report));
 return report;
}

function comparisonImage(file,label,missing) {
 const image=file?`<a href="${html(file)}"><img src="${html(file)}" alt="${label} checkpoint at original size"></a>`:missing;
 return `<figure><div class="original-image">${image}</div><figcaption>${label}</figcaption></figure>`;
}

function comparisonHtml(report){
 return`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Native replay ${html(report.recordingId)}</title>
 <style>body{font:14px system-ui;background:#151515;color:#eee;margin:24px}header{max-width:1040px}article{margin:32px 0;border-top:1px solid #555;padding-top:12px}.pair{display:flex;flex-wrap:wrap;gap:16px;align-items:start}.pair figure{margin:0;max-width:100%;min-width:0}.original-image{overflow-x:auto}.original-image img{display:block}pre{max-width:1000px;max-height:300px;overflow:auto;background:#222;padding:12px}summary{cursor:pointer}a{color:#8bb8ff}</style>
 <header><h1>Recorded native input replay</h1><p>${html(report.recordingId)}</p><p><strong>Diagnostic comparison, not a fidelity pass.</strong> Each native PNG is an original captured checkpoint. Browser screenshots use measured asynchronous capture brackets.</p><p>${html(report.initial.caveat)}</p><pre>${html(JSON.stringify({runtime:report.runtime,quality:report.quality,reconstructedSetup:report.reconstructedSetup,dispatchTiming:report.dispatchTiming,contactTiming:report.contactTiming,checkpointCaptureBracket:report.checkpointCaptureBracket,heldCheckpointCoverage:report.heldCheckpointCoverage,postReleaseCheckpointCoverage:report.postReleaseCheckpointCoverage,timeOriginUnchanged:report.timeOriginUnchanged,mainFrameNavigations:report.mainFrameNavigations,errors:report.errors,unsupported:report.unsupported},null,2))}</pre><a href="report.json">Full DOM, input, timing and provenance report</a></header>
 ${report.visualTargets?.length?`<details><summary>Recorded visual targets</summary><pre>${html(JSON.stringify({visualTargets:report.visualTargets,visualProbeComparison:report.visualProbeComparison},null,2))}</pre></details>`:''}
 ${report.checkpoints.map(cp=>`<article><h2>${html(cp.stepId)} · ${html(cp.stage)} · native f${cp.frameIndex} at ${cp.videoTimeMs.toFixed(2)}ms</h2><p>Browser request ${cp.requestedAtMs.toFixed(2)}ms; screenshot response ${cp.screenshotResponseAtMs?.toFixed(2)}ms. RGB mean difference ${cp.pixelDifference?.meanAbsoluteRgbDifference.toFixed(2)??'unavailable'}.</p>${cp.visualProbe?`<details open><summary>Measured source region</summary><pre>${html(JSON.stringify(cp.visualProbe,null,2))}</pre></details>`:''}<div class="pair">${comparisonImage(cp.nativeImage,'Native source','Native frame not exported')}${comparisonImage(cp.browserImage,'Replayed browser','Browser frame not captured')}</div><details><summary>DOM and comparison metadata</summary><pre>${html(JSON.stringify(cp,null,2))}</pre></details></article>`).join('')}`;
}
