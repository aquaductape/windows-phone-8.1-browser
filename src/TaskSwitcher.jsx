import {For,Show,onSettled,untrack} from 'solid-js';
import Icon from './Icon.jsx';
import {nativeApps} from './data.js';
import {interpolateSample} from './motion-math.js';
import {trackMovement,releaseVelocity} from './release-velocity.js';
import {attachWheelSwipe} from './trackpad.js';
import './task-switcher.css';

// Original 0b1b7d… compositor poses. Each row is elapsed ms/native screen scale.
const entry=[[0,1],[27.44,.95625],[55.21,.88333],[76.07,.78333],[89.94,.73542],[103.85,.7],[117.74,.67292],[131.63,.64792],[145.53,.63125],[166.36,.61458],[180.24,.60208],[194.14,.58958],[208.05,.58125],[221.91,.57292],[242.75,.56667],[256.66,.56042],[270.54,.55625],[284.43,.55208],[312.2,.54792],[339.99,.54375],[388.6,.54],[420,.54]];
const exit=[[0,0.54],[134.91,0.54],[155.72,0.54375],[190.43,0.54792],[204.34,0.55208],[218.24,0.55625],[232.11,0.56042],[246.0,0.56458],[259.89,0.57292],[273.77,0.58542],[294.63,0.59792],[308.51,0.61458],[322.41,0.63542],[336.29,0.66042],[350.17,0.69375],[364.08,0.73542],[377.99,0.79167],[398.8,0.83333],[412.7,0.86875],[426.6,0.89792],[440.47,0.92083],[454.36,0.9375],[468.26,0.95208],[489.11,0.9625],[502.99,0.97083],[516.88,0.97917],[530.79,0.98333],[544.65,0.9875],[558.55,0.99167],[579.38,0.99375],[593.28,0.99583],[621.07,0.99792],[683.56,1.0],[684,1]];

const closeShift=[[0,0],[250,0],[273,.00364],[342,.05091],[412,.51636],[516,.98182],[620,1]];
export function captureTask(display){
 const node=display.cloneNode(true),inputs=display.querySelectorAll('input,textarea'),source=display.querySelectorAll('*'),animated=new Map(),shell=display.closest('.phone');
 // A native card is the actual last composited surface. A stopped CSS
 // animation otherwise resets Photos to its last DOM slide and People to its first mosaic.
 for(const {effect} of display.getAnimations({subtree:true})){
  const target=effect?.target;if(!target)continue;
  if(!animated.has(target))animated.set(target,new Set());
  for(const key of effect.getKeyframes())for(const prop of Object.keys(key))if(prop!=='offset'&&prop in target.style)animated.get(target).add(prop);
 }
 node.querySelectorAll('input,textarea').forEach((field,i)=>{field.value=inputs[i].value});
 node.querySelectorAll('*').forEach((el,i)=>{
  const original=source[i],props=animated.get(original);
  if(props){const style=getComputedStyle(original);for(const prop of props)el.style[prop]=style[prop]}
  if(original.scrollTop||original.scrollLeft)el.dataset.taskScroll=`${original.scrollTop},${original.scrollLeft}`;
 });
 node.querySelectorAll('[hidden],.native-action-center,.native-task-switcher,.scrim,.splash,.progress-dots').forEach(el=>el.remove());
 node.querySelectorAll('*').forEach(el=>{el.removeAttribute('id');el.style.animation='none';el.style.transition='none'});
 return {node,width:display.clientWidth,height:display.clientHeight,theme:shell.dataset.theme,accent:getComputedStyle(shell).getPropertyValue('--accent'),photo:shell.style.getPropertyValue('--start-photo')};
}

