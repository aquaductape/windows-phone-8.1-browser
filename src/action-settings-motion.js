import samples from './action-settings-data.js';
import {interpolateSample} from './motion-math.js';

export const settingsEntryEpoch=480.323;
export const actionSettingsDuration=samples.at(-1)[0];
export function actionSettingsPose(time){
 const[,bottom,black,opacity,ink,start,tray]=interpolateSample(samples,time);
 return{bottom,black,body:-284*(1-bottom/800),opacity,ink,start,tray};
}

/** Independent shell planes; a normal Back or pull retains its own controller. */
export function playActionSettingsExit(nodes,{scale=1,frame,startedAt=performance.now(),onFinish}={}){
 const{panel,body,backdrop,empty,handle,tray,display}=nodes;
 const restore=[panel,body,backdrop,empty,handle,tray,display].map(element=>{const style=element.getAttribute('style');return()=>style===null?element.removeAttribute('style'):element.setAttribute('style',style)});
 let raf,ended=false,resolve;const finished=new Promise(done=>{resolve=done}),media=matchMedia('(prefers-reduced-motion: reduce)');
 const paint=time=>{
  const p=actionSettingsPose(time),height=Math.max(p.tray?52:0,p.bottom,p.black);
  panel.style.height=`${height*scale}px`;body.style.transform=`translateY(${p.body*scale}px)`;
  backdrop.style.height=`${p.black*scale}px`;empty.style.transform='none';empty.style.opacity=p.opacity;
  empty.style.clipPath=`inset(0 0 ${Math.max(0,48-10-p.ink)*scale}px)`;
  handle.style.bottom='auto';handle.style.top=`${(p.bottom-25)*scale}px`;handle.style.clipPath=`inset(${Math.max(0,52-(p.bottom-25))*scale}px 0 0)`;
  tray.style.opacity=p.tray;display.classList.add('ac-active');display.style.setProperty('--ac-underlying-scale','1');display.style.setProperty('--ac-underlying-opacity',p.start);
 };
 const clean=()=>{cancelAnimationFrame(raf);media.removeEventListener('change',reduce);restore.forEach(fn=>fn())};
 const cancel=()=>{if(ended)return;ended=true;clean();resolve()};
 const duration=Math.max(0,actionSettingsDuration-(performance.now()-startedAt));
 Object.assign(cancel,{duration,entryEpoch:settingsEntryEpoch,finished});
 if(frame!==undefined){paint(frame);return cancel}
 const end=()=>{if(ended)return;ended=true;clean();onFinish?.();resolve()};
 function reduce(event){if(event.matches){paint(actionSettingsDuration);end()}}
 if(media.matches){paint(actionSettingsDuration);end();return cancel}
 media.addEventListener('change',reduce);
 const tick=now=>{if(ended)return;const time=Math.max(0,now-startedAt);paint(time);if(time<actionSettingsDuration)raf=requestAnimationFrame(tick);else end()};
 tick(performance.now());return cancel;
}
