import {ownEditOrigins} from './edit-origins.js';
import {startResizeMotion} from './start-resize-motion.js';

// Measured native hold entry: session7c7dd6c…, source217–273, original WGC PTS.
// Columns: ms, grid scale, background tile scale, held tile scale, background alpha.
// The selected tile's held tilt relaxes separately on pointer release.
export const editEntry=[
 [0,1,1,1.033333,1],[27.755,.990413,.971216,1.067375,.866667],
 [55.528,.973126,.949322,1.140165,.717647],[83.327,.960632,.936883,1.199607,.65098],
 [111.108,.949159,.92814,1.184005,.619608],[138.885,.936665,.925268,1.174379,.607843],
 [166.656,.929986,.926794,1.157212,.6],[194.478,.924171,.922319,1.143882,.6],
 [222.235,.920399,.926099,1.14857,.6],[250.015,.917492,.923844,1.14702,.6],
 [277.781,.914584,.921574,1.145459,.6],[305.559,.909791,.921195,1.14626,.6],
 [333.352,.907905,.923109,1.143396,.6],[361.128,.904998,.920813,1.14707,.6],
 [388.925,.904998,.920813,1.141808,.6],[400,.9,.925926,1.14,.6]
];
// Native Back: session102650a…, Calendar175→210px and alpha .6→1.
export const editExit=[[0,0,0],[41.68,.242857,.32353],[83.34,.657143,.80392],[125.02,.814286,.91176],[159.74,.942857,.97059],[201.41,.971429,.9902],[243.09,1,1]];