function Preview(props){
 let host;
 onSettled(()=>{
  const root=host.attachShadow({mode:'open'}),phone=document.createElement('div');
  phone.className='phone';phone.dataset.theme=props.image.theme;phone.style.cssText=`width:${props.image.width}px;height:${props.image.height}px;margin:0;--accent:${props.image.accent}`;
  if(props.image.photo){phone.dataset.photo='';phone.style.setProperty('--start-photo',props.image.photo)}
  phone.append(props.image.node.cloneNode(true));
  root.adoptedStyleSheets=[props.sheet];root.append(phone);
  phone.querySelectorAll('[data-task-scroll]').forEach(el=>{const [top,left]=el.dataset.taskScroll.split(',');el.scrollTop=top;el.scrollLeft=left});
 });
 return <div class="task-image" aria-hidden="true" ref={el=>{host=el}}/>;
}

export default function TaskSwitcher(props){
 let root,stage,track,frame,animation,drag,suppressTimer,pendingTask,pendingClose,queuedTask,alive=true,closing=false,suppress=false,index=untrack(()=>props.tasks.length)-1,offset=-index*275;
 const sheet=new CSSStyleSheet();
 sheet.replaceSync([...document.styleSheets].map(s=>{try{return [...s.cssRules].map(r=>r.cssText).join('')}catch{return ''}}).join(''));
 const scale=()=>root.closest('.phone').clientWidth/480;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const paint=x=>{
  offset=x;
  const min=-(props.tasks.length-1)*275,edge=Math.max(0,x,min-x);
  track.style.transformOrigin=x>0?'left center':'right center';
  track.style.transform=`translate3d(${x*scale()}px,0,0) scaleX(${1-Math.min(.12,edge/1800)})`;
   const active=Math.max(0,Math.min(props.tasks.length-1,Math.round(-x/275)));
   for(const card of track.children)card.toggleAttribute('data-centered',card.dataset.task===props.tasks[active]?.key);
 };
 function stop(){cancelAnimationFrame(frame);animation?.cancel();animation=null}
 function selectQueued(){const task=queuedTask;queuedTask=null;if(task&&props.tasks.includes(task))select(task)}
 function settle(next,closedAt,shifted){
  if(!alive)return;
  stop();index=Math.max(0,Math.min(props.tasks.length-1,next));const from=offset,to=-index*275,start=performance.now();
  const tick=now=>{const t=Math.min(1,closedAt?(now-closedAt)/620:(now-start)/450),fraction=reduced.matches?1:closedAt?interpolateSample(closeShift,now-closedAt)[1]:1-Math.pow(1-t,5);paint(from+(to-from)*fraction);if(shifted)root.querySelectorAll('.task-card').forEach(el=>{if(shifted.has(el.dataset.task))el.style.transform=fraction<1?`translateX(${275*(1-fraction)*scale()}px)`:''});if(t<1&&!reduced.matches)frame=requestAnimationFrame(tick);else{paint(to);closing=false;selectQueued()}};
  // A removed card changes the remaining DOM anchors immediately. Restore the
  // measured neighbor pose before paint, rather than flashing its new anchor
  // until the first display-clock callback arrives.
  tick(start);
 }
 function close(task,card,dismissOffset=0){
  if(closing)return;closing=true;stop();
  const removed=props.tasks.indexOf(task),next=Math.max(0,index-(removed<=index?1:0)),shifted=new Set(props.tasks.slice(removed+1).map(item=>item.key)),start=performance.now();
  const done=()=>{if(!alive)return;pendingClose=null;props.onClose(task);onSettled(()=>settle(next,start,shifted))};pendingClose=done;
  if(reduced.matches)return done();
  if(!dismissOffset)card.querySelector('.task-close').setAttribute('data-pressed','');
  const tick=now=>{const t=now-start;card.style.transform=`translateY(${(dismissOffset+interpolateSample([[0,0],[20,0],[65,120],[125,800]],t)[1])*scale()}px)`;if(t>20)card.querySelector('.task-close').style.visibility='hidden';if(t<125)frame=requestAnimationFrame(tick);else done()};
  frame=requestAnimationFrame(tick);
 }
 function select(task){
  if(suppress||pendingTask)return;if(closing){queuedTask=task;return}closing=true;pendingTask=task;stop();
  root.dataset.closing=task.key;
  root.querySelectorAll('.task-card').forEach(el=>{el.dataset.selected=el.dataset.task===task.key?'true':'false'});
  const clicked=props.tasks.indexOf(task);paint(-clicked*275);
  if(reduced.matches)return props.onSelect(task);
  animation=stage.animate(exit.map(([ms,s])=>({offset:ms/684,transform:`scale(${s/.54})`})),{duration:684,easing:'linear',fill:'forwards'});
  animation.finished.then(()=>{if(alive)props.onSelect(task)},()=>{});
 }
 onSettled(()=>{
  paint(offset);
  if(!reduced.matches)animation=stage.animate(entry.map(([ms,s])=>({offset:ms/420,transform:`scale(${s/.54})`})),{duration:420,easing:'linear'});
  function down(e){
   if(closing||!e.isPrimary||e.button||e.target.closest('.task-close'))return;
   stop();
   const card=e.target.closest('.task-preview')?.closest('.task-card');
   drag={id:e.pointerId,x:e.clientX,y:e.clientY,from:offset,samples:[],card:card?.querySelector('.task-close')?card:null};
   trackMovement(drag.samples,e.clientX/scale(),e.timeStamp);
  }
  function move(e){
   if(drag?.id!==e.pointerId)return;
   const dx=(e.clientX-drag.x)/scale(),dy=(e.clientY-drag.y)/scale();
   if(!drag.axis){
    if(Math.max(Math.abs(dx),Math.abs(dy))<8)return;
    drag.axis=drag.card&&dy>Math.abs(dx)?'y':'x';
    root.setPointerCapture(e.pointerId);
   }
   e.preventDefault();
   if(drag.axis==='y'){
    const displayBottom=root.getBoundingClientRect().bottom;
    // The gesture begins below the initial dead zone. Visual travel stops at
    // the glass edge while the tracked contact can continue onto the bezel.
    drag.dy=Math.max(0,(Math.min(e.clientY,displayBottom)-drag.y)/scale()-58);
    drag.card.style.transform=`translateY(${drag.dy*scale()}px)`;
    drag.card.style.opacity=String(1-Math.max(0,Math.min(.6,(drag.dy-212)*.012)));return;
   }
   trackMovement(drag.samples,e.clientX/scale(),e.timeStamp);
   const x=drag.from+dx,min=-(props.tasks.length-1)*275,bound=Math.max(min,Math.min(0,x));
   const excess=x-bound;
   paint(bound+excess/(1+Math.abs(excess)/245));
  }
  function up(e){
   if(drag?.id!==e.pointerId)return;
   const old=drag;drag=null;
   if(root.hasPointerCapture(e.pointerId))root.releasePointerCapture(e.pointerId);
   if(!old.axis){if(offset!==-index*275)settle(index);return}
   suppress=true;clearTimeout(suppressTimer);suppressTimer=setTimeout(()=>{suppress=false},0);
   const canceled=e.type!=='pointerup';
   if(old.axis==='y'){
    const task=props.tasks.find(t=>t.key===old.card.dataset.task);
    if(!canceled&&old.dy>=120&&task)close(task,old.card,old.dy);
    else{
     if(!reduced.matches)old.card.animate([{transform:old.card.style.transform},{transform:'translateY(0)'}],{duration:160,easing:'ease-out'});
     old.card.style.transform='';old.card.style.opacity='';settle(index);
    }
    return;
   }
   const dx=(e.clientX-old.x)/scale(),velocity=releaseVelocity(old.samples,e.timeStamp);
   let next=Math.round(-offset/275);
   if(!canceled&&Math.abs(dx)>35&&Math.sign(dx)*velocity>.24)next=Math.round(-old.from/275)-Math.sign(dx);
   settle(canceled?index:next);
  }
  const cancel=()=>{if(drag)up({pointerId:drag.id,type:'cancel'})};
  let wheelFrom=0,dismissCard=null,dismissDy=0;
  const wheelX=attachWheelSwipe(root,{
   continuous:true,allowNested:true,threshold:138,flickDist:45,flickVel:.7,
   disabled:()=>closing||!props.tasks.length,
   onStart(){stop();wheelFrom=offset},
   onMove(total){
    const x=wheelFrom+total/scale(),min=-(props.tasks.length-1)*275,bound=Math.max(min,Math.min(0,x)),excess=x-bound;
    paint(bound+excess/(1+Math.abs(excess)/245));
   },
   onEnd(total,velocity,direction){
    let next=Math.round(-offset/275);
    if(next===Math.round(-wheelFrom/275)&&direction)next+=direction;
    settle(next);
   },
   onCancel(){settle(index)}
  });
  const wheelY=attachWheelSwipe(root,{
   axis:'y',allowNested:true,threshold:120,snapAt:260,
   disabled:()=>closing,
   onStart(e){
    if(e.deltaY>=0)return false;
    const card=e.target.closest('.task-preview')?.closest('.task-card');
    if(!card?.querySelector('.task-close'))return false;
    stop();dismissCard=card;dismissDy=0;
   },
   onMove(total){
    if(!dismissCard)return;
    dismissDy=Math.max(0,total/scale());
    dismissCard.style.transform=`translateY(${dismissDy*scale()}px)`;
    dismissCard.style.opacity=String(1-Math.max(0,Math.min(.6,(dismissDy-212)*.012)));
   },
   onEnd(){
    const card=dismissCard,dy=dismissDy;dismissCard=null;dismissDy=0;
    if(!card)return;
    const task=props.tasks.find(t=>t.key===card.dataset.task);
    if(dy>=120&&task)close(task,card,dy);
    else{
     if(!reduced.matches)card.animate([{transform:card.style.transform},{transform:'translateY(0)'}],{duration:160,easing:'ease-out'});
     card.style.transform='';card.style.opacity='';settle(index);
    }
   },
   onCancel(){if(dismissCard){dismissCard.style.transform='';dismissCard.style.opacity='';dismissCard=null;dismissDy=0}}
  });
  root.addEventListener('pointerdown',down);root.addEventListener('pointermove',move);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',up,true);window.addEventListener('blur',cancel);
  const media=()=>{if(reduced.matches){stop();paint(-index*275);root.querySelectorAll('.task-card').forEach(el=>el.style.transform='');if(pendingTask)props.onSelect(pendingTask);else if(pendingClose)pendingClose();else{closing=false;selectQueued()}}};reduced.addEventListener('change',media);
  return()=>{alive=false;closing=true;stop();wheelX();wheelY();clearTimeout(suppressTimer);if(drag&&root.hasPointerCapture(drag.id))root.releasePointerCapture(drag.id);drag=null;root.removeEventListener('pointerdown',down);root.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',up,true);window.removeEventListener('blur',cancel);reduced.removeEventListener('change',media)};
 });
 return <section class="native-task-switcher" aria-label="Recent apps" ref={el=>{root=el}} style={{'--screen-height':`${props.tasks[0].image.height/props.tasks[0].image.width*100}cqw`}}>
  <div class="task-stage" ref={el=>{stage=el}}><div class="task-track" ref={el=>{track=el}}>
   <For each={props.tasks}>{(task,i)=><article class="task-card" data-task={task.key} style={{left:`${(110+i()*275)/4.8}cqw`}}>
    <button class="task-preview" aria-label={`Return to ${task.label}`} onClick={()=>select(task)}><Preview image={task.image} sheet={sheet}/></button>
    {task.route.name!=='start'&&<button class="task-close" aria-label={`Close ${task.label}`} onClick={event=>close(task,event.currentTarget.closest('.task-card'))}/>}
    <div class="task-caption"><Show when={nativeApps.find(app=>app[0]===task.key)} fallback={<span><Icon name={task.key==='start'?'windows':task.key}/></span>}>{app=><span style={{background:app()[3]}}><img src={`/native/app-list/${app()[2]}.svg`} alt=""/></span>}</Show>{task.label}</div>
   </article>}</For>
  </div></div>
 </section>;
}
