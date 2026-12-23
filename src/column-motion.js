import {playNativeSequence} from './motion-player.js';
import entering from './column-entry-data.js';
import settingsEntry from './settings-entry-data.js';
import settingsExit from './settings-forward-exit-data.js';
import {settingsRootEntrySequence} from './settings-root-entry.js';

// Settings→Start, b8234d… capture, native source3671–3692. Source3695's
// nearly edge-on SIFT solution is degenerate; its invisible endpoint is a
// camera-constrained vertical plane at x240 (camera240,400;distance1600).
const identity=[1,0,0,0,1,0,0,0];
export const master=[
 [0,1,...identity],[41.6736,1,...identity],
 [62.5083,1,1.00029804,-.001379126,2.552932578,.005630322,.994519363,.58855427,.000011949,-.000011361],
 [83.3623,1,1.005063198,-.000066453,5.230675332,.012620647,.996625508,.770033375,.000031882,-.000000662],
 [104.2125,1,1.005601416,.000176827,10.572706046,.025504239,.994095014,1.44399179,.000062922,-.000009376],
 [125.0287,1,.968997766,-.002166392,36.676125,.090519186,.982945064,6.13483812,.000226509,-.000011839],
 [145.8542,1,.812627907,-.002578536,60.547158125,.154046389,.956783821,14.021060415,.000369849,-.000035884],
 [166.7318,0,.15,0,240,.25,1,0,.000625,0]
];

export function columnExitSequence(planes){
 const tracks={};let duration=166.7318;
 for(let i=0;i<planes.length;i++){
  const plane=planes[i],delay=plane.header?0:Math.max(0,64+(plane.top-196)*35/88);
  tracks[i]=[[0,1,...identity],...master.map(row=>[row[0]+delay,...row.slice(1)])];
  duration=Math.max(duration,166.7318+delay);
 }
 return[0,duration,tracks,1000];
}

/** Separate closing planes for annotated lists; callers choose eligible routes. */
function playColumn(root,options,sequence){
 if(!root?.querySelectorAll){options=root||{};root=options.root||document}
 const display=root.closest?.('.display')||document.querySelector('.display');
 if(!display)return Object.assign(()=>{},{duration:0,finished:Promise.resolve()});
 const screen=display.getBoundingClientRect(),scale=display.closest('.phone').clientWidth/480;
 const planes=[],restore=[];
 for(const element of root.querySelectorAll('[data-list-header],[data-list-item]')){
  const box=element.getBoundingClientRect();
  if(box.bottom<=screen.top+32*scale||box.top>=screen.bottom||!box.height)continue;
  const saved=element.getAttribute('data-column-plane'),id=String(planes.length);
  element.setAttribute('data-column-plane',id);
  restore.push(()=>saved===null?element.removeAttribute('data-column-plane'):element.setAttribute('data-column-plane',saved));
  // The neighbouring Office panel turns with the title (6783d8f0).
  planes.push({top:(box.top-screen.top)/scale,header:element.matches('[data-list-header],.office-pane[aria-hidden=true] *')});
 }
 const playback=playNativeSequence(sequence(planes),id=>`[data-column-plane="${id}"]`,{...options,root});
 let canceled=false;
 const cancel=()=>{if(canceled)return;canceled=true;playback();restore.forEach(fn=>fn())};
 return Object.assign(cancel,{duration:playback.duration,finished:playback.finished,animations:playback.animations});
}

export function columnEntrySequence(planes){
 const tracks={};let duration=0;
 for(let i=0;i<planes.length;i++){
  const plane=planes[i],delay=plane.header?0:Math.max(0,20+(plane.top-196)*30/88);
  const samples=plane.header?entering.header:entering.body;
  tracks[i]=[[0,0,...samples[0].slice(2)],...samples.map(row=>[row[0]+delay,...row.slice(1)])];
  duration=Math.max(duration,samples.at(-1)[0]+delay);
 }
 return[0,duration,tracks,1000];
}

