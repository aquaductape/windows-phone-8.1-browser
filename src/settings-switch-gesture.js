// The thumb consumes the first 20 px, then follows displacement from that
// recognition point. Only the painted position is clipped to the track.
export function attachSettingsSwitches(root){
 let drag,blockClick,frame,settling;
 function clear(button){
  button.removeAttribute('data-dragging');button.style.removeProperty('--switch-drag');
 }
 function finish(){
  cancelAnimationFrame(frame);frame=undefined;
  if(!settling)return;
  const {button,checked,next}=settling;settling=null;clear(button);
  if(checked!==next)button.click();
 }
 function tick(now){
  frame=undefined;
  const state=drag||settling;
  if(!state)return;
  let pose;
  while(state.points.length&&state.points[0][0]<=now)pose=state.points.shift()[1];
  if(settling&&now>=settling.at){
   const t=Math.min(1,(now-settling.at)/55),target=settling.next?settling.travel:0;
   pose=target+(settling.position-target)*(1-t)**3;
   if(t===1){finish();return}
  }
  if(pose!==undefined){state.button.setAttribute('data-dragging','');state.button.style.setProperty('--switch-drag',pose+'px')}
  if(state.points.length||settling)frame=requestAnimationFrame(tick);
 }
 function schedule(){if(frame===undefined)frame=requestAnimationFrame(tick)}
 function down(event){
  const button=event.target.closest('.setting-switch');
  if(!button||event.button||event.isPrimary===false||drag)return;
  finish();
  blockClick=false;
  const checked=button.getAttribute('aria-checked')==='true',bounds=button.getBoundingClientRect();
  const travel=button.offsetWidth-button.firstElementChild.offsetWidth;
  drag={button,id:event.pointerId,start:event.clientX,position:checked?travel:0,checked,travel,scale:bounds.width/button.offsetWidth,threshold:20*bounds.width/89,active:false,points:[]};
  event.preventDefault();
  button.setPointerCapture(event.pointerId);
 }
 function move(event){
  if(event.pointerId!==drag?.id)return;
  for(const point of event.getCoalescedEvents?.()||[])track(point);
  track(event);
 }
 function track(event){
  const {scale,travel}=drag,delta=event.clientX-drag.start;
  if(!drag.active){
   if(Math.abs(delta)<=drag.threshold)return;
   drag.slop=Math.sign(delta)*drag.threshold;
   drag.active=true;
  }
  const position=Math.max(0,Math.min(travel,(drag.checked?travel:0)+(delta-drag.slop)/scale));
  if(position!==drag.position){
   drag.position=position;drag.points.push([event.timeStamp+35,position]);schedule();
  }
 }
 function end(event){
  if(!drag||event.type!=='blur'&&event.pointerId!==drag.id)return;
  const state=drag,{button,id,checked,active,position,travel}=state;
  drag=null;
  if(button.hasPointerCapture(id))button.releasePointerCapture(id);
  if(event.type!=='pointerup'){finish();clear(button);return}
  blockClick=true;
  const next=active?(checked?position>travel*2/3:position>=travel/3):!checked;
  if(active){
   settling={...state,next,at:event.timeStamp+35};schedule();
  }else if(checked!==next)button.click();
 }
 function click(event){
  if(!event.detail)return;
  // Toggling can replace the switch, and a touch click then lands on the new element.
  if(blockClick&&event.target.closest('.setting-switch')){event.preventDefault();event.stopImmediatePropagation()}
  blockClick=false;
 }
 root.addEventListener('pointerdown',down,true);root.addEventListener('pointermove',move,true);
 root.addEventListener('click',click,true);
 window.addEventListener('pointerup',end,true);window.addEventListener('pointercancel',end,true);window.addEventListener('blur',end);
 return ()=>{
  finish();if(drag)clear(drag.button);drag=null;
  root.removeEventListener('pointerdown',down,true);root.removeEventListener('pointermove',move,true);
  root.removeEventListener('click',click,true);
  window.removeEventListener('pointerup',end,true);window.removeEventListener('pointercancel',end,true);window.removeEventListener('blur',end);
 };
}
