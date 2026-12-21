import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileScenario,recordingIds,firstFourRecordingIds,additionalRecordingIds,planReplay,mapPoint,latenessSummary,isAppSourceUpdate,isHeldCheckpoint} from '../replay/plan.js';
import {scheduleAbsolute} from '../replay/scheduler.js';
import {hashBgraPixels} from '../replay/pixels.js';
import {recordedMouseEvent,contactTimingSummary} from '../replay/input.js';
import {verifyHeldCheckpointContact,verifyReleasedCheckpointContact} from '../replay/runner.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const loadFixture=id=>JSON.parse(readFileSync(path.join(root,'tests/replay/fixtures',`${id}.json`),'utf8'));
const fixtures=firstFourRecordingIds.map(loadFixture);
const additional=additionalRecordingIds.map(loadFixture);
const checkpoint=(stage,time,index)=>({stage,videoTimeMs:time,frameIndex:index,sourcePts:String(time*10000),sourceTimeBase:'1/10000000',pixelSha256:'original-pixel-hash'});
const scenario={recordingId:'unknown-recording',nativeViewport:{width:480,height:800},steps:[{
 id:'step-0001',eventId:'manual-1',beforeFrame:{frameIndex:7},
 input:{kind:'swipe',startVideoTimeMs:200,endVideoTimeMs:230,durationMs:30,guestDeliveryConfirmed:false,
  browserReplay:{supported:true,kind:'pointer_path',coordinateSpace:'native_display_pixels',timingBase:'milliseconds_from_contact_down',button:'left',
   points:[{x:4,y:200,at_ms:0},{x:4,y:200,at_ms:10},{x:4,y:200,at_ms:10},{x:-48,y:210,at_ms:30}]}},
 expectedCheckpoints:[checkpoint('before_input',199,7),checkpoint('first_frame_after_input',231,12),checkpoint('post_input_observation',900,80)]
}]};

test('native replay retains duplicate/outside samples and exact absolute contact timing',()=>{
 const fixture=compileScenario(scenario),plan=planReplay(fixture),pointer=plan.filter(e=>e.kind==='pointer');
 assert.deepEqual(pointer.map(e=>[e.atMs,e.type,e.point]),[
  [200,'mousePressed',[4,200,0]],[210,'mouseMoved',[4,200,10]],
  [210,'mouseMoved',[4,200,10]],[230,'mouseReleased',[-48,210,30]]
 ]);
 assert.deepEqual(plan.filter(e=>e.kind==='checkpoint').map(e=>e.atMs),[199,231,900]);
 assert.deepEqual(mapPoint([-48,210,30],{x:64,y:0,width:480,height:800},fixture.nativeViewport),{x:16,y:210});
 assert.equal(fixture.steps[0].guestDeliveryConfirmed,false);
});

test('compiling a visual target preserves its ROI, per-frame source measurements and step associations',()=>{
 const source=structuredClone(scenario),step=source.steps[0],id='date-button';
 const roi={x:124,y:728,width:64,height:64};
 source.visualTargets=[{id,roi}];
 step.visualTargetIds=[id];
 step.expectedCheckpoints[0].visualTargetIds=[id];
 step.expectedCheckpoints[0].visualProbe={targetId:id,roi,bluePixels:0};
 const fixture=compileScenario(source),checkpoints=fixture.steps[0].checkpoints;
 assert.equal(fixture.initial.visibleSurface,null);
 assert.doesNotMatch(fixture.initial.caveat,/\bStart\b/);
 assert.deepEqual(fixture.visualTargets,source.visualTargets);
 assert.deepEqual(fixture.steps[0].visualTargetIds,[id]);
 assert.deepEqual(checkpoints[0].visualTargetIds,[id]);
 assert.deepEqual(checkpoints[0].visualProbe,step.expectedCheckpoints[0].visualProbe);
 assert.notEqual(checkpoints[0].visualProbe.roi,roi);
 assert.ok(!Object.hasOwn(checkpoints[1],'visualProbe'));
 for(const event of planReplay(fixture).filter(event=>event.kind==='checkpoint')){
  assert.deepEqual(event.stepVisualTargetIds,[id]);
 }
});