/** The bar drops below the screen while the page turns (Messaging and Calendar Back, 1ea81d5d and 0a9e97da). */
export function playColumnExit(root,options={}){
 const leave=playColumn(root,options,columnExitSequence);
 const bars=[...document.querySelectorAll('.display>.content .app-bar')].map(bar=>bar.animate({translate:['0','0 100%']},{duration:110,fill:'forwards'}));
 return Object.assign(()=>{bars.forEach(bar=>bar.cancel());leave()},leave);
}
export function playColumnEntry(root,options={}){
 const entry=playColumn(root,options,columnEntrySequence);
 // The last entry frame is the normal layout. Release its inline transforms so
 // a new press can tilt the same row; an exit keeps its pose until the route changes.
 if(options.frame===undefined)entry.finished.then(entry);
 return entry;
}
export function playSettingsRootEntry(root,options={}){
 const elements=[...root.querySelectorAll('[data-list-header],[data-list-item]')],background=getComputedStyle(root.querySelector('.native-settings')||root).backgroundColor;
 const restore=elements.map((element,i)=>{
  const saved=[element.style.backgroundColor,element.style.position,element.style.zIndex];
  element.style.backgroundColor=background;element.style.position='relative';element.style.zIndex=elements.length-i;
  return()=>{[element.style.backgroundColor,element.style.position,element.style.zIndex]=saved};
 });
 const playback=playColumn(root,options,settingsRootEntrySequence);let canceled=false;
 const clear=()=>restore.forEach(fn=>fn());playback.finished.then(clear);
 const cancel=()=>{if(canceled)return;canceled=true;playback();clear()};
 return Object.assign(cancel,{duration:playback.duration,finished:playback.finished});
}

/** Forward navigation enters the complete settings page from the right. */
export function playSettingsEntry(root,options={}){return playNativeSequence(settingsEntry,()=>'.native-settings',{...options,root})}

/** Native forward departure has separate header/row turns and a black hold. */
export function forwardColumnExitSequence(planes,{selectedIndex=0,press='immediate'}={}){
 const tracks={};let row=0;
 for(let i=0;i<planes.length;i++){
  const plane=planes[i];if(plane.header){tracks[i]=settingsExit.header;continue}
  const index=row++,base=settingsExit.rows[Math.min(index,settingsExit.rows.length-1)];tracks[i]=base;
  if(index!==selectedIndex||!press)continue;
  const profile=settingsExit.press[press]||settingsExit.press.immediate;
  const[a,b,c,d,e,f,g,h]=settingsExit.press.pose,y=plane.top-193,k=1-h*y,dx=press==='delayed'?-.25:0,dy=press==='delayed'?-2:0;
  // Translate the one native press around the actual row's anchor, then apply
  // the small measured offset of the second recorded contact. Departure stays
  // independent: an unselected first row never acquires the press transform.
  const pose=[(a+dx*g)/k,(b+dx*h)/k,(c-b*y+dx*k)/k,(d+y*g+dy*g)/k,(e+y*h+dy*h)/k,(f-e*y+y-h*y*y+dy*k)/k,g/k,h/k];
  tracks[i]=[...profile.map(([time,value])=>[time,1,...identity.map((n,j)=>n+(pose[j]-n)*value)]),...base.filter(sample=>sample[0]>profile.at(-1)[0])];
 }
 return[0,568.6653,tracks,1000];
}

export function playSettingsExit(root,options={}){
 const playback=playColumn(root,options,planes=>forwardColumnExitSequence(planes,options));
 const row=root?.querySelector('.settings-native-list>[data-contact-return="held"]');
 if(!row||options.frame!==undefined)return playback;
 // 1094f659: retain the actual held projection for 92–100 ms after lift.
 // Start after measuring the planes so their departure geometry is at rest.
 const pose={transform:row.style.getPropertyValue('--control-contact-tilt'),transformOrigin:'center'};
 const hold=row.animate([pose,pose],95);
 return Object.assign(()=>{hold.cancel();playback()},playback);
}
