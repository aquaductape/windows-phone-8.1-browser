import {editExit} from './start-edit-motion.js';
// 6c outside19: source5130 is absent at+58.62ms; source5132–5160
// return from .9 around screen centre. Time is relative to the56.54ms cut.
export const arrowOutside=[[0,.9,0],[7,.9,0],[7.001,.9,1],[15.9814,.899904,1],[71.5524,.947204,1],[140.9857,.985483,1],[210.446,1,1]];
export function playStartArrowExit(arrow,display,{outside=false,startedAt=performance.now(),frame}={}){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),origin=arrow.style.transformOrigin,poses=outside?arrowOutside:editExit.map(([time,p])=>[time,.9+.1*p,1]);
 let animation,canceled=false;
 const cancel=()=>{if(canceled)return;canceled=true;reduced.removeEventListener('change',change);animation?.cancel();arrow.style.transformOrigin=origin},change=()=>{if(reduced.matches)cancel()};
 if(reduced.matches&&frame===undefined)return{cancel};
 const box=arrow.getBoundingClientRect(),screen=display.getBoundingClientRect(),duration=poses.at(-1)[0];arrow.style.transformOrigin=`${screen.left+screen.width/2-box.left}px ${screen.top+screen.height/2-box.top}px`;
 animation=arrow.animate(poses.map(([time,scale,shown])=>({offset:time/duration,transform:`scale(${scale})`,visibility:shown?'visible':'hidden'})),{duration,easing:'linear',fill:'both'});
 if(frame!==undefined)animation.pause();animation.currentTime=Math.max(0,Math.min(duration,frame??performance.now()-startedAt));
 reduced.addEventListener('change',change);animation.finished.catch(()=>{}).then(cancel);return{cancel};
}