test('held checkpoints retain contact metadata and run after same-time moves before release',()=>{
 const source=structuredClone(scenario),step=source.steps[0];
 step.expectedCheckpoints=[checkpoint('before_input',200,7),
  {...checkpoint('during_contact',210,9),contactIndex:0,contactStartVideoTimeMs:200,contactEndVideoTimeMs:230,contactOffsetMs:10,
   pointerState:{buttons:1,x:4,y:200,source:'last_observed_contact_point'},selectionReasons:['movement_extreme','periodic_held_sample']},
  {...checkpoint('during_contact',220,10),contactIndex:0,contactStartVideoTimeMs:200,contactEndVideoTimeMs:230,contactOffsetMs:20,
   pointerState:{buttons:1,x:4,y:200,source:'last_observed_contact_point'},selectionReasons:['periodic_held_sample']},
  checkpoint('first_frame_after_input',230,12)];
 const fixture=compileScenario(source),plan=planReplay(fixture);
 assert.deepEqual(fixture.steps[0].checkpoints[1],{...step.expectedCheckpoints[1],exactPixelEqualityExpected:false});
 assert.notEqual(fixture.steps[0].checkpoints[1].pointerState,step.expectedCheckpoints[1].pointerState);
 assert.notEqual(fixture.steps[0].checkpoints[1].selectionReasons,step.expectedCheckpoints[1].selectionReasons);
 assert.deepEqual(plan.map(event=>[event.atMs,event.kind==='pointer'?event.type:event.checkpoint.stage]),[
  [200,'before_input'],[200,'mousePressed'],[210,'mouseMoved'],[210,'mouseMoved'],[210,'during_contact'],
  [220,'during_contact'],[230,'mouseReleased'],[230,'first_frame_after_input']
 ]);
 assert.deepEqual(fixture.steps[0].points,compileScenario(scenario).steps[0].points);
});

test('a delayed held checkpoint cannot adopt a later contact merely because the button remains down',()=>{
 const epoch=1760000000123.25,cp={contactStartVideoTimeMs:200};
 const held={buttons:1,contactDownEventEpochMs:epoch+200};
 assert.equal(verifyHeldCheckpointContact(cp,held,epoch).matched,true);
 const later=verifyHeldCheckpointContact(cp,{...held,contactDownEventEpochMs:epoch+1200},epoch);
 assert.equal(later.matched,false);assert.equal(later.reason,'contact_start_mismatch');
 assert.equal(later.expectedContactStartVideoTimeMs,200);assert.equal(later.observedContactStartVideoTimeMs,1200);
 assert.equal(later.startDifferenceMs,1000);
 assert.equal(verifyHeldCheckpointContact(cp,{...held,buttons:0},epoch).reason,'left_button_not_held');
 assert.equal(verifyHeldCheckpointContact(cp,{buttons:1},epoch).reason,'active_pointerdown_unavailable');
 assert.equal(verifyHeldCheckpointContact({},held,epoch).reason,'source_contact_start_unavailable');
 assert.equal(verifyHeldCheckpointContact(cp,{...held,contactDownEventEpochMs:epoch+200.1},epoch).matched,true);
 assert.equal(verifyHeldCheckpointContact(cp,{...held,contactDownEventEpochMs:epoch+200.5},epoch).matched,false);
});

test('unknown skin inputs stay explicitly unsupported even when screen labels suggest an app',()=>{
 const source=structuredClone(scenario);source.steps[0].input={...source.steps[0].input,kind:'frame_interaction',browserReplay:{supported:false,reason:'unobserved hardware identity'}};
 source.steps[0].afterScreen={currentAppPage:'Calculator',confidence:1};
 const fixture=compileScenario(source);
 assert.equal(fixture.steps[0].unsupported,'unobserved hardware identity');
 assert.deepEqual(fixture.steps[0].points,[]);
 assert.equal(planReplay(fixture).filter(e=>e.kind==='pointer').length,0);
 assert.ok(!JSON.stringify(fixture).includes('Calculator'));
});

