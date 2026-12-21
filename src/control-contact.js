import {contactTiltPose,contains} from './contact-tilt.js';
import './control-contact.css';

// A control can continue following the contact after the pointer leaves it.
// Crossing the pan threshold cancels activation, even if the pointer returns.
export function attachControlContact(root,selector,strength=1,activateTouch=false){
 let contact,blocked,returning,released;
 const display=root.closest('.display');
 function restore(){
  if(!returning)return;
  const {control,timer}=returning;clearTimeout(timer);
  control.removeAttribute('data-contact-return');control.style.removeProperty('--control-contact-tilt');
  returning=null;
 }
 function pose(event){
  const {control,bounds,glass}=contact;
  const x=event.clientX,y=event.clientY;
  control.toggleAttribute('data-contact-inside',contains(bounds,event));
  const fixed=control.hasAttribute('data-fixed-contact');
  control.style.setProperty('--control-contact-tilt',contactTiltPose(bounds,glass,fixed?contact.x:x,fixed?contact.y:y,strength));
 }
 function down(event){
  if(contact||event.button||event.isPrimary===false)return;
  blocked=null;released=null;
  const control=event.target.closest(selector);
  if(!control||!root.contains(control))return;
  restore();
  contact={id:event.pointerId,control,bounds:control.getBoundingClientRect(),glass:display.getBoundingClientRect(),x:event.clientX,y:event.clientY,at:event.timeStamp,dragged:false};
  control.setAttribute('data-control-contact','');pose(event);
 }
 function move(event){
  if(event.pointerId!==contact?.id)return;
  const {glass,x,y}=contact;
  if(Math.hypot(event.clientX-x,event.clientY-y)>12*glass.width/480)contact.dragged=true;
  pose(event);
 }
 function release(held=false){
  const {control,dragged}=contact;contact=null;
  if(dragged)blocked=control;
  control.removeAttribute('data-control-contact');control.removeAttribute('data-contact-inside');
  control.setAttribute('data-contact-return',held?'held':'');
  returning={control,timer:setTimeout(restore,120)};
 }
 function end(event){
  if(!contact||(event.type!=='blur'&&event.pointerId!==contact.id))return;
  const {bounds,control,dragged}=contact;
  if(event.type==='pointerup'&&!dragged&&contains(bounds,event))
   released=control;
  release(released===control&&event.timeStamp-contact.at>=85);
  // Chromium can omit the first click after a touchscreen fling even when
  // the next finger lands and lifts inside a stationary row (6764deb6).
  if(activateTouch&&released&&event.pointerType==='touch'){control.click();blocked=control}
 }
 function capture(event){
  if(contact&&event.pointerId===contact.id&&!contact.control.contains(event.target)){
   contact.dragged=true;release();
  }
 }
 function click(event){
  // A pressed edge recedes from the original hit rectangle. Chromium can
  // retarget its compatibility click to the parent even with touch capture.
  const target=released;released=null;
  if(event.detail&&target&&root.contains(target)&&!target.contains(event.target)){
   event.preventDefault();event.stopImmediatePropagation();target.click();return;
  }
  if(event.detail&&blocked?.contains(event.target)){event.preventDefault();event.stopImmediatePropagation()}
  blocked=null;
 }
 root.addEventListener('pointerdown',down,true);root.addEventListener('gotpointercapture',capture,true);root.addEventListener('click',click,true);
 window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',end,true);
 window.addEventListener('pointercancel',end,true);window.addEventListener('blur',end);
 return ()=>{
  if(contact)release();restore();
  root.removeEventListener('pointerdown',down,true);root.removeEventListener('gotpointercapture',capture,true);root.removeEventListener('click',click,true);
  window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',end,true);
  window.removeEventListener('pointercancel',end,true);window.removeEventListener('blur',end);
 };
}
