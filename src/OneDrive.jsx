import {createEffect,createSignal,onSettled,Show} from 'solid-js';
import {prefersReducedMotion} from './motion-math.js';
import {attachWheelSwipe} from './trackpad.js';
import {flicked,releaseVelocity,trackMovement} from './release-velocity.js';
import './onedrive.css';

const tabs=['files','recent','shared'];
const wrap=i=>(i+tabs.length)%tabs.length;
export default function OneDrive(props){
 const [pane,setPane]=createSignal(0),[loading,setLoading]=createSignal(true),[returning,setReturning]=createSignal(false);
 let root,head,body,pan,timer,recovery,frame,queue=[],opened=false,retry=false,wasPrompt=false,suppress=false,animations=[];
 const scale=()=>root.offsetWidth/480;
 const later=(fn,ms)=>{clearTimeout(timer);timer=setTimeout(()=>{if(props.active)fn()},ms)};
 function ask(){if(!props.active||props.promptOpen)return;props.prompt()}
 function stop(){animations.forEach(a=>a.cancel());animations=[];cancelAnimationFrame(frame);frame=undefined;queue=[];if(head)head.style.translate='';if(body)body.style.translate=''}
 createEffect(()=>[props.active,props.launch,props.cold],([active,launch,cold])=>{
  if(!active)return;
  if(!opened||launch!==opened){opened=launch;retry=cold;setPane(0);setLoading(true);later(ask,cold?330:750)}
  return ()=>{clearTimeout(timer);clearTimeout(recovery);pan=null;stop();setReturning(false)};
 });
 createEffect(()=>[props.active,props.promptOpen],([active,visible])=>{
  if(!active){wasPrompt=false;return}
  if(wasPrompt&&!visible){
   setReturning(true);clearTimeout(recovery);recovery=setTimeout(()=>setReturning(false),800);
   if(retry){retry=false;setLoading(true);later(ask,1100)}
   else setLoading(false);
  }
  wasPrompt=visible;
 });
 onSettled(()=>{
  let wDx=0;
  const wheelSwipe=attachWheelSwipe(root,{
   onStart(){stop();wDx=0},
   onMove(total){wDx=Math.max(-480,Math.min(480,total/scale()));body.style.translate=wDx/4.8+'cqw 0';head.style.translate=wDx*.24/4.8+'cqw 0'},
   onEnd(total,velocity,direction){
    if(direction){moveTo(wrap(pane()+direction),wDx);return}
    const restore=el=>{const start=el.style.translate;el.style.translate='';return el.animate([{translate:start},{translate:'0 0'}],{duration:165,easing:'ease-out'})};
    animations.push(restore(body),restore(head));
   },
   onCancel(){stop()}
  });
  return()=>{wheelSwipe();clearTimeout(timer);clearTimeout(recovery);stop()};
 });
 function moveTo(to,dx=0){
  const from=pane(),dir=wrap(from+1)===to?1:-1;
  if(to===from)return;
  const travel=head.querySelector(dir===1?'button':'button:last-child').offsetWidth/scale()+24;
  stop();setPane(to);setLoading(true);
  const reduced=prefersReducedMotion();
  if(!reduced){
   animations.push(head.animate([{translate:`${(dir*travel+dx*.24)*scale()}px 0`},{translate:'0 0'}],{duration:460,easing:'cubic-bezier(.16,.66,.16,1)'}));
   // The old error slides out while the incoming pane is still loading.
   animations.push(body.animate([{translate:`${dx*scale()}px 0`,opacity:1},{translate:`${-dir*480*scale()}px 0`,opacity:0}],{duration:185,easing:'ease-out'}));
  }
  later(ask,470);
 }
 function down(e){
  if(e.button||e.isPrimary===false)return;
  stop();suppress=false;pan={id:e.pointerId,x:e.clientX,y:e.clientY,samples:[{x:e.clientX,time:e.timeStamp}],dx:0,painted:0,drag:false,button:e.target.closest('button')};
 }
 function move(e){
  if(e.pointerId!==pan?.id)return;
  trackMovement(pan.samples,e.clientX,e.timeStamp);
  const dx=(e.clientX-pan.x)/scale(),dy=(e.clientY-pan.y)/scale();
  if(!pan.drag&&Math.max(Math.abs(dx),Math.abs(dy))<12)return;
  if(!pan.drag&&Math.abs(dy)>Math.abs(dx)){pan=null;suppress=true;return}
  if(!pan.drag){pan.drag=true;root.setPointerCapture(e.pointerId)}
  pan.dx=Math.max(-480,Math.min(480,dx));
  // e7cfbf38: the held sample displaces the body 116 px and the heading 28 px.
  queue.push({at:e.timeStamp+90,dx:pan.dx});if(frame===undefined)frame=requestAnimationFrame(paint);
 }
 function paint(now){
  frame=undefined;if(!pan)return;
  while(queue.length&&queue[0].at<=now)pan.painted=queue.shift().dx;
  body.style.translate=pan.painted/4.8+'cqw 0';head.style.translate=pan.painted*.24/4.8+'cqw 0';
  if(queue.length)frame=requestAnimationFrame(paint);
 }
 function end(e){
  if(e.pointerId!==pan?.id)return;
  const p=pan;pan=null;
  if(p.drag){
   suppress=true;
   if(e.type==='pointerup'&&(Math.abs(p.dx)>=65||flicked(e,p.dx,releaseVelocity(p.samples,e.timeStamp)/scale()))){moveTo(wrap(pane()+(p.dx<0?1:-1)),p.painted);return}
   const restore=el=>{const start=el.style.translate;el.style.translate='';return el.animate([{translate:start},{translate:'0 0'}],{duration:165,easing:'ease-out'})};
   animations.push(restore(body),restore(head));
  }else if(e.type==='pointerup'&&e.pointerType==='touch'&&p.button){
   // A slight move during a long touch can suppress Chromium's compatibility click.
   suppress=true;p.button.click()
  }
 }
 const activate=fn=>e=>{if(e.detail&&suppress){suppress=false;return}fn()};
 return <div ref={el=>{root=el}} class="drive-files" data-pane={tabs[pane()]} data-returning={returning()?'true':undefined} data-loading={loading()?'true':undefined}
   onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
  <header ref={el=>{head=el}}>{[0,1,2].map(i=><button aria-current={i===0?'page':undefined} onClick={activate(()=>moveTo(wrap(pane()+i)))}>{tabs[wrap(pane()+i)]}</button>)}</header>
  <button class="drive-retry" disabled={loading()} onClick={activate(()=>later(ask,240))}><span class="drive-error" ref={el=>{body=el}}><span>The folder can't be displayed</span>You must be signed in with your Microsoft account to view your files and folders. Tap the screen to sign in.</span></button>
  <Show when={loading()}><p class="drive-loading">Loading...</p></Show>
 </div>
}