test('skin-held and post-release phases retain provenance, schedules and coverage without inventing a hardware mapping',()=>{
 const source=structuredClone(scenario),step=source.steps[0];
 step.input={...step.input,kind:'frame_interaction',mouseButton:'left',path:[{x:59,y:853,atMs:0},{x:59,y:853,atMs:30}],
  browserReplay:{supported:false,reason:'unobserved hardware identity'}};
 step.heldContactCoverage={totalCheckpoints:1,contacts:[{contactIndex:0,selectedCheckpoints:1}]};
 step.postReleaseCoverage={selectedCheckpoints:2,observationEndVideoTimeMs:900};
 const held={...checkpoint('during_frame_contact',210,9),contactIndex:0,contactStartVideoTimeMs:200,contactEndVideoTimeMs:230,
  contactOffsetMs:10,contactScope:'emulator_frame',coordinateSpace:'native_display_relative_emulator_skin_pixels',
  pointerState:{buttons:1,x:59,y:853,source:'last_observed_contact_point'},selectionReasons:['periodic']};
 const released=(time,index)=>({...checkpoint('after_release',time,index),releaseVideoTimeMs:230,
  releaseOffsetMs:time-230,observationEndVideoTimeMs:900,selectionReasons:['post_release_periodic']});
 step.expectedCheckpoints=[checkpoint('before_input',199,7),held,released(300,11),released(800,60)];
 const fixture=compileScenario(source),compiled=fixture.steps[0],plan=planReplay(fixture);
 assert.deepEqual(compiled.checkpoints[1],{...held,exactPixelEqualityExpected:false});
 assert.deepEqual(compiled.checkpoints[2],{...released(300,11),exactPixelEqualityExpected:false});
 assert.deepEqual(compiled.heldContactCoverage,step.heldContactCoverage);
 assert.notEqual(compiled.heldContactCoverage,step.heldContactCoverage);
 assert.deepEqual(compiled.postReleaseCoverage,step.postReleaseCoverage);
 assert.equal(compiled.unsupported,'unobserved hardware identity');
 assert.deepEqual(compiled.points,[]);
 assert.deepEqual(plan.map(event=>[event.atMs,event.kind,event.replayInputSupported]),[
  [199,'checkpoint',false],[210,'checkpoint',false],[300,'checkpoint',false],[800,'checkpoint',false]
 ]);
 assert.equal(isHeldCheckpoint('during_contact'),true);
 assert.equal(isHeldCheckpoint('during_frame_contact'),true);
 assert.equal(isHeldCheckpoint('after_release'),false);
 const epoch=1760000000000;
 assert.equal(verifyHeldCheckpointContact(held,{buttons:1,contactDownEventEpochMs:epoch+200},epoch,false).reason,'replay_input_unsupported');
 assert.equal(verifyReleasedCheckpointContact(released(300,11),{buttons:0,contactUpEventEpochMs:epoch+230},epoch,false).reason,'replay_input_unsupported');
});

test('an after-release sample requires the matching source pointerup, not a later released contact',()=>{
 const epoch=1760000000123.25,cp={releaseVideoTimeMs:230},released={buttons:0,contactUpEventEpochMs:epoch+230};
 assert.equal(verifyReleasedCheckpointContact(cp,released,epoch).matched,true);
 const later=verifyReleasedCheckpointContact(cp,{...released,contactUpEventEpochMs:epoch+1230},epoch);
 assert.equal(later.matched,false);assert.equal(later.reason,'contact_release_mismatch');
 assert.equal(later.expectedReleaseVideoTimeMs,230);assert.equal(later.observedReleaseVideoTimeMs,1230);
 assert.equal(later.releaseDifferenceMs,1000);
 assert.equal(verifyReleasedCheckpointContact(cp,{...released,buttons:1},epoch).reason,'pointer_not_released');
 assert.equal(verifyReleasedCheckpointContact(cp,{buttons:0},epoch).reason,'pointerup_unavailable');
 assert.equal(verifyReleasedCheckpointContact({},released,epoch).reason,'source_contact_release_unavailable');
 assert.equal(verifyReleasedCheckpointContact(cp,{...released,contactUpEventEpochMs:epoch+230.1},epoch).matched,true);
 assert.equal(verifyReleasedCheckpointContact(cp,{...released,contactUpEventEpochMs:epoch+230.5},epoch).matched,false);
});

test('the audited task-switcher skin holds use only their observed physical Back mappings',()=>{
 const source=structuredClone(scenario);source.recordingId='7dc1c0419f4f41ea88b5e93d855c0de4';
 const skin=(id,x,y)=>({...structuredClone(source.steps[0]),id,input:{kind:'frame_interaction',startVideoTimeMs:200,endVideoTimeMs:230,
  durationMs:30,mouseButton:'left',guestDeliveryConfirmed:false,path:[{x,y,atMs:0},{x,y,atMs:30}],
  browserReplay:{supported:false,reason:'The contact began on the emulator skin, not the native display.'}}});
 source.steps=[skin('step-0001',59,853),skin('step-0018',76,841),skin('unreviewed-skin',59,853)];
 const fixture=compileScenario(source);
 assert.equal(recordingIds.includes(source.recordingId),false,'a local hardware calibration does not add a case to default replay runs');
 assert.deepEqual(fixture.steps.slice(0,2).map(step=>[step.mapping.space,step.mapping.button]),[
  ['observed_emulator_hardware_pixels','Back'],['observed_emulator_hardware_pixels','Back']
 ]);
 assert.deepEqual(fixture.steps[0].points,[[59,853,0],[59,853,30]]);
 assert.deepEqual(fixture.steps[1].points,[[76,841,0],[76,841,30]]);
 assert.equal(fixture.steps[2].unsupported,'The contact began on the emulator skin, not the native display.');
 assert.deepEqual(fixture.steps[2].points,[]);
 assert.equal(fixture.initial.visibleSurface,null,'this mapping alone does not assert native initial history or state');
});

