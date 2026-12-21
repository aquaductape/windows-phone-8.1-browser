import {interpolateSample,prefersReducedMotion} from './motion-math.js';
import {playNativeSequence} from './motion-player.js';
import {paletteDurations,paletteTracks} from './settings-palette-data.js';

// Effective projection keeps native144px slices; a swatch can cross a hinge.
export function paletteBandPose(band,time,closing=false,height=band===5?80:144){
 const [,opacity,s,k]=interpolateSample(paletteTracks[closing?'exit':'entry'][band],time);
 const half=height/2,center=band*144+half,w=1-k*half;
 return[time,opacity,1/w,240*k/w,-240*k*half/w,0,(s+center*k)/w,center-s*half/w,0,k/w];
}

export function playSettingsPalette(picker,options={}){
 const empty=()=>Object.assign(()=>{},{duration:0,finished:Promise.resolve()});
 const display=picker?.closest('.display');
 if(!display||prefersReducedMotion()&&options.frame===undefined)return empty();
 const screen=display.getBoundingClientRect(),box=picker.getBoundingClientRect(),scale=display.closest('.phone').clientWidth/480;
 const host=document.createElement('div');host.className='setting-palette-wave';host.inert=true;host.setAttribute('aria-hidden','true');
 const tracks={};
 for(let band=0;band<6;band++){
  const top=band*144,height=band===5?Math.max(1,screen.height/scale-top):144;
  const slice=document.createElement('div');slice.className='setting-palette-band';slice.dataset.paletteBand=String(band);
  slice.style.top=`${top*scale}px`;slice.style.height=`${height*scale}px`;
  const copy=picker.cloneNode(true);copy.removeAttribute('role');copy.removeAttribute('aria-label');
  copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
  Object.assign(copy.style,{inset:'auto',left:'0',top:`${box.top-screen.top-top*scale}px`,width:'100%',height:`${box.height}px`,opacity:'1',visibility:'visible',overflow:'hidden',transform:'none',pointerEvents:'none',fontFamily:getComputedStyle(picker).fontFamily});
  slice.append(copy);host.append(slice);
  tracks[band]=time=>paletteBandPose(band,time,options.closing,height);
 }
 const previousOpacity=picker.style.opacity,tray=display.querySelector(':scope>.status-bar'),previousTray=tray?.style.background,previousZ=tray?.style.zIndex;
 picker.style.opacity='0';if(tray){tray.style.background='transparent';tray.style.zIndex='31'}display.append(host);
 const duration=paletteDurations[options.closing?'exit':'entry'];
 const playback=playNativeSequence([0,duration,tracks,1000],band=>`[data-palette-band="${band}"]`,{
  root:host,frame:options.frame,prepare:planes=>planes.forEach(plane=>{plane.fromLocal=true})
 });
 let canceled=false;
 const cancel=()=>{if(canceled)return;canceled=true;playback();host.remove();picker.style.opacity=previousOpacity;if(tray){tray.style.background=previousTray;tray.style.zIndex=previousZ}};
 return Object.assign(cancel,{duration,finished:playback.finished});
}
