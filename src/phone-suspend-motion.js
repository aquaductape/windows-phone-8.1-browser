import {playNativeSequence} from './motion-player.js';
import {phoneSelector as selector} from './phone-motion.js';
import rows,{phoneSuspendPlanes,phoneSuspendTiming} from './phone-suspend-data.js';
export {phoneSuspendTiming} from './phone-suspend-data.js';

const identity=[1,0,0,0,1,0,0,0];
const translated=(time,y,alpha=1)=>[time,alpha,1,0,0,0,1,y,0,0];
export const phoneSuspendSequence=[0,phoneSuspendTiming.entry,{
 body:rows.map(([time,index])=>[time,index===-2?0:1,...(index===-1?identity:phoneSuspendPlanes[index===-2?phoneSuspendPlanes.length-1:index])]),
 bar:rows.map(([time,,y])=>translated(time,y)),
 commands:rows.map(([time,,bar,y,alpha])=>translated(time,y-bar,alpha))
},1000];

/** The Start button suspends Phone with a shared body and independent app bar. */
export function playPhoneSuspendExit(root=document,options={}){
 const footer=root.querySelector('.native-phone>footer'),overflow=footer?.style.overflow;
 if(footer)footer.style.overflow='hidden';
 const player=playNativeSequence(phoneSuspendSequence,selector,{...options,root});
 let canceled=false;
 const cancel=()=>{if(canceled)return;canceled=true;player();if(footer)footer.style.overflow=overflow};
 return Object.assign(cancel,player);
}
