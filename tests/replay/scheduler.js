import {performance} from 'node:perf_hooks';

function pause(ms,signal){
 return new Promise((resolve,reject)=>{
  const done=()=>{signal?.removeEventListener('abort',abort);resolve()};
  const timer=setTimeout(done,Math.max(0,ms));
  const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(signal.reason)};
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
 });
}

/** Absolute deadlines, with no awaited dispatch work. A slow screenshot/CDP
 * acknowledgement must neither stretch later contacts nor delete path samples.
 * Callers own/await the asynchronous work returned from their dispatch callback.
 */
export async function scheduleAbsolute(events,{origin,dispatch,clock=()=>performance.now(),signal,sleep=pause}={}) {
 let index=0;
 while(index<events.length){
  signal?.throwIfAborted();
  const now=clock()-origin;
  if(events[index].atMs>now){await sleep(events[index].atMs-now,signal);continue}
  do{signal?.throwIfAborted();dispatch(events[index++],clock()-origin)}
  while(index<events.length&&events[index].atMs<=clock()-origin);
 }
}
