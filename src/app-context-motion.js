// Original WGC PTS and menu-height/blue-channel samples from session4f045acc….
// Context begins with a slow backdrop withdrawal; the menu unfolds after312ms.
export const contextEntry=[
 [0,1,0],[34.72,.992157,0],[69.45,.976471,0],[104.19,.964706,0],
 [138.92,.952941,0],[173.64,.941176,0],[208.36,.921569,0],
 [243.11,.901961,0],[277.81,.866667,0],[312.57,.839216,.017857],
 [347.28,.803922,.232143],[382.1,.768627,.446429],[416.76,.698039,.758929],
 [451.48,.643137,.901786],[486.2,.6,.973214],[520.93,.6,1]
];
// Back removes the menu immediately. Its backdrop has a separate accelerating
// return, measured from first hidden-menu frame738 to restored frame780.
export const contextExit=[[0,1],[20.8,1],[41.64,.960784],[62.47,.921569],[83.31,.901961],[104.16,.872549],[124.98,.813725],[145.82,.77451],[166.65,.676471],[187.49,.627451],[208.36,.558824],[229.16,.411765],[250,.323529],[270.83,.098039],[291.67,0]];
export function playAppContext(surface,menu){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),animations=[];
 let canceled=false,closing=false,complete;
 const stop=()=>animations.splice(0).forEach(animation=>animation.cancel());
 const finish=()=>{if(!canceled){const done=complete;complete=undefined;done?.()}};
 const changed=()=>{if(reduced.matches){stop();if(closing)finish()}};
 const cancel=()=>{if(canceled)return;canceled=true;stop();reduced.removeEventListener('change',changed)};
 reduced.addEventListener('change',changed);
 if(!reduced.matches){
  const duration=520.93;
  animations.push(surface.animate(contextEntry.map(([ms,alpha])=>({offset:ms/duration,transform:`scale(${1-(1-alpha)/8})`,opacity:alpha})),{duration,easing:'linear'}),menu.animate(contextEntry.map(([ms,,height])=>({offset:ms/duration,transform:`scaleY(${height})`})),{duration,easing:'linear'}));
 }
 cancel.close=done=>{
  if(canceled||closing)return;closing=true;complete=done;
  const style=getComputedStyle(surface),scale=Number(style.transform.match(/matrix(?:3d)?\(([^,]+)/)?.[1]||1),alpha=Number(style.opacity);
  stop();menu.style.visibility='hidden';
  if(reduced.matches){finish();return}
  const duration=contextExit.at(-1)[0],animation=surface.animate(contextExit.map(([ms,left])=>({offset:ms/duration,transform:`scale(${1-(1-scale)*left})`,opacity:1-(1-alpha)*left})),{duration,easing:'linear',fill:'forwards'});
  animations.push(animation);animation.finished.then(finish,()=>{});
 };
 return cancel;
}
