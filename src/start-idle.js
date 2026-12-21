import paths,{idleDuration} from './start-idle-data.js';

/** Independent compositor translation; selection, resize and feather own transform. */
export function playStartIdle(grid,selected,phase=0,density=1){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),animations=[];
 const started=performance.now()-phase,ratio=grid.closest('.phone').clientWidth/480*density;
 let canceled=false;
 function sync(){
  animations.splice(0).forEach(animation=>animation.cancel());
  if(canceled||reduced.matches)return;
  const time=document.timeline.currentTime,elapsed=performance.now()-started;
  [...grid.querySelectorAll('[data-tile-id]')].forEach((slot,index)=>{
   const id=slot.dataset.tileId;if(id===selected)return;
   const observed=paths[id],points=observed||paths.people,offset=observed?0:index*731;
   const animation=slot.querySelector('.native-start-tile').animate(points.map(([ms,x,y])=>({offset:ms/idleDuration,translate:`${x*ratio/.9}px ${y*ratio/.9}px`})),{duration:idleDuration,iterations:Infinity,easing:'linear'});
   animation.startTime=time-(elapsed+offset)%idleDuration;animations.push(animation);
  });
 }
 sync();reduced.addEventListener('change',sync);
 return()=>{if(canceled)return;canceled=true;reduced.removeEventListener('change',sync);animations.splice(0).forEach(animation=>animation.cancel())};
}
