// 6c step10: old controls last7.533/absent21.457ms; new controls
// absent42.257/present56.181ms after up. Cuts bisect those observed brackets.
export const selectionHide=14.5,selectionShow=49.22;
// After up: new face scale/alpha, old face scale/alpha, new control alpha.
// Scale is relative to the selected face. Native compact Kid144px/Mail66px.
export const selectionMotion=[
 [49.22,.833333,.6,1,1,0],[56.1815,.833333,.6,1,1,.658824],
 [70.0576,.923611,.815686,.909091,.780392,.85098],
 [83.9383,.972222,.878431,.886364,.717647,.905882],
 [97.8483,1.020833,.917647,.856061,.678431,.937255],
 [132.5863,1.048611,.945098,.856061,.65098,.956863],
 [160.3458,1.038194,.976471,.840909,.619608,.980392],
 [188.124,1.024306,.988235,.833333,.607843,.992157],
 [222.8916,1.010417,.996078,.833333,.6,.996078],
 [250.6344,1,1,.833333,.6,1],[403.4602,1,1,.833333,.6,1]
];
export function playStartSelection(grid,previous,id,startedAt,frame){
 const old=grid.querySelector(`[data-tile-id="${previous}"]`),next=grid.querySelector(`[data-tile-id="${id}"]`),animations=[],duration=selectionMotion.at(-1)[0]-selectionShow;
 const animate=(element,poses)=>{if(element)animations.push(element.animate(poses,{duration,easing:'linear',fill:'both'}))};
 for(const[slot,scale,alpha]of [[old,3,4],[next,1,2]]){
  if(!slot)continue;
  animate(slot,selectionMotion.map(row=>({offset:(row[0]-selectionShow)/duration,transform:`scale(${row[scale]*1.111111})`})));
  animate(slot.querySelector('.native-start-tile'),selectionMotion.map(row=>({offset:(row[0]-selectionShow)/duration,transform:'none',translate:'0px',opacity:row[alpha]})));
 }
 for(const control of next?.querySelectorAll('[data-tile-control]')||[])animate(control,selectionMotion.map(row=>({offset:(row[0]-selectionShow)/duration,opacity:row[5]})));
 const elapsed=frame??Math.max(0,performance.now()-startedAt);
 for(const animation of animations){if(frame!==undefined)animation.pause();animation.currentTime=Math.min(duration,elapsed)}
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let canceled=false;const cancel=()=>{if(canceled)return;canceled=true;reduced.removeEventListener('change',reduce);animations.forEach(animation=>animation.cancel())},reduce=()=>{if(reduced.matches)cancel()};
 reduced.addEventListener('change',reduce);reduce();
 Promise.all(animations.map(animation=>animation.finished.catch(()=>{}))).then(cancel);
 return{kind:'selection',cancel};
}
