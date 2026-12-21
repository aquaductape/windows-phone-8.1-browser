import {interpolateSample} from './motion-math.js';
import {ownEditOrigins} from './edit-origins.js';

// 0b6407–6435, relative to the separately owned56.54ms outside cut.
// time×100, Calendar width−175, blue−153, Phone x/y, width+height, Calendar y.
const rows=[[0,0,0,36,80,418,497],[118,0,0,36,80,418,497],[2197,9,33,35,77,413,497],[3588,15,56,34,74,410,497],[4977,19,71,33,71,409,497],[6366,23,82,31,69,409,497],[7754,26,88,30,66,410,498],[9838,29,93,29,64,412,498],[11228,30,96,28,63,412,498],[12617,32,98,27,61,414,499],[14006,33,99,26,60,415,499],[15395,34,100,26,59,416,499],[16784,34,101,25,58,417,500],[18869,35,101,25,57,418,500],[19563,35,102,24,56,420,500]];
export const outsideExitDuration=195.6289;
const decode=([time,p,a,x,y,size,calendarY],last=false)=>[last?outsideExitDuration:time/100,p/35,a/102,x,y,size,calendarY];
const poses=rows.map((row,i)=>decode(row,i===rows.length-1));
export const outsideExitPose=ms=>interpolateSample(poses,ms);

// Preserve the actual lifted start and normal end; native opaque-pixel widths
// differ by1px at those endpoints, while the independent shrink stays intact.
export function outsideSelectedRect(from,to,[,p,,x,y,size]){
 return[to.x+(from.x-to.x)*(x-24)/12,to.y+(from.y-to.y)*(y-56)/24,
  to.width*size/420+(from.width-to.width*209/210)*(1-p),
  to.height*size/420+(from.height-to.height*209/210)*(1-p)];
}

export function playStartOutsideExit(snapshot,{grid,selected,from,frame}={}){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),animations=[];
 let restore=()=>{};
 let canceled=false;
 const cancel=()=>{if(canceled)return;canceled=true;reduced.removeEventListener('change',change);animations.forEach(a=>a.cancel());restore()};
 const change=()=>{if(reduced.matches)cancel()};
 if(!grid||grid.isConnected===false||reduced.matches&&frame===undefined)return{kind:'outside',cancel};
 // Read the normal layout before any initial animation pose affects ancestors.
 const box=grid.getBoundingClientRect(),origin=getComputedStyle(grid).transformOrigin.split(' ').map(parseFloat),to=selected?.getBoundingClientRect(),initial=snapshot.find(([element])=>element===grid)?.[1]??.9;
 const center=[box.left+origin[0],box.top+origin[1]],ratio=grid.closest('.phone').clientWidth/480;
 restore=ownEditOrigins(snapshot.filter(([element])=>element!==grid).map(([element])=>element));
 for(const[element,scale,alpha]of snapshot){
  const keyframes=poses.map(pose=>{
   const[ms,p,a,,,,calendarY]=pose,g=initial+(1-initial)*p,b=25/27+2/27*p,shift=(calendarY-(400+100*(.9+.1*p)+105*(1-b)*(.9+.1*p)))*ratio;
   let transform=`scale(${scale+(1-scale)*p})`;
   if(element===selected&&from&&to){
    const[x,y,w,h]=outsideSelectedRect(from,to,pose),sx=w/(to.width*g),sy=h/(to.height*g);
    const tx=(x-center[0]-(to.x-center[0])*g)/g-(1-sx)*to.width/2,ty=(y-center[1]-(to.y-center[1])*g-shift)/g-(1-sy)*to.height/2;
    transform=`matrix(${sx},0,0,${sy},${tx},${ty})`;
   }
   return{offset:ms/outsideExitDuration,transform,translate:element===grid?`0 ${shift}px`:'0 0',opacity:alpha+(1-alpha)*a};
  });
  const animation=element.animate(keyframes,{duration:outsideExitDuration,easing:'linear',fill:'both'});
  if(frame!==undefined){animation.pause();animation.currentTime=Math.max(0,Math.min(outsideExitDuration,frame))}
  animations.push(animation);
 }
 reduced.addEventListener('change',change);
 Promise.all(animations.map(a=>a.finished.catch(()=>{}))).then(cancel);
 return{kind:'outside',cancel};
}