export function captureStartEdit(grid){
 return [grid,...grid.querySelectorAll('.native-start-slot,.native-start-tile')].map(element=>{
  const {transform,opacity,translate}=getComputedStyle(element),[x,y]=translate.split(' ').map(value=>parseFloat(value)||0);
  return [element,Number(transform.match(/matrix(?:3d)?\(([^,]+)/)?.[1]||1),Number(opacity),x,y||0];
 }).filter(([,scale,opacity,x,y])=>scale!==1||opacity!==1||x||y);
}
export function playStartEditExit(snapshot,grid){
 const restore=ownEditOrigins(grid?snapshot.filter(([element])=>element!==grid).map(([element])=>element):[]);
 const animations=snapshot.map(([element,scale,alpha,x,y])=>element.animate(editExit.map(([ms,p,a])=>({offset:ms/243.09,transform:`scale(${scale+(1-scale)*p})`,translate:`${x*(1-p)}px ${y*(1-p)}px`,opacity:alpha+(1-alpha)*a})),{duration:243.09,easing:'linear'}));
 let canceled=false;
 const cancel=()=>{if(canceled)return;canceled=true;animations.forEach(animation=>animation.cancel());restore()};
 Promise.all(animations.map(animation=>animation.finished.catch(()=>{}))).then(cancel);
 return {cancel};
}
export const captureStartLayout=grid=>new Map([...grid.querySelectorAll('[data-tile-id]')].map(element=>[element.dataset.tileId,element.getBoundingClientRect()]));
// 0b1b7d…, source5344–5380: the lifted face returns independently of idle.
// The observed release-to-first-return delay is40ms; host/guest input latency
// cannot be separated from the native delay in this manual recording.
export const dropReturn=[[0,1],[27.78,.65],[55.57,.46],[83.37,.31],[111.12,.19],[138.9,.1],[166.68,.05],[194.46,.02],[250.04,0]];
export function playStartDrop(grid,id,before){
 const slot=grid.querySelector(`[data-tile-id="${id}"]`),next=slot.getBoundingClientRect(),x=(before.left-next.left)/.9,y=(before.top-next.top)/.9;
 const animations=[slot.animate(dropReturn.map(([ms,left])=>({offset:ms/250.04,translate:`${x*left}px ${y*left}px`})),{delay:40,duration:250.04,easing:'linear',fill:'backwards'})];
 for(const element of slot.querySelectorAll('.native-start-tile,.native-start-edit-control'))animations.push(element.animate([{opacity:element.hasAttribute('data-tile-control')?0:.85},{opacity:element.hasAttribute('data-tile-control')?0:.85}],{duration:40}));
 return {cancel(){animations.forEach(animation=>animation.cancel())}};
}
export function playStartReflow(grid,id,before){
 const animations=[];
 for(const slot of grid.querySelectorAll('[data-tile-id]')){
  if(slot.dataset.tileId===id)continue;
  const previous=before.get(slot.dataset.tileId),next=slot.getBoundingClientRect();if(!previous)continue;
  const x=(previous.left-next.left)/.9,y=(previous.top-next.top)/.9;
  if(Math.abs(x)+Math.abs(y)<.1)continue;
  animations.push(slot.animate(dropReturn.map(([ms,left])=>({offset:ms/250.04,transform:`translate(${x*left}px,${y*left}px)`})),{duration:250.04,easing:'linear'}));
 }
 return {cancel(){animations.forEach(animation=>animation.cancel())}};
}
export function playStartResize(grid,id,previous,before,frame){
 const animations=[],tile=grid.querySelector(`[data-tile-id="${id}"]>.native-start-tile`);
 if(!tile)return {cancel(){}};
 for(const element of grid.querySelectorAll('[data-tile-id]')){
  if(element.dataset.tileId===id)continue;
  const old=before.get(element.dataset.tileId),next=element.getBoundingClientRect();if(!old)continue;
  const x=(old.left-next.left)/.9,y=(old.top-next.top)/.9;
  if(Math.abs(x)+Math.abs(y)<.1)continue;
  animations.push(element.animate(editEntry.map(([ms,s])=>({offset:ms/400,transform:`translate(${x*(s-.9)/.1}px,${y*(s-.9)/.1}px)`})),{duration:400,easing:'linear'}));
 }
 const oldOrigin=tile.style.transformOrigin;tile.style.transformOrigin='50% 0';
 // Template controls already occupy their new anchors. Only the face pops,
 // grows, or slides; Phone's three source-backed profiles are distinct.
 const poses=startResizeMotion[previous],duration=poses.at(-1)[0],ratio=tile.clientWidth/210;
 animations.push(tile.animate(poses.map(([ms,value])=>({offset:ms/duration,transform:previous==='wide'?`translateX(${value*ratio}px)`:`scale(${value})`})),{duration,easing:'linear'}));
 if(frame!==undefined)for(const animation of animations){animation.pause();animation.currentTime=Math.max(0,Math.min(frame,animation.effect.getTiming().duration))}
 let canceled=false;
 const cancel=()=>{if(canceled)return;canceled=true;animations.forEach(animation=>animation.cancel());tile.style.transformOrigin=oldOrigin};
 Promise.all(animations.map(animation=>animation.finished.catch(()=>{}))).then(cancel);
 return {cancel};
}

export const unpinGhost=[[0,1,1],[41.66,.771429,.654902],[83.32,.666667,.486275],[125,.571429,.301961],[159.73,.533333,.211765],[201.4,.504762,.113725],[243.08,.504762,.043137],[284.75,.5,0]];
export const unpinReflow=[[0,1],[20.84,.79397],[41.66,.628141],[62.5,.39196],[83.34,.311558],[104.17,.190955],[125.04,.150754],[145.87,.120603],[166.69,.070352],[187.53,.055276],[208.39,.040201],[229.21,.025126],[250.05,.015075],[270.87,.005025],[291.72,.005025],[312.57,0],[333.4,-.005025],[354.21,-.005025],[375.05,0]];
export const unpinDelay=312.53;
export function playStartUnpin(grid,before,ghost,factor){
 const animations=[ghost.animate(unpinGhost.map(([ms,scale,opacity])=>({offset:ms/284.75,transform:`scale(${factor*scale})`,opacity})),{duration:284.75,easing:'linear'})];
 animations[0].finished.catch(()=>{}).then(()=>ghost.remove());
 for(const element of grid.querySelectorAll('[data-tile-id]')){
  const old=before.get(element.dataset.tileId),next=element.getBoundingClientRect();if(!old)continue;
  const x=(old.left-next.left)/.9,y=(old.top-next.top)/.9;if(Math.abs(x)+Math.abs(y)<.1)continue;
  animations.push(element.animate(unpinReflow.map(([ms,left])=>({offset:ms/375.05,translate:`${x*left}px ${y*left}px`})),{delay:unpinDelay,duration:375.05,easing:'linear',fill:'backwards'}));
 }
 let canceled=false;const cancel=()=>{if(canceled)return;canceled=true;animations.forEach(animation=>animation.cancel());ghost.remove()};
 Promise.all(animations.map(animation=>animation.finished.catch(()=>{}))).then(cancel);
 return {kind:'unpin',cancel};
}

export function playStartEdit(grid,id){
 const animations=[],selected=grid.querySelector(`[data-tile-id="${id}"]`);
 let held,release,canceled=false;
 function animate(element,keyframes){
  const animation=element.animate(keyframes,{duration:400,easing:'linear',fill:'both'});
  animations.push(animation);return animation;
 }
 animate(grid,editEntry.map(([ms,s])=>({offset:ms/400,transform:`scale(${s})`})));
 for(const tile of grid.querySelectorAll('.native-start-tile')){
  if(tile.closest('[data-tile-id]')===selected)continue;
  animate(tile,editEntry.map(([ms,,s,,alpha])=>({offset:ms/400,transform:`scale(${s})`,opacity:alpha})));
 }
 if(selected)held=animate(selected,editEntry.map(([ms,,,s])=>({offset:ms/400,transform:`scale(${s})`})));
 function cancel(){if(canceled)return;canceled=true;animations.forEach(animation=>animation.cancel());release?.cancel()}
 return {cancel,release(){
  if(!held||canceled)return;
  const from=getComputedStyle(selected).transform;held.cancel();held=null;
  release=selected.animate([{transform:from},{transform:'scale(1.111111)'}],{duration:120,easing:'ease-out'});
 }};
}
