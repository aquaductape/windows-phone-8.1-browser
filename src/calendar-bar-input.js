import {contactTiltPose,contains as inside} from './contact-tilt.js';

// The native app bar follows an ellipsis drag. Its commands can lose and
// regain their blue press fill without releasing the pointer.
export function installCalendarBarInput(root,bar,scale,expanded,setExpanded){
  let press,feedbackTimer;
  function highlight(button,on,delay){
    clearTimeout(feedbackTimer);
    feedbackTimer=setTimeout(()=>{if(on)button.dataset.contact='true';else delete button.dataset.contact},delay);
  }
  function down(e){
    if(!e.isPrimary||e.button)return;
    const button=e.target.closest('.calendar-footer button,.calendar-view-menu button');
    if(!button||button.disabled)return;
    clearTimeout(feedbackTimer);root.querySelector('[data-contact]')?.removeAttribute('data-contact');
    press={button,bounds:button.getBoundingClientRect(),glass:root.closest('.display').getBoundingClientRect(),id:e.pointerId,x:e.clientX,y:e.clientY,expanded:expanded(),inside:true,drag:false};
    press.ellipsis=button.classList.contains('calendar-ellipsis');
    if(!press.ellipsis){button.style.setProperty('--calendar-contact',contactTiltPose(press.bounds,press.glass,e.clientX,e.clientY));highlight(button,true,26)}
    button.setPointerCapture(e.pointerId);
  }
  function move(e){
    if(press?.id!==e.pointerId)return;
    const dy=(e.clientY-press.y)/scale(),dx=(e.clientX-press.x)/scale();
    if(press.ellipsis){
      if(!press.drag&&Math.abs(dy)<6)return;
      press.drag=true;press.extra=Math.max(0,Math.min(255,(press.expanded?255:0)-dy));
      bar.dataset.dragging='true';bar.style.height=`${(72+press.extra)*scale()}px`;
    }else{
      if(Math.hypot(dx,dy)>12)press.drag=true;
      press.button.style.setProperty('--calendar-contact',contactTiltPose(press.bounds,press.glass,e.clientX,e.clientY));
      const over=inside(press.bounds,e);
      if(over!==press.inside){press.inside=over;highlight(press.button,over,0)}
    }
  }
  let blocked;
  function finish(e,canceled){
    if(!press||(e&&press.id!==e.pointerId))return;
    const p=press;press=null;
    if(p.button.hasPointerCapture(p.id))p.button.releasePointerCapture(p.id);
    if(p.ellipsis&&p.drag){
      delete bar.dataset.dragging;bar.style.height='';
      if(!canceled)setExpanded(p.extra>127.5);
    }
    blocked=canceled||p.drag||!inside(p.bounds,e)?p.button:null;
    highlight(p.button,false,canceled?0:24);
  }
  const up=e=>finish(e,false),cancel=e=>finish(e,true),blur=()=>finish(null,true);
  function click(e){
    if(blocked&&e.detail&&e.target.closest('button')===blocked){e.stopImmediatePropagation();e.preventDefault()}
    blocked=null;
  }
  const start=e=>{blocked=null;down(e)};
  root.addEventListener('pointerdown',start);root.addEventListener('pointermove',move);
  root.addEventListener('pointerup',up);root.addEventListener('pointercancel',cancel);
  root.addEventListener('click',click,true);window.addEventListener('blur',blur);
  return ()=>{
    blur();clearTimeout(feedbackTimer);root.removeEventListener('pointerdown',start);root.removeEventListener('pointermove',move);
    root.removeEventListener('pointerup',up);root.removeEventListener('pointercancel',cancel);
    root.removeEventListener('click',click,true);window.removeEventListener('blur',blur);
  };
}