test('malformed source timing is rejected rather than repaired or stretched',()=>{
 const source=structuredClone(scenario);source.steps[0].input.durationMs=31;
 assert.throws(()=>compileScenario(source),/Contact duration differs/);
 source.steps[0].input.durationMs=30;source.steps[0].input.browserReplay.points[2].at_ms=9;
 assert.throws(()=>compileScenario(source),/Invalid pointer path/);
});

test('all four committed fixtures preserve 47 contacts, 9569 points and 141 original checkpoints',()=>{
 assert.deepEqual(fixtures.map(f=>f.steps.length),[10,14,10,13]);
 assert.deepEqual(fixtures.map(f=>f.steps.reduce((n,s)=>n+s.points.length,0)),[3010,4250,1119,1190]);
 const plan=fixtures.flatMap(planReplay);
 assert.equal(plan.filter(e=>e.kind==='pointer').length,9569);
 assert.equal(plan.filter(e=>e.type==='mousePressed').length,47);
 assert.equal(plan.filter(e=>e.type==='mouseReleased').length,47);
 assert.equal(plan.filter(e=>e.kind==='checkpoint').length,141);
 for(const fixture of fixtures){
  assert.match(fixture.sourceSha256,/^[0-9a-f]{64}$/);
  assert.equal(fixture.nativeViewport.width,480);assert.equal(fixture.nativeViewport.height,800);
  for(const step of fixture.steps){
   assert.equal(step.guestDeliveryConfirmed,false);
   assert.equal(step.checkpoints.length,3);
   assert.ok(Math.abs(step.points.at(-1)[2]-(step.endMs-step.startMs))<.001,`${step.id} source duration`);
   for(const cp of step.checkpoints){assert.match(cp.pixelSha256,/^[0-9a-f]{64}$/);assert.equal(cp.exactPixelEqualityExpected,false)}
  }
 }
});

test('trajectory digests independently taken from the four native scenarios protect every sample when media is absent',()=>{
 const expected=[
  'bec2ccd0894bef0bbe94bd1c1465a8f853aeb821ce2ce378bc4d31ce8acfe413',
  '3acf4d90dcc159a73f6500c94b9a3a04e095e794d5d2a3433a51e70241438e33',
  '018956355dd07b4f841d8292b0cf8b992b2bf240480bb93f16d94d18d5c31638',
  'deb425dcb885c530512b810b090d55c87ef068100a191805b8a29f78a1b4ec2c'
 ];
 fixtures.forEach((fixture,index)=>{
  const literal=fixture.steps.map(step=>[step.id,step.startMs,step.endMs,step.points]);
  assert.equal(createHash('sha256').update(JSON.stringify(literal)).digest('hex'),expected[index]);
 });
});

test('the additional three recordings preserve88 contacts,8874 points and264 checkpoints without inventing initial edit modes',()=>{
 assert.deepEqual(additional.map(f=>f.steps.length),[32,28,28]);
 assert.deepEqual(additional.map(f=>f.steps.reduce((n,s)=>n+s.points.length,0)),[584,3349,4941]);
 assert.equal(additional.flatMap(planReplay).filter(event=>event.kind==='checkpoint').length,264);
 assert.deepEqual(additional.map(f=>f.initial.visibleSurface),['Start','Start','Start']);
 assert.deepEqual(additional.map(f=>f.initial.startScrollTop),[0,0,0]);
 assert.deepEqual(additional.map(f=>f.initial.evidenceFrame),[176,330,629]);
 assert.deepEqual(additional.map(f=>f.quality.independentlyObservedSamplesNotEncoded),[0,0,1]);
 assert.ok(additional[2].quality.warnings.some(warning=>warning.includes('90%')));
 assert.equal(Math.max(...additional[2].steps.flatMap(s=>s.points.map(p=>p[0]))),590);
 assert.equal(Math.max(...additional[2].steps.flatMap(s=>s.points.map(p=>p[1]))),935);
 for(const fixture of additional)assert.ok(fixture.steps.every(step=>step.points.length>=2&&!step.unsupported));
});

