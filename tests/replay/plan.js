// Test-only source compiler. Never imports the application or trusts the
// scenario's visual-classifier labels as application state.
export const firstFourRecordingIds = [
 '54e4f684016a4b48861007f095484f08',
 '0b1b7deef408472f93a8861d2c32649b',
 '8283a130f9c24e7586a80da69c706a0e',
 '965606fc73ca4d449df4eac86314efbb'
];
export const additionalRecordingIds = [
 'da739b92dd4a4c32a5be912b23740f7d',
 'ba3f24e38cee4f8ea1fbb983f4a9a233',
 '6cbe8e249c894c7894bcd6ea7e19f350'
];
export const recordingIds=[...firstFourRecordingIds,...additionalRecordingIds];

export const isHeldCheckpoint=stage=>stage==='during_contact'||stage==='during_frame_contact';

// Local handoffs can add measured regions and frame-specific probes. Carry only
// annotations present on the source, including measurements of zero pixels.
export function copyVisualEvidence(source) {
 const fields=['visualTargets','visualTargetIds','visualProbe','visualProbeComparison'];
 return Object.fromEntries(fields.filter(key=>Object.hasOwn(source,key))
  .map(key=>[key,structuredClone(source[key])]));
}

// These assignments were checked against the visible emulator hardware bar
// and the recorded raw coordinates. Unknown skin inputs remain unsupported.
export const observedHardware = {
 [recordingIds[1]]: {'step-0002':'Start','step-0003':'Start','step-0004':'Back'},
 [recordingIds[2]]: {'step-0005':'Start','step-0008':'Back','step-0009':'Back','step-0010':'Back'},
 [recordingIds[3]]: {'step-0004':'Start',...Object.fromEntries(Array.from({length:7},(_,i)=>[`step-${String(i+7).padStart(4,'0')}`,'Back']))},
 [additionalRecordingIds[0]]:{'step-0001':'Start','step-0003':'Start','step-0031':'Back','step-0032':'Back'},
 [additionalRecordingIds[1]]:{'step-0006':'Start','step-0007':'Back','step-0010':'Start','step-0011':'Back','step-0019':'Start','step-0025':'Back','step-0028':'Start'},
 [additionalRecordingIds[2]]:{'step-0004':'Back','step-0008':'Start','step-0020':'Back','step-0023':'Start'},
 // Native WVGA skin observed on the recorded PID/HWND. Display-relative
 // (59,853)/(76,841) plus the recorded (26,78) ROI hit the physical Back area.
 // The task-switcher screen or an OCR label alone is not the button evidence.
 '7dc1c0419f4f41ea88b5e93d855c0de4':{'step-0001':'Back','step-0018':'Back'},
 // Original display-relative points plus the (26,78) content origin in WP_Skin_Mask_480x800.png.
 '504785657d744250a68f7ebace649e71':{'step-0008':'Back','step-0013':'Back','step-0014':'Back','step-0030':'Back'},
 '5ae268da1eaf42cbb3285781ebf7ad52':{'step-0038':'Start','step-0039':'Back','step-0044':'Start','step-0046':'Back','step-0055':'Start'}
};

