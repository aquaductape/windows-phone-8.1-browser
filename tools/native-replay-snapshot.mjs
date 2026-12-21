import {readdir,readFile,mkdir} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import path from 'node:path';

export const replaySourceFiles=['index.html','package.json','package-lock.json','vite.config.js','tools/motion-tables.mjs'];

export async function fingerprintReplaySources(root){
 async function files(directory){
  const entries=await readdir(path.join(root,directory),{withFileTypes:true});
  return(await Promise.all(entries.map(entry=>entry.isDirectory()?files(path.join(directory,entry.name)):[path.join(directory,entry.name)]))).flat();
 }
 const names=[...(await files('src')),...(await files('public')),...replaySourceFiles].sort();
 const contents=await Promise.all(names.map(name=>readFile(path.join(root,name))));
 const hash=createHash('sha256');let bytes=0;
 names.forEach((name,index)=>{hash.update(name.replaceAll('\\','/')+'\0');hash.update(contents[index]);hash.update('\0');bytes+=contents[index].length});
 return{sha256:hash.digest('hex'),fileCount:names.length,bytes};
}

/** A fresh build target is always checked to remain inside the explicitly
 * named output directory. Existing source/dist/results are never cleared.
 * An edit during build rejects that snapshot; each retry uses a new target.
 */
export async function buildReplaySnapshot(root,output,{signal}={}){
 for(let attempt=1;attempt<=3;attempt++){
  signal?.throwIfAborted();
  const before=await fingerprintReplaySources(root);
  const directory=path.resolve(output,'snapshots',randomUUID());
  const relative=path.relative(path.resolve(output),directory);
  if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Snapshot target must remain inside the replay output directory');
  await mkdir(directory,{recursive:true});
  await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,[path.join(root,'node_modules/vite/bin/vite.js'),'build','--outDir',directory,'--bypass-lock'],{cwd:root,stdio:['ignore','pipe','pipe'],windowsHide:true,signal});
   let log='';child.stdout.on('data',chunk=>{log+=chunk});child.stderr.on('data',chunk=>{log+=chunk});
   child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error(`Snapshot build failed (${code}): ${log.slice(-4000)}`)));
  });
  const after=await fingerprintReplaySources(root);
  if(before.sha256===after.sha256)return{mode:'production-snapshot',directory,fingerprint:before,attempt};
  console.log(`Source changed during snapshot build; rejecting attempt${attempt}`);
 }
 throw new Error('Source kept changing during three snapshot builds; wait for a stable source interval');
}
