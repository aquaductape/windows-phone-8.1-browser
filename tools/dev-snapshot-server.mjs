import {cp,mkdir,writeFile,rename,rm,symlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {removeDevSnapshot,sweepDevSnapshots} from './dev-snapshot-cleanup.mjs';
import {fingerprintReplaySources,replaySourceFiles} from './native-replay-snapshot.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

function childPath(parent,name){
 const absolute=path.resolve(parent,name),relative=path.relative(path.resolve(parent),absolute);
 if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw new Error('DEV snapshot path must stay inside its output directory');
 return absolute;
}

/** Copy only browser inputs, verify source-before/source-after/copied hashes,
 * and atomically publish the accepted tree. onCopied is a diagnostic/test seam
 * for a source save during copying; callers normally omit it.
 */
export async function createDevSnapshot(sourceRoot,{port=5187,parent=path.join(sourceRoot,'test-results-dev-snapshots'),onCopied}={}){
 if(!Number.isInteger(port)||port<1||port>65535)throw new Error('A valid DEV snapshot port is required');
 await mkdir(parent,{recursive:true});
 for(let attempt=1;attempt<=5;attempt++){
  const token=`${port}-${randomUUID()}`,pending=childPath(parent,`.pending-${token}`),directory=childPath(parent,token);
  const before=await fingerprintReplaySources(sourceRoot);
  await mkdir(pending);
  try{
   for(const name of ['src','public',...replaySourceFiles]){
    await cp(path.join(sourceRoot,name),path.join(pending,name),{recursive:true});
   }
   await onCopied?.({attempt,pending});
   const [after,copied]=await Promise.all([fingerprintReplaySources(sourceRoot),fingerprintReplaySources(pending)]);
   if(before.sha256!==after.sha256||before.sha256!==copied.sha256){
    console.log(`[dev snapshot] source changed during copy; retrying attempt ${attempt}`);
    continue;
   }
   await symlink(path.resolve(sourceRoot,'node_modules'),path.join(pending,'node_modules'),'junction');
   // Keep dependency optimization/cache writes separate for every owned server.
   // The source config stays byte-identical and continues to enable DEV/inspect.
   await writeFile(path.join(pending,'vite-snapshot.config.mjs'),
    `import base from './vite.config.js';\nimport {mergeConfig} from 'vite';\nexport default async env=>mergeConfig(typeof base==='function'?await base(env):await base,{cacheDir:${JSON.stringify(path.join(directory,'.vite-cache'))}});\n`);
   const manifest={mode:'development-source-snapshot',pid:process.pid,port,attempt,fingerprint:before,createdUtc:new Date().toISOString()};
   await writeFile(path.join(pending,'snapshot.json'),JSON.stringify(manifest,null,2));
   await rename(pending,directory);
   return{directory,...manifest};
  }finally{
   await rm(pending,{recursive:true,force:true});
  }
 }
 throw new Error('Source changed during five DEV snapshot attempts; retry after the current save finishes');
}

export async function serveDevSnapshot({port=Number(process.env.WINDOWS_PHONE_TEST_PORT||5187),sourceRoot=root}={}){
 await sweepDevSnapshots(path.join(sourceRoot,'test-results-dev-snapshots'));
 const snapshot=await createDevSnapshot(sourceRoot,{port});
 console.log(`[dev snapshot] sha256=${snapshot.fingerprint.sha256} files=${snapshot.fingerprint.fileCount} bytes=${snapshot.fingerprint.bytes} root=${snapshot.directory}`);
 const child=spawn(process.execPath,[path.join(sourceRoot,'node_modules/vite/bin/vite.js'),snapshot.directory,
  '--config',path.join(snapshot.directory,'vite-snapshot.config.mjs'),'--host','127.0.0.1','--port',String(port),'--strictPort','--bypass-lock'],
  {cwd:snapshot.directory,stdio:'inherit',windowsHide:true});
 let stopping=false;
 const stop=()=>{if(stopping)return;stopping=true;child.kill()};
 process.on('SIGINT',stop);process.on('SIGTERM',stop);process.on('exit',stop);
 try{
  await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>{process.exitCode=code??(stopping?0:1);resolve()})});
 }finally{
  stop();process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);process.removeListener('exit',stop);
  await removeDevSnapshot(snapshot.directory).catch(()=>{});
 }
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const index=process.argv.indexOf('--port'),port=index>=0?Number(process.argv[index+1]):Number(process.env.WINDOWS_PHONE_TEST_PORT||5187);
 serveDevSnapshot({port}).catch(error=>{console.error(error);process.exitCode=1});
}