test('additional source trajectory digests protect all outside points and hardware holds when native media is absent',()=>{
 const expected=[
  '50e8c58d9847bec0d9f06b5081ebeeeb745bd4a2b3dc6995eba23b6bd296f5c1',
  '05b45129c7abc427a084cf87505bb5e2b978e0c6217ef5bb5a2e848f91c5ac7f',
  'c131d6362c67c27edade1f4fa9ab4a63cff970284e4f3a2891265491cc4aa96b'
 ];
 additional.forEach((fixture,index)=>{
  const literal=fixture.steps.map(step=>[step.id,step.startMs,step.endMs,step.points]);
  assert.equal(createHash('sha256').update(JSON.stringify(literal)).digest('hex'),expected[index]);
 });
 assert.equal(additional[0].steps[0].mapping.button,'Start');
 assert.equal(additional[0].steps[30].mapping.button,'Back');
 assert.equal(additional[1].steps[18].mapping.button,'Start');
 assert.equal(additional[2].steps[19].mapping.button,'Back');
});

test('recorded long Start holds remain Start holds, separate from the observed long Back',()=>{
 const fixture=fixtures[1];
 for(const index of [1,2]){
  const step=fixture.steps[index];assert.equal(step.mapping.button,'Start');
  assert.ok(step.endMs-step.startMs>2500);
  assert.equal(step.points.length,2);
 }
 assert.equal(fixture.steps[3].mapping.button,'Back');
 assert.ok(fixture.steps[3].endMs-fixture.steps[3].startMs>1800);
 assert.equal(fixtures[0].initial.startScrollTop,93);
 assert.deepEqual(fixtures.map(f=>f.quality.preciseReferenceChecksPassed),[false,true,false,true]);
 assert.deepEqual(fixtures.map(f=>f.quality.independentlyObservedSamplesNotEncoded),[1,0,1,0]);
 assert.ok(fixtures.every(f=>!f.quality.captureCadenceHasNoLargeGaps&&f.quality.warnings.length>0));
});

test('dispatch summary exposes late event tails without changing recorded timestamps',()=>{
 assert.deepEqual(latenessSummary([6,1,3,2,4]),{count:5,minMs:1,medianMs:3,p95Ms:6,maxMs:6});
 assert.deepEqual(latenessSummary([]),{count:0,minMs:null,medianMs:null,p95Ms:null,maxMs:null});
});

test('CDP pointer timestamps retain original absolute time and every outside coordinate',()=>{
 const fixture=compileScenario(scenario),events=planReplay(fixture).filter(event=>event.kind==='pointer'),epoch=1760000000123.25;
 const payloads=events.map(event=>recordedMouseEvent(event,{x:64,y:0,width:480,height:800},fixture.nativeViewport,epoch));
 assert.deepEqual(payloads.map(event=>[event.x,event.y,event.buttons]),[[68,200,1],[68,200,1],[68,200,1],[16,210,0]]);
 payloads.forEach((payload,index)=>assert.equal(payload.timestamp,(epoch+events[index].atMs)/1000));
 assert.equal(payloads[1].timestamp,payloads[2].timestamp);
 assert.ok(Math.abs((payloads.at(-1).timestamp-payloads[0].timestamp)*1000-30)<.001);
});

test('contact timing separates original event duration from delayed issuance and compressed DOM receipt',()=>{
 const fixture=compileScenario(scenario),dispatches=[{stepId:'step-0001',dispatchedAtMs:230},{stepId:'step-0001',dispatchedAtMs:235}];
 const events=[{type:'pointerdown',pointerId:1,eventReplayTimeMs:200,eventTimeStamp:900,receiptTimeStamp:1200},
  {type:'pointerup',pointerId:1,eventReplayTimeMs:230,eventTimeStamp:930,receiptTimeStamp:1212}];
 const timing=contactTimingSummary(fixture,dispatches,events);
 assert.equal(timing.contacts[0].sourceSpanMs,30);assert.equal(timing.contacts[0].issuedSpanMs,5);
 assert.equal(timing.contacts[0].eventSpanMs,30);assert.equal(timing.contacts[0].receiptSpanMs,12);
 assert.equal(timing.eventSpanError.maxMs,0);assert.equal(timing.receiptSpanError.maxMs,-18);
 const missing=contactTimingSummary(fixture,dispatches,events.slice(1));
 assert.equal(missing.missingDowns,1);assert.equal(missing.missingUps,0);assert.equal(missing.eventSpanError.count,0);
 assert.equal(timing.sourceSpan.maxMs,30);assert.equal(timing.eventSpan.maxMs,30);assert.equal(timing.receiptSpan.maxMs,12);
});

