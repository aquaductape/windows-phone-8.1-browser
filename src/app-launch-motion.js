import {playNativeSequence} from './motion-player.js';
import {interpolateSample} from './motion-math.js';
import {appShape,appClocks,calculatorEntry} from './app-launch-data.js';

// Original9656 release→black528.2645ms; first Calculator pixels618.5633ms.
export const appLaunchDuration=528.2645;
export const launchClocks=appClocks.map(([end,text])=>{
 let time=0,x=0;
 return[end,text.split(',').map(value=>{const n=parseInt(value,36);time+=Math.floor(n/256);x+=n%256;return[time/10,x]})];
});

// The 528 ms clock belongs to the pressed row. An ordinary row in that fifth slot (Alarms, Calendar and
// every other launch) leaves between its neighbours: Alarms' Calculator row is gone at 85 of 60 fps frames,
// between slot 6 (84) and slot 4 (87). The adjacent clocks have identical packing, so average them.
const fifthClock=[(launchClocks[4][0]+launchClocks[6][0])/2,launchClocks[4][1].map(([time,x],i)=>[(time+launchClocks[6][1][i][0])/2,(x+launchClocks[6][1][i][1])/2])];

export function appLaunchSample(time,plane){
 if(!plane.visible)return[time,0,1,0,0,0,1,0,0,0];
 const slot=Math.max(0,Math.min(9,Math.round((plane.top-57)/74)));
 const [end,clock]=plane.selected?launchClocks[5]:plane.header?launchClocks[0]:slot===5?fifthClock:launchClocks[slot];
 const elapsed=Math.max(0,time-(plane.header?12:0));
 const progress=interpolateSample(clock,elapsed)[1];
 let [,a,c,e,g]=interpolateSample(appShape,progress);
 if(plane.selected)e+=progress*.0005;
 // The square letter controls have a narrower turning plane than app rows.
 if(plane.letter){g+=progress*.000001;e-=Math.min(.0066,progress*.0003)}
 const opacity=time>=appLaunchDuration||elapsed>=end?0:1;
 return[time,opacity,a,0,c,400*g,e,400*(1-e),g,0];
}

// Calculator's 618.5633 ms first pixels follow its 528.2645 ms black; the Alarms and Calendar
// recordings both show 7 black display frames (116.7 ms) before the new app's first pixel.
export const appLaunchBlack=name=>name==='calculator'?90.2988:116.6667;

/** Bottom-first list departure; the pressed row stays until every other plane. */
export function playAppListLaunch(label,options={}){
 const root=options.root||document.querySelector('.page-apps');
 const sequence=[0,appLaunchDuration,{rows:appLaunchSample},1000];
 const cancel=playNativeSequence(sequence,()=>'.native-app-column [data-list-item],.native-app-search-button,.native-app-search-input',{
  ...options,root,
  prepare(planes,{screen,scale}){
   for(const plane of planes){
    plane.visible=plane.box.bottom>screen.top+32*scale&&plane.box.top<screen.bottom;
    plane.top=(plane.box.top-screen.top)/scale;
    plane.header=!plane.element.hasAttribute('data-list-item');
    plane.letter=plane.element.classList.contains('native-app-letter');
    plane.selected=plane.element.getAttribute('aria-label')===label;
   }
  }
 });
 cancel.blackDuration=options.black??90.2988;
 return cancel;
}

export function playCalculatorEntry(options={}){
 return playNativeSequence([0,calculatorEntry.at(-1)[0],{calculator:calculatorEntry},1000],()=>'.page-calculator',options);
}

// Back to the App list (alarms-back, 5c6cd5c6e9544de89756c0d129771630; 72 Hz guest frames, first list pixel at
// 1319.6 ms): rows turn in from the left and fade in, bottom-first, the top rows last. Per fifth-of-a-screen
// slot (top = 57 + 74 * slot): [start ms, first-frame displacement / 63 px, first-frame opacity]. Each
// displacement then decays by 0.79 per 13.9 ms, as the 0.79 steps of the measured Cortana row do.
const entrySlots=[[166.7,.85,.2],[152.8,.55,.4],[118.1,1.05,.65],[104.2,.63,.31],[76.4,1.06,.6],[62.6,.65,.3],[27.8,.57,.19],[13.9,.65,.3],[0,1,.85],[0,1,.85],[0,.68,.14]];
const fade=[[0,0],[14,.3],[28,.55],[42,.75],[56,.9],[70,1]];
export function appListEntrySample(time,plane){
 const [start,shift,opacity]=entrySlots[plane.slot],elapsed=time-start;
 if(elapsed<0)return[time,0,1,0,0,0,1,0,0,0];
 // Decay to rest exactly 16 steps (222 ms) after the row's start.
 const p=shift*Math.max(0,.79**(elapsed/13.9)-.79**16)/(1-.79**16),a=1-.11*p;
 return[time,Math.min(1,opacity+(1-opacity)*interpolateSample(fade,elapsed)[1]),a,0,p?(86*.11-63)*p:0,0,1,0,0,0];
}
export const appListEntryDuration=166.7+13.9*16;

export function playAppListEntry(options={}){
 const root=options.root||document.querySelector('.page-apps');
 const entry=playNativeSequence([0,appListEntryDuration,{rows:appListEntrySample},1000],()=>'.native-app-column [data-list-item],.native-app-search-button,.native-app-search-input',{
  ...options,root,
  prepare(planes,{screen,scale}){
   for(const plane of planes)plane.slot=plane.element.hasAttribute('data-list-item')?Math.max(0,Math.min(10,Math.round(((plane.box.top-screen.top)/scale-57)/74))):0;
  }
 });
 // The last frame is the normal layout; release inline transforms so a new press can tilt the same row.
 if(options.frame===undefined)entry.finished.then(entry);
 return entry;
}
