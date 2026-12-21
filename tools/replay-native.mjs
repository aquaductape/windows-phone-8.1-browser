import {spawn} from 'node:child_process';
import {readFile,mkdir,writeFile,access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from '@playwright/test';
import {recordingIds} from '../tests/replay/plan.js';
import {replayRecording} from '../tests/replay/runner.js';
import {buildReplaySnapshot} from './native-replay-snapshot.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),setupIndex=args.indexOf('--setup');
const setupPath=setupIndex>=0?args.splice(setupIndex,2)[1]:null;
if(setupIndex>=0&&!setupPath)throw new Error('--setup requires a development module exporting setup(page, fixture)');
const outputIndex=args.indexOf('--output');
const outputArgument=outputIndex>=0?args.splice(outputIndex,2)[1]:null;
if(outputIndex>=0&&!outputArgument)throw new Error('--output requires an artifact directory');
const snapshotIndex=args.indexOf('--snapshot'),snapshot=snapshotIndex>=0;
if(snapshot)args.splice(snapshotIndex,1);
const ids=args.length?args:recordingIds;
for(const id of ids)if(!recordingIds.includes(id))throw new Error(`Unknown recording: ${id}`);
const setup=setupPath?(await import(pathToFileURL(path.resolve(setupPath)).href)).setup:undefined;
if(setupPath&&typeof setup!=='function')throw new Error('Setup module must export setup(page, fixture)');
const output=path.resolve(root,outputArgument||'test-results-native-replay');
const run={state:'running',startedUtc:new Date().toISOString(),requestedIds:ids,setupModule:setupPath?path.relative(root,path.resolve(setupPath)):null,runtime:{mode:snapshot?'production-snapshot':'vite-development'}};
const fixtures=[];
for(const id of ids){
 const fixture=JSON.parse(await readFile(path.join(root,'tests/replay/fixtures',`${id}.json`),'utf8'));
 const nativeDir=path.join(root,'reference-assets/emulator-recordings',fixture.sourceDirectory);
 try{await access(path.join(nativeDir,'manifest.json'))}catch{
  console.log(`SKIP ${id}: local ignored native recording is absent`);continue;
 }
 fixtures.push({fixture,nativeDir});
}
if(!fixtures.length){console.log('No local native recordings available. Core fixture tests still run with npm run test:unit.');process.exit(0)}
await mkdir(output,{recursive:true});
await writeFile(path.join(output,'run.json'),JSON.stringify(run,null,2));
// This invocation owns its isolated server. It never borrows another test's
// server, changes the user's emulator, or adds production dependencies.
const port=5193,url=`http://127.0.0.1:${port}`;
let server,serverOutput='',serverExited=false,browser;
const cancellation=new AbortController();
const interrupted=()=>cancellation.abort(new Error('Native replay interrupted'));
process.once('SIGINT',interrupted);process.once('SIGTERM',interrupted);
try{
 let serverArgs=[];
 if(snapshot){
  const built=await buildReplaySnapshot(root,output,{signal:cancellation.signal});
  run.runtime={mode:built.mode,fingerprint:built.fingerprint,snapshotDirectory:path.relative(output,built.directory),buildAttempt:built.attempt};
  await writeFile(path.join(output,'run.json'),JSON.stringify(run,null,2));
  serverArgs=['preview','--outDir',built.directory];
 }
 server=spawn(process.execPath,[path.join(root,'node_modules/vite/bin/vite.js'),...serverArgs,'--host','127.0.0.1','--port',String(port),'--strictPort','--bypass-lock'],{cwd:root,stdio:['ignore','pipe','pipe'],windowsHide:true});
 server.stdout.on('data',chunk=>{serverOutput+=chunk});server.stderr.on('data',chunk=>{serverOutput+=chunk});
 server.on('exit',()=>{serverExited=true});
 const deadline=Date.now()+30000;
 while(!serverOutput.includes(url)){
  cancellation.signal.throwIfAborted();
  if(serverExited||Date.now()>deadline)throw new Error(`Owned Vite server failed: ${serverOutput}`);
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 browser=await chromium.launch();
 const summaries=[];
 for(const {fixture,nativeDir} of fixtures){
  console.log(`REPLAY ${fixture.recordingId}: ${fixture.steps.length} contacts`);
  // 64px horizontal margins preserve the recorded x=-48 excursion without
  // clamping. The production content and physical button bar remain 480x884.
  const context=await browser.newContext({baseURL:url,viewport:{width:608,height:884},deviceScaleFactor:1,isMobile:false,hasTouch:false});
  try{
   const report=await replayRecording(await context.newPage(),fixture,{outputDir:path.join(output,fixture.recordingId),nativeDir,setup,signal:cancellation.signal,runtime:run.runtime});
   const summary={recordingId:fixture.recordingId,checkpoints:report.checkpoints.length,
    captureComplete:report.captureComplete,
    validWithoutHmr:report.validWithoutHmr,
    nativeImagesMissing:report.checkpoints.filter(cp=>cp.nativeImageMissing).length,
    unsupported:report.unsupported,errors:report.errors,dispatchTiming:report.dispatchTiming,contactTiming:report.contactTiming,
    checkpointCaptureBracket:report.checkpointCaptureBracket,
    meanAbsoluteRgbDifference:report.checkpoints.filter(cp=>cp.pixelDifference).map(cp=>({stepId:cp.stepId,stage:cp.stage,value:cp.pixelDifference.meanAbsoluteRgbDifference}))};
   summaries.push(summary);
   console.log(`CAPTURED ${report.checkpoints.length} checkpoints; dispatch p95 ${report.dispatchTiming.p95Ms?.toFixed(2)}ms, max ${report.dispatchTiming.maxMs?.toFixed(2)}ms; ${report.errors.length} errors`);
  }finally{await context.close()}
 }
 await writeFile(path.join(output,'summary.json'),JSON.stringify(summaries,null,2));
 await writeFile(path.join(output,'index.html'),`<!doctype html><meta charset="utf-8"><title>Native recording replay comparisons</title><style>body{font:16px system-ui;margin:32px;background:#151515;color:#eee}a{color:#8bb8ff}li{margin:16px 0}</style><h1>Recorded gesture comparisons</h1><p>These are diagnostic source/browser pairs, not visual parity assertions.</p><ul>${summaries.map(s=>`<li><a href="${s.recordingId}/comparison.html">${s.recordingId}</a> — ${s.checkpoints} checkpoints; capture ${s.captureComplete?'complete':'incomplete'}; ${s.errors.length} errors; dispatch p95 ${s.dispatchTiming.p95Ms?.toFixed(2)}ms.</li>`).join('')}</ul><a href="summary.json">Timing and diagnostic summary</a>`);
 run.state='complete';run.finishedUtc=new Date().toISOString();run.completedIds=summaries.map(s=>s.recordingId);
 await writeFile(path.join(output,'run.json'),JSON.stringify(run,null,2));
 if(summaries.some(summary=>!summary.captureComplete))process.exitCode=1;
 console.log(`Comparisons: ${output}`);
}catch(error){
 run.state=cancellation.signal.aborted?'interrupted':'failed';run.error=error.message;run.finishedUtc=new Date().toISOString();
 await writeFile(path.join(output,'run.json'),JSON.stringify(run,null,2));
 throw error;
}finally{
 await browser?.close();server?.kill();
 process.removeListener('SIGINT',interrupted);process.removeListener('SIGTERM',interrupted);
}
