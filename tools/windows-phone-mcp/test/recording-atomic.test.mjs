import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {writeRecordingJsonAtomic} from '../dist/recording.js';

async function temporary(t){const dir=await mkdtemp(path.join(os.tmpdir(),'phone-manifest-'));assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));assert.ok(path.basename(dir).startsWith('phone-manifest-'));t.after(()=>rm(dir,{recursive:true,force:true}));return{dir,file:path.join(dir,'manifest.json')}}

test('transient Windows manifest locks preserve the previous document and recover atomically',async t=>{
 const {dir,file}=await temporary(t);await writeFile(file,'previous');let attempts=0;const delays=[];
 await writeRecordingJsonAtomic(file,{state:'recording'},{
  rename:async(from,to)=>{assert.equal(await readFile(file,'utf8'),'previous');if(attempts++<2)throw Object.assign(new Error('sharing violation'),{code:'EPERM'});return rename(from,to)},
  sleep:async ms=>delays.push(ms)
 });
 assert.equal(attempts,3);assert.deepEqual(delays,[20,40]);
 assert.deepEqual(JSON.parse(await readFile(file,'utf8')),{state:'recording'});
 assert.deepEqual(await readdir(dir),['manifest.json']);
});

test('permanent manifest lock has a bounded retry budget and leaves the previous file intact',async t=>{
 const {dir,file}=await temporary(t);await writeFile(file,'previous');let attempts=0,totalWait=0;
 const failure=Object.assign(new Error('still locked'),{code:'EACCES'});
 await assert.rejects(writeRecordingJsonAtomic(file,{}, {rename:async()=>{attempts++;throw failure},sleep:async ms=>{totalWait+=ms}}),error=>error===failure);
 assert.equal(attempts,6);assert.equal(totalWait,620);
 assert.equal(await readFile(file,'utf8'),'previous');assert.deepEqual(await readdir(dir),['manifest.json']);
});

test('non-lock filesystem errors fail immediately and still clean the temporary file',async t=>{
 const {dir,file}=await temporary(t);let attempts=0;
 await assert.rejects(writeRecordingJsonAtomic(file,{}, {rename:async()=>{attempts++;throw Object.assign(new Error('disk full'),{code:'ENOSPC'})},sleep:async()=>assert.fail('must not retry unrelated errors')}),{code:'ENOSPC'});
 assert.equal(attempts,1);assert.deepEqual(await readdir(dir),[]);
});
