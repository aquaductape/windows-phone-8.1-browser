import {playNativeSequence} from './motion-player.js';
import {track} from './alarms-motion.js';

// Deferred with the Alarms page: only the list <-> edit swap needs these curves and layers.
// "all" <-> "new"/"edit" (45773c5da665412b962aff40712bc264: + released at 1120 ms, Back at 3200 ms). Times are ms from
// the first bar movement, offsets native px. The old bar dips out of the display and the new one rises (Back swaps
// 41.7 ms earlier); the unchanged page is covered by an opaque plane rising from below, or leaves by accelerating
// downward over the list. The add/save circle overshoots 10 px at 125 ms after it first shows (+54 px).
// Samples are one 72 Hz guest frame (13.9 ms) apart. The circle's own offset is its +54 px absolute offset, 125 ms
// overshoot of -10 px and settling, minus the bar's; it is below the display (72) before it shows. Back is 41.7 ms earlier.
const steps=(values,start=0)=>values.map((y,i)=>[start+i*13.9,y]);
const dip=[[0,0],[13.9,25],[27.8,41],[41.7,57],[55.6,66,0]];
const rise=[2,2,1,0,0],riseBar=[42,35,24,16,11,7,6,4,...rise];
const plane=[[0,900],[41.7,900],...steps([476,411,339,269,213,168,133,110,93,73,57,57,57,45,33,24,18,14,10,8,6,4,2,1,0],55.6)];
const drop=[...steps([0,2,4,6,9,14,20,29,41,55,68,96,133,185,256,355,445]),[229.3,490],[243,900]];
const circle=start=>[[0,72],[start-13.9,72],...steps([47,29,20,12,4,-2,-5,-8,-9,-10,-10,-9,-9,-8,-8,-7,-6,-5,-4,-2,-2,-1,-1,-1,0],start)];
const still=[[0,0],[480,0]];
const swapSelector=name=>({
 old:':scope>.alarm-ghost-bar',bar:':scope>.app-bar:not(.alarm-ghost-bar)',commands:':scope>.app-bar:not(.alarm-ghost-bar)>.app-bar-commands',
 plane:':scope>header,:scope>.alarm-items,:scope>.alarm-form',ghost:':scope>.alarm-ghost-page'
})[name];

export function alarmsSwapSequence(kind){
 const open=kind==='rise',swapAt=open?55.6:34.7,bar=[[0,72,0],[swapAt-.1,72,0],...(open?[[55.6,66]]:[]),...steps(riseBar,open?76.4:34.7)];
 return[0,open?479.5:437.8,{
  old:track([...dip.filter(([time])=>time<swapAt),[swapAt,open?66:49,0]]),bar:track(bar),plane:track(open?plane:still),ghost:track(open?still:drop),
  commands:track(circle(open?145.9:104.2))
 },1000];
}

/** Clone the current page and bar just before Alarms swaps its view; playAlarmsSwap animates them. */
export function alarmsGhosts(root,kind){
 const page=root.cloneNode(true),bar=root.querySelector(':scope>.app-bar')?.cloneNode(true);
 page.querySelector('.app-bar')?.remove();page.className='alarm-ghost-page';
 page.inert=true;page.setAttribute('aria-hidden','true');
 root.querySelectorAll('input').forEach((input,i)=>{page.querySelectorAll('input')[i].value=input.value});
 if(bar){bar.classList.add('alarm-ghost-bar');bar.inert=true;bar.setAttribute('aria-hidden','true')}
 root.dataset.motion=kind;root.prepend(page);if(bar)root.append(bar);
 return()=>{page.remove();bar?.remove();delete root.dataset.motion};
}

export function playAlarmsSwap(root,kind,options={}){
 const playback=playNativeSequence(alarmsSwapSequence(kind),swapSelector,{...options,root});
 const cancel=()=>{playback();options.clear?.()};
 return Object.assign(cancel,{duration:playback.duration,finished:playback.finished});
}
