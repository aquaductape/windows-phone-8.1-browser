import {readdir,readFile,rm,stat,unlink} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const folder=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../test-results-dev-snapshots');
const alive=pid=>{try{process.kill(pid,0);return true}catch(error){return error.code==='EPERM'}};

export async function removeDevSnapshot(directory){
 // The dependencies are a junction to the project's own: drop the link before anything walks the tree.
 await unlink(path.join(directory,'node_modules')).catch(error=>{if(error.code!=='ENOENT')throw error});
 await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:100});
}

/** Deletes the copies whose server has gone. One in use, or without a recorded owner, stays; so does a copy still being
 * made, unless an hour has passed. A copy that can't be deleted now is left for the next run. */
export async function sweepDevSnapshots(parent=folder){
 const removed=[];
 for(const entry of await readdir(parent,{withFileTypes:true}).catch(()=>[])){
  if(!entry.isDirectory())continue;
  const directory=path.join(parent,entry.name);
  try{
   if(entry.name.startsWith('.pending-')){if(Date.now()-(await stat(directory)).mtimeMs<3600000)continue}
   else{const {pid}=JSON.parse(await readFile(path.join(directory,'snapshot.json'),'utf8'));if(!Number.isInteger(pid)||alive(pid))continue}
   await removeDevSnapshot(directory);removed.push(entry.name);
  }catch{}
 }
 return removed;
}

/** Playwright reporter: by onExit the test server is closed. On Windows it is killed, so it can't tidy up itself. */
export default class DevSnapshotCleanup{
 printsToStdio(){return false}
 async onExit(){await sweepDevSnapshots()}
}
