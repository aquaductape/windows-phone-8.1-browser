import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { connectRecorderProxy } from '../dist/recorder-proxy.js';

const id = 'a'.repeat(32), foreignId = 'b'.repeat(32), token = 'c'.repeat(64);
const oneGbVmName = 'Emulator 8.1 WVGA 4 inch.caleb taylor';
const input = () => ({vmName:'Windows Phone 8.1',label:'My native reference',maxDurationMs:180000,maxFps:144,manualGestures:true});
async function fixture(t, {neverReady=false, wrongCase=false, htmlBytes=0, vmName='Windows Phone 8.1', omitVmName=false}={}) {
  let state='idle', currentId, label, polls=0;
  const requests=[], localCalls=[];
  const snapshot=()=>({state,...(omitVmName?{}:{vmName}),recordingId:currentId??null,...(currentId?{recording:{recordingId:currentId,state,manifest:{recordingId:currentId,label,vmName}}}:{})});
  const server=http.createServer(async(req,res)=>{
    const chunks=[]; for await (const chunk of req) chunks.push(chunk);
    const body=Buffer.concat(chunks).toString();
    requests.push({path:req.url,method:req.method,body:body?JSON.parse(body):undefined});
    if(req.method==='GET') {res.end(htmlBytes?'x'.repeat(htmlBytes):`<script>const token="${token}";</script>`);return;}
    if(req.headers['x-recorder-token']!==token){res.writeHead(403);res.end(JSON.stringify({error:'Token missing'}));return;}
    if(req.url==='/api/start'){label=JSON.parse(body).label;state='starting';res.writeHead(202);res.end(JSON.stringify(snapshot()));return;}
    if(req.url==='/api/status'){
      if(state==='starting'&&!neverReady&&++polls>=2){state='recording';currentId=wrongCase?foreignId:id;if(wrongCase)label='A different case';}
      res.end(JSON.stringify(snapshot()));return;
    }
    if(req.url==='/api/stop'){state='completed';res.writeHead(202);res.end(JSON.stringify(snapshot()));return;}
    res.writeHead(404);res.end(JSON.stringify({error:'Not found'}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const local={
    async status(recordingId){localCalls.push({method:'status',id:recordingId});return {recordingId,state};},
    async list(limit){localCalls.push({method:'list',limit});return {rootDirectory:'fixture-root',recordings:[]};},
  };
  return {url:`http://127.0.0.1:${server.address().port}/`,local,requests,localCalls,
    setForeign(){state='recording';currentId=foreignId;label='Another panel';}};
}

test('proxy accepts only a root loopback HTTP backend before connecting',async()=>{
  const local={status(){throw Error('not reached');},list(){throw Error('not reached');}};
  for(const url of ['https://127.0.0.1/','http://localhost/','http://example.com/','http://127.0.0.1/path','http://127.0.0.1/?token=x','http://user@127.0.0.1/','http://127.0.0.1/#x'])
    await assert.rejects(connectRecorderProxy(local,url),/loopback/);
});

test('connecting and browsing saved recordings never starts the remote native recorder',async t=>{
  const f=await fixture(t);
  const proxy=await connectRecorderProxy(f.local,f.url);
  await proxy.list(20);await proxy.status(foreignId);await proxy.shutdown();
  assert.deepEqual(f.requests,[{path:'/',method:'GET',body:undefined}]);
  assert.deepEqual(f.localCalls,[{method:'list',limit:20},{method:'status',id:foreignId}]);
});

test('proxy waits for actual recording readiness and forwards only typed manual case arguments',async t=>{
  const f=await fixture(t,{vmName:oneGbVmName});
  const proxy=await connectRecorderProxy(f.local,f.url,{pollIntervalMs:1});
  const requested={...input(),vmName:oneGbVmName};
  const first=proxy.start(requested);
  await assert.rejects(proxy.start(input()),/startup is already pending/);
  const started=await first;
  assert.equal(started.recordingId,id);assert.equal(started.state,'recording');
  assert.equal(started.manifest.vmName,oneGbVmName);
  assert.deepEqual(f.requests.slice(0,3).map(req=>req.path),['/','/api/status','/api/start']);
  assert.deepEqual(f.requests.find(req=>req.path==='/api/start').body,{label:input().label,max_duration_ms:180000});
  await proxy.stop(id);
  assert.equal(f.requests.filter(req=>req.path==='/api/stop').length,1);
  assert.equal(f.localCalls.at(-1).id,id);
});

test('proxy rejects a different or unidentified backend VM before any recording starts',async t=>{
  for(const options of [{vmName:'Windows Phone 8.1'},{vmName:oneGbVmName,omitVmName:true}]){
    const f=await fixture(t,options);
    const proxy=await connectRecorderProxy(f.local,f.url,{pollIntervalMs:1});
    await assert.rejects(proxy.start({...input(),vmName:oneGbVmName}),/different or unidentified emulator/);
    await proxy.shutdown();
    assert.deepEqual(f.requests.map(req=>req.path),['/','/api/status']);
    assert.deepEqual(f.localCalls,[]);
  }
});

test('proxy cannot stop an unowned ID or a different case now controlled by the backend',async t=>{
  const f=await fixture(t);
  const proxy=await connectRecorderProxy(f.local,f.url,{pollIntervalMs:1});
  await proxy.start(input());f.setForeign();
  await assert.rejects(proxy.stop(foreignId),/does not own/);
  await assert.rejects(proxy.stop(id),/another case/);
  await proxy.shutdown();
  assert.equal(f.requests.filter(req=>req.path==='/api/stop').length,0);
});

test('a stalled accepted startup has a finite wait and cancels that pending startup',async t=>{
  const f=await fixture(t,{neverReady:true});
  const proxy=await connectRecorderProxy(f.local,f.url,{startupTimeoutMs:30,pollIntervalMs:1});
  await assert.rejects(proxy.start(input()),/within its time limit/);
  assert.equal(f.requests.filter(req=>req.path==='/api/stop').length,1);
});

test('an unexpected ready case is never adopted or stopped during startup cleanup',async t=>{
  const f=await fixture(t,{wrongCase:true});
  const proxy=await connectRecorderProxy(f.local,f.url,{pollIntervalMs:1});
  await assert.rejects(proxy.start(input()),/another case/);
  await proxy.shutdown();
  assert.equal(f.requests.filter(req=>req.path==='/api/stop').length,0);
});

test('shutdown stops only its owned active case without terminating the recording service',async t=>{
  const f=await fixture(t);
  const proxy=await connectRecorderProxy(f.local,f.url,{pollIntervalMs:1});
  await proxy.start(input());await proxy.shutdown();await proxy.shutdown();
  assert.equal(f.requests.filter(req=>req.path==='/api/stop').length,1);
  assert.equal((await fetch(f.url)).status,200);
});

test('proxy rejects oversized responses and unsupported capture settings before native work',async t=>{
  const huge=await fixture(t,{htmlBytes:257*1024});
  await assert.rejects(connectRecorderProxy(huge.local,huge.url),/size limit/);
  const f=await fixture(t);const proxy=await connectRecorderProxy(f.local,f.url);
  await assert.rejects(proxy.start({...input(),manualGestures:false}),/manual cases/);
  await assert.rejects(proxy.start({...input(),maxDurationMs:180001}),/manual cases/);
  assert.equal(f.requests.filter(req=>req.path==='/api/start').length,0);
});

test('an unavailable backend response has a bounded request deadline',async t=>{
  const server=http.createServer(()=>{});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const local={status(){throw Error('not reached');},list(){throw Error('not reached');}};
  const start=Date.now();
  await assert.rejects(connectRecorderProxy(local,`http://127.0.0.1:${server.address().port}/`,{requestTimeoutMs:30}));
  assert.ok(Date.now()-start<1000,'a silent local endpoint must not indefinitely block the updated panel');
});
