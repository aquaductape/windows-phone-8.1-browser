import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,realpath,access,rm,readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {createDevSnapshot} from '../../tools/dev-snapshot-server.mjs';
import {sweepDevSnapshots} from '../../tools/dev-snapshot-cleanup.mjs';
import {fingerprintReplaySources} from '../../tools/native-replay-snapshot.mjs';

async function fixture(t){
 const directory=await mkdtemp(path.join(os.tmpdir(),'windows-phone-dev-snapshot-'));
 t.after(async()=>{
  const absolute=path.resolve(directory);
  if(path.dirname(absolute)!==path.resolve(os.tmpdir())||!path.basename(absolute).startsWith('windows-phone-dev-snapshot-'))throw new Error('Unexpected fixture cleanup target');
  await rm(absolute,{recursive:true,force:true});
 });
 const source=path.join(directory,'source'),parent=path.join(directory,'snapshots');
 await Promise.all(['src','public','node_modules','tools'].map(name=>mkdir(path.join(source,name),{recursive:true})));
 await Promise.all([
  writeFile(path.join(source,'src/main.jsx'),'export const version=1;'),
  writeFile(path.join(source,'public/asset.bin'),Buffer.from([0,255,1,128])),
  writeFile(path.join(source,'tools/motion-tables.mjs'),'export const motionTables=()=>({});'),
  ...['index.html','vite.config.js','package.json','package-lock.json'].map(name=>writeFile(path.join(source,name),name==='vite.config.js'?'export default {};':'{}')),
  writeFile(path.join(source,'.env'),'PRIVATE_TOKEN=fixture-only-do-not-copy'),
  writeFile(path.join(source,'README.md'),'unrelated source content')
 ]);
 return{source,parent};
}

test('DEV snapshots copy only browser inputs, isolate caches and survive later source saves',async t=>{
 const {source,parent}=await fixture(t),before=await fingerprintReplaySources(source);
 const snapshot=await createDevSnapshot(source,{port:5193,parent});
 assert.deepEqual(snapshot.fingerprint,before);
 assert.deepEqual(await fingerprintReplaySources(snapshot.directory),before);
 assert.equal(await realpath(path.join(snapshot.directory,'node_modules')),await realpath(path.join(source,'node_modules')));
 assert.match(await readFile(path.join(snapshot.directory,'vite-snapshot.config.mjs'),'utf8'),/cacheDir/);
 await assert.rejects(access(path.join(snapshot.directory,'.env')));
 await assert.rejects(access(path.join(snapshot.directory,'README.md')));
 await writeFile(path.join(source,'src/main.jsx'),'export const version=2;');
 assert.equal(await readFile(path.join(snapshot.directory,'src/main.jsx'),'utf8'),'export const version=1;');
 assert.deepEqual(await fingerprintReplaySources(snapshot.directory),before);
});

test('a source save during copying rejects the mixed tree and atomically publishes a consistent retry',async t=>{
 const {source,parent}=await fixture(t);
 const snapshot=await createDevSnapshot(source,{port:5192,parent,onCopied:async({attempt})=>{
  if(attempt===1)await writeFile(path.join(source,'src/main.jsx'),'export const version=2;');
 }});
 assert.equal(snapshot.attempt,2);
 assert.equal(await readFile(path.join(snapshot.directory,'src/main.jsx'),'utf8'),'export const version=2;');
 assert.deepEqual(snapshot.fingerprint,await fingerprintReplaySources(source));
 assert.deepEqual(await fingerprintReplaySources(snapshot.directory),snapshot.fingerprint);
 assert.ok((await readdir(parent)).every(name=>!name.startsWith('.pending-')));
});

test('a manifest write failure leaves no published or pending DEV snapshot', async t => {
 const {source,parent}=await fixture(t);
 await assert.rejects(createDevSnapshot(source,{
  parent,
  onCopied:({pending})=>mkdir(path.join(pending,'snapshot.json'))
 }),{code:'EISDIR'});
 assert.deepEqual(await readdir(parent),[]);
 await access(path.join(source,'node_modules'));
});

test('only copies whose server has gone are deleted, and never the dependencies they link to',async t=>{
 const {source,parent}=await fixture(t),dependency=path.join(source,'node_modules/keep.js');await writeFile(dependency,'kept');
 const made=async owner=>{
  const {directory}=await createDevSnapshot(source,{parent}),file=path.join(directory,'snapshot.json'),manifest=JSON.parse(await readFile(file,'utf8'));
  assert.equal(manifest.pid,process.pid);await writeFile(file,JSON.stringify({...manifest,pid:owner}));return path.basename(directory);
 };
 const gone=spawnSync(process.execPath,['-e','']).pid,running=await made(process.pid),ended=await made(gone),unknown=await made(undefined);
 await mkdir(path.join(parent,'.pending-fresh'));
 assert.deepEqual(await sweepDevSnapshots(parent),[ended]);
 assert.deepEqual((await readdir(parent)).sort(),['.pending-fresh',running,unknown].sort());
 assert.equal(await readFile(dependency,'utf8'),'kept');
 assert.deepEqual(await sweepDevSnapshots(path.join(parent,'missing')),[]);
});