export function compileScenario(scenario, {quality={}, sourceDirectory='', sourceSha256=''}={}) {
 const hardware = observedHardware[scenario.recordingId] || {};
 const reviewed=recordingIds.includes(scenario.recordingId);
 return {
  schemaVersion:1, recordingId:scenario.recordingId, sourceDirectory, sourceSha256,
  nativeViewport:scenario.nativeViewport,...copyVisualEvidence(scenario),
  quality:{preciseReferenceChecksPassed:quality.preciseReferenceChecksPassed ?? false,
   captureCadenceHasNoLargeGaps:quality.captureCadenceHasNoLargeGaps ?? false,
   independentlyObservedSamplesNotEncoded:quality.compositorCoverage?.independentlyObservedSamplesNotEncoded ?? null,
   warnings:quality.warnings||[],
   guestInputProcessingAcknowledged:quality.guestInputProcessingAcknowledged ?? false,
   guestFrameGenerationObserved:quality.guestFrameGenerationObserved ?? false},
  initial:{visibleSurface:reviewed?'Start':null,startScrollTop:reviewed?(scenario.recordingId===recordingIds[0]?93:0):null,
   evidenceFrame:scenario.steps[0].beforeFrame.frameIndex,
   caveat:reviewed
    ? 'Visible Start surface only; preexisting suspended apps and navigation history are unobserved. Dynamic tile content and clock differ.'
    : 'Check the opening frame and case handoff for the initial screen and scroll position.'},
  steps:scenario.steps.map(step=>{
   const input=step.input, replay=input.browserReplay;
   let points, mapping, unsupported;
   if(replay?.supported){
    if(replay.kind!=='pointer_path'||replay.coordinateSpace!=='native_display_pixels'||replay.timingBase!=='milliseconds_from_contact_down')throw new Error(`Unsupported replay contract: ${step.id}`);
    points=replay.points.map(p=>[p.x,p.y,p.at_ms]);
    mapping={space:'native_display_pixels',source:'step.input.browserReplay'};
   }else if(input.kind==='frame_interaction'&&hardware[step.id]){
    points=input.path.map(p=>[p.x,p.y,p.atMs]);
    mapping={space:'observed_emulator_hardware_pixels',button:hardware[step.id],source:'step.input.path',
     evidence:'Visible Back/Start hardware glyphs and observed raw coordinates; not an inferred app label.'};
   }else{
    points=[];unsupported=replay?.reason||'No supported recorded browser input or verified hardware mapping';
   }
   if(points.length){
    if(points.length<2||points[0][2]!==0)throw new Error(`Incomplete pointer path: ${step.id}`);
    for(let i=0;i<points.length;i++)if(points[i].some(n=>!Number.isFinite(n))||i&&points[i][2]<points[i-1][2])throw new Error(`Invalid pointer path: ${step.id}`);
    if(Math.abs(points.at(-1)[2]-input.durationMs)>.001)throw new Error(`Contact duration differs: ${step.id}`);
   }
   return{id:step.id,sourceEventId:step.eventId,startMs:input.startVideoTimeMs,endMs:input.endVideoTimeMs,...copyVisualEvidence(step),
    button:replay?.button||input.mouseButton||'left',guestDeliveryConfirmed:input.guestDeliveryConfirmed===true,
    mapping,points,...(unsupported?{unsupported}:{}),
    ...(step.heldContactCoverage?{heldContactCoverage:structuredClone(step.heldContactCoverage)}:{}),
    ...(step.postReleaseCoverage?{postReleaseCoverage:structuredClone(step.postReleaseCoverage)}:{}),
    checkpoints:step.expectedCheckpoints.map(cp=>({
     stage:cp.stage,frameIndex:cp.frameIndex,videoTimeMs:cp.videoTimeMs,sourcePts:cp.sourcePts,
     sourceTimeBase:cp.sourceTimeBase,pixelSha256:cp.pixelSha256,exactPixelEqualityExpected:false,...copyVisualEvidence(cp),
     ...(isHeldCheckpoint(cp.stage)?{contactIndex:cp.contactIndex,contactStartVideoTimeMs:cp.contactStartVideoTimeMs,
      contactEndVideoTimeMs:cp.contactEndVideoTimeMs,contactOffsetMs:cp.contactOffsetMs,
      ...(cp.contactScope!==undefined?{contactScope:cp.contactScope}:{}),
      ...(cp.coordinateSpace!==undefined?{coordinateSpace:cp.coordinateSpace}:{}),
      pointerState:cp.pointerState?{...cp.pointerState}:undefined,selectionReasons:[...(cp.selectionReasons||[])]}:{}),
     ...(cp.stage==='after_release'?{releaseVideoTimeMs:cp.releaseVideoTimeMs,releaseOffsetMs:cp.releaseOffsetMs,
      observationEndVideoTimeMs:cp.observationEndVideoTimeMs,selectionReasons:[...(cp.selectionReasons||[])]}:{})
    }))};
  })
 };
}

export function mapPoint(point, display, nativeViewport) {
 return{x:display.x+point[0]*display.width/nativeViewport.width,
  y:display.y+point[1]*display.height/nativeViewport.height};
}

export function planReplay(fixture) {
 const events=[];
 for(const step of fixture.steps){
  for(const cp of step.checkpoints)events.push({kind:'checkpoint',atMs:cp.videoTimeMs,stepId:step.id,checkpoint:cp,
   ...(step.visualTargetIds?{stepVisualTargetIds:step.visualTargetIds}:{}),
   replayInputSupported:!step.unsupported&&step.points.length>=2});
  step.points.forEach((point,index)=>events.push({kind:'pointer',atMs:step.startMs+point[2],stepId:step.id,
   pointIndex:index,point,button:step.button,mapping:step.mapping,
   type:index===0?'mousePressed':index===step.points.length-1?'mouseReleased':'mouseMoved'}));
 }
 // A pre-input image precedes same-time input. Held/release images follow all
 // same-time pointer samples; stable sorting preserves duplicate input order.
 const priority=event=>event.kind==='pointer'?1:event.checkpoint.stage==='before_input'?0:2;
 return events.sort((a,b)=>a.atMs-b.atMs||priority(a)-priority(b));
}

export function latenessSummary(values) {
 const sorted=values.slice().sort((a,b)=>a-b);
 return{count:sorted.length,minMs:sorted[0]??null,medianMs:sorted[Math.floor(sorted.length*.5)]??null,
  p95Ms:sorted[Math.floor(sorted.length*.95)]??null,maxMs:sorted.at(-1)??null};
}

export function isAppSourceUpdate(message,pathname='/') {
 if(message.type==='update')return true;
 if(message.type!=='full-reload')return false;
 // Vite also broadcasts generated comparison HTML paths. Its client does not
 // reload the demo for a different HTML document; neither should this audit.
 return !message.path||message.path==='*'||message.path===pathname||
  message.path.endsWith('/index.html')&&pathname.startsWith(message.path.slice(0,-10));
}
