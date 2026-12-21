import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createRecordingConsole } from '../dist/recording-console.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; };
const oneGbVmName = 'Emulator 8.1 WVGA 4 inch.caleb taylor';

async function fixture(t, options = {}) {
  const calls = [];
  let recordingState = 'recording';
  const controller = {
    async start(args) { calls.push({method:'start',args}); return {recordingId:'a'.repeat(32),state:'recording'}; },
    async status(id) { calls.push({method:'status',id}); return {recordingId:id,state:recordingState,manifest:{progress:{capturedFrames:12}}}; },
    async stop(id) { calls.push({method:'stop',id}); recordingState='completed'; return {recordingId:id,state:'completed'}; },
    ...options.controller,
  };
  const panel = await createRecordingConsole(controller, options.console);
  t.after(() => panel.close());
  const page = await fetch(panel.url);
  const html = await page.text();
  const token = /const token="([a-f0-9]{64})"/.exec(html)?.[1];
  assert.ok(token);
  const api = async (path, body = {}, headers = {}) => {
    const response = await fetch(new URL(path, panel.url), {method:'POST',headers:{'Content-Type':'application/json','X-Recorder-Token':token,...headers},body:typeof body==='string'?body:JSON.stringify(body)});
    return {status:response.status,data:await response.json()};
  };
  return {panel,api,token,html,page,calls,setState(value){recordingState=value;}};
}