test('source audit invalidates app hot updates without mistaking generated comparison HTML for an app reload',()=>{
 assert.equal(isAppSourceUpdate({type:'update',updates:[{path:'/src/main.jsx'}]}),true);
 assert.equal(isAppSourceUpdate({type:'full-reload',path:'/index.html'}),true);
 assert.equal(isAppSourceUpdate({type:'full-reload',path:'*'}),true);
 assert.equal(isAppSourceUpdate({type:'full-reload',path:'/test-results-native-replay/example/comparison.html'}),false);
 assert.equal(isAppSourceUpdate({type:'connected'}),false);
});

test('scheduler preserves absolute deadlines and duplicate order while dispatch work remains pending',async()=>{
 let time=0;const actual=[];
 const events=[{id:'down',atMs:100},{id:'duplicate-1',atMs:110},{id:'duplicate-2',atMs:110},{id:'up',atMs:900}];
 await scheduleAbsolute(events,{origin:0,clock:()=>time,sleep:async ms=>{time+=ms},
  dispatch(event,now){actual.push([event.id,now]);return new Promise(()=>{})}});
 assert.deepEqual(actual,[['down',100],['duplicate-1',110],['duplicate-2',110],['up',900]]);
});

test('late timer wakes catch up every point without shifting the remaining input timeline',async()=>{
 let time=0,first=true;const actual=[];
 const events=[{atMs:100},{atMs:110},{atMs:120},{atMs:300}];
 await scheduleAbsolute(events,{origin:0,clock:()=>time,sleep:async ms=>{time+=ms+(first?50:0);first=false},
  dispatch(event,now){actual.push([event.atMs,now])}});
 assert.deepEqual(actual,[[100,150],[110,150],[120,150],[300,300]]);
 assert.deepEqual(events.map(event=>event.atMs),[100,110,120,300]);
});

test('interrupting a replay stops pending input instead of dispatching stale releases later',async()=>{
 const cancellation=new AbortController(),actual=[];let time=0;
 await assert.rejects(scheduleAbsolute([{atMs:0},{atMs:30},{atMs:50}],{
  origin:0,signal:cancellation.signal,clock:()=>time,sleep:async ms=>{time+=ms},
  dispatch(event){actual.push(event.atMs);cancellation.abort(new Error('cancelled by operator'))}
 }),/cancelled by operator/);
 assert.deepEqual(actual,[0]);
});

test('native checkpoint verification hashes original decoded BGRA pixels, preserving alpha',()=>{
 const image={width:2,height:1,channels:4,pixels:Buffer.from([1,2,3,255,41,42,43,128])};
 assert.equal(hashBgraPixels(image),createHash('sha256').update(Buffer.from([3,2,1,255,43,42,41,128])).digest('hex'));
 assert.equal(hashBgraPixels({width:1,height:1,channels:3,pixels:Buffer.from([1,2,3])}),
  createHash('sha256').update(Buffer.from([3,2,1,255])).digest('hex'));
});

for(const fixture of recordingIds.map(loadFixture)){
 const sourcePath=path.join(root,'reference-assets/emulator-recordings',fixture.sourceDirectory,'scenario.json');
 test(`native source round-trip ${fixture.recordingId}`,{skip:!existsSync(sourcePath)},()=>{
  const bytes=readFileSync(sourcePath),source=JSON.parse(bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),fixture.sourceSha256);
  for(let i=0;i<source.steps.length;i++){
   const input=source.steps[i].input,step=fixture.steps[i];
   const expected=input.browserReplay.supported?input.browserReplay.points.map(p=>[p.x,p.y,p.at_ms]):input.path.map(p=>[p.x,p.y,p.atMs]);
   assert.deepEqual(step.points,expected,`every source point/time in ${step.id}`);
   assert.equal(step.startMs,input.startVideoTimeMs);assert.equal(step.endMs,input.endVideoTimeMs);
   assert.ok(Math.abs(step.points.at(-1)[2]-(step.endMs-step.startMs))<.001);
  }
 });
}