test('console binds to a random loopback port and provides only reference recording controls', async t => {
  const f = await fixture(t);
  assert.match(f.panel.url,/^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal(f.page.headers.get('cache-control'),'no-store');
  assert.match(f.page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.match(f.html,/Start recording/);
  assert.match(f.html,/3 minutes/);
  assert.doesNotMatch(f.html,/\/api\/mark|Current app|Current page|bug notes|expectedBehavior|textarea/i);
  const status=await f.api('/api/status');
  assert.equal(status.data.state,'idle');
  assert.equal(status.data.vmName,'Windows Phone 8.1');
  assert.equal((await f.api('/api/mark',{note:'unsupported'})).status,404);
  assert.equal(f.calls.length,0);
});

test('case startup defaults to three minutes, native manual observation, and 144 sampling cap', async t => {
  const f = await fixture(t);
  const started = await f.api('/api/start');
  assert.equal(started.status,202);
  await wait(0);
  assert.deepEqual(f.calls[0].args,{vmName:'Windows Phone 8.1',label:f.calls[0].args.label,maxDurationMs:180000,maxFps:144,manualGestures:true});
  assert.match(f.calls[0].args.label,/^OS navigation \d{4}-/);
  const status = await f.api('/api/status');
  assert.equal(status.data.state,'recording');
  assert.equal(status.data.recordingId,'a'.repeat(32));
  assert.equal((await f.api('/api/start',{label:'duplicate'})).status,409);
  const stopped = await f.api('/api/stop');
  assert.equal(stopped.status,202);
  await wait(0);
  assert.equal((await f.api('/api/status')).data.state,'completed');
  assert.equal(f.calls.filter(call=>call.method==='stop').length,1);
});

test('the console reports its bound VM and starts that exact target', async t => {
  const f = await fixture(t,{console:{vmName:oneGbVmName}});
  const idle = await f.api('/api/status');
  assert.equal(idle.data.vmName,oneGbVmName);
  assert.equal(idle.data.state,'idle');
  const started = await f.api('/api/start',{label:'One GB reference'});
  assert.equal(started.status,202);
  assert.equal(started.data.vmName,oneGbVmName);
  await wait(0);
  assert.equal(f.calls.find(call=>call.method==='start').args.vmName,oneGbVmName);
  const active = await f.api('/api/status');
  assert.equal(active.data.vmName,oneGbVmName);
  assert.equal(active.data.state,'recording');
  await f.api('/api/stop');
  await wait(0);
  assert.equal((await f.api('/api/status')).data.vmName,oneGbVmName);
});

test('status and stop remain responsive while native startup is still pending', async t => {
  const pending = deferred();
  let stopCalls=0;
  const f = await fixture(t,{controller:{start:()=>pending.promise,async stop(id){stopCalls++;return {recordingId:id,state:'completed'};},async status(id){return {recordingId:id,state:stopCalls?'completed':'recording'};}}});
  assert.equal((await f.api('/api/start',{label:'pending'})).status,202);
  assert.equal((await f.api('/api/status')).data.state,'starting');
  assert.equal((await f.api('/api/stop')).status,202);
  assert.equal(stopCalls,0);
  pending.resolve({recordingId:'b'.repeat(32),state:'recording'});
  await wait(0);
  assert.equal(stopCalls,1);
  assert.equal((await f.api('/api/status')).data.state,'completed');
});

test('console rejects foreign origins, forged Host values, and missing or malformed CSRF tokens', async t => {
  const f = await fixture(t);
  for (const headers of [
    {'Origin':'https://unrelated.example'},
    {'X-Recorder-Token':''},
    {'X-Recorder-Token':'0'.repeat(64)},
    {'X-Recorder-Token':'x'.repeat(64)},
  ]) assert.equal((await f.api('/api/start',{},headers)).status,403);
  const wrongHost = await new Promise((resolve,reject)=>{
    const req=http.request(f.panel.url,{headers:{Host:'unrelated.example'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
    req.on('error',reject);req.end();
  });
  assert.equal(wrongHost,403);
  assert.equal(f.calls.length,0);
});

test('console validates case duration, names, body size, and unsupported fields before native work', async t => {
  const f = await fixture(t);
  for (const body of [
    {max_duration_ms:180001}, {max_duration_ms:0}, {max_duration_ms:1.5}, {max_duration_ms:'180000'},
    {label:'x'.repeat(81)}, {label:'bad\nname'}, {command:'anything'}, {app:'Calendar'}, {note:'unsupported'},
  ]) assert.equal((await f.api('/api/start',body)).status,400,JSON.stringify(body));
  assert.equal((await f.api('/api/start','not json')).status,400);
  assert.equal((await f.api('/api/start',' '.repeat(17000))).status,413);
  assert.equal((await f.api('/api/start',{}, {'Content-Type':'text/plain'})).status,415);
  assert.equal(f.calls.length,0);
});

test('startup failures appear in status and allow a fresh case afterward', async t => {
  let attempts=0;
  const f = await fixture(t,{controller:{async start(){attempts++;if(attempts===1)throw new Error('native pipeline unavailable');return {recordingId:'c'.repeat(32),state:'recording'};}}});
  assert.equal((await f.api('/api/start')).status,202);
  await wait(0);
  const failed=await f.api('/api/status');
  assert.equal(failed.data.state,'failed');
  assert.match(failed.data.error,/native pipeline unavailable/);
  assert.equal((await f.api('/api/start',{label:'retry',max_duration_ms:1000})).status,202);
  await wait(0);
  assert.equal((await f.api('/api/status')).data.state,'recording');
});

test('an earlier case status response cannot replace a newly started case', async t => {
  const oldStatus = deferred(), queried = deferred();
  let starts=0, holdOldStatus=true;
  const f = await fixture(t,{controller:{
    async start(){starts++;return {recordingId:String(starts).repeat(32),state:'recording'};},
    async status(id){if(holdOldStatus&&id==='1'.repeat(32)){queried.resolve();return oldStatus.promise;}return {recordingId:id,state:'recording'};},
    async stop(id){return {recordingId:id,state:'completed'};},
  }});
  await f.api('/api/start');await wait(0);
  const delayed = f.api('/api/status');
  await queried.promise;
  await f.api('/api/stop');await wait(0);
  await f.api('/api/start');await wait(0);
  holdOldStatus=false;
  oldStatus.resolve({recordingId:'1'.repeat(32),state:'completed'});
  const result=await delayed;
  assert.equal(result.data.recordingId,'2'.repeat(32));
  assert.equal(result.data.state,'recording');
});

test('an idle console exits even if the page keeps polling status', async t => {
  const idle=deferred();
  const f=await fixture(t,{console:{idleTimeoutMs:100,onIdle:()=>idle.resolve()}});
  const polling=setInterval(()=>{void f.api('/api/status').catch(()=>undefined);},20);
  try { await Promise.race([idle.promise,wait(1500).then(()=>{throw new Error('idle console did not close');})]); }
  finally { clearInterval(polling); }
});
