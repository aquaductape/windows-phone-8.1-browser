import profiles from './calendar-week-data.js';
import {interpolateSample} from './motion-math.js';

// A single geometry model supports arbitrary dates and interrupted motions.
// PTS profiles retain the independently observed release holds for each action.
export const weekDuration=kind=>profiles[kind].at(-1)[0];
export function weekGridPose(index,base=132.5){
  const row=Math.floor(index/2);
  return [...Array.from({length:4},(_,i)=>index<0?i*base:i*67.5+(i>row?262:0)),index<0?base:68.5,index<0?1:0];
}
const miniClose=[[0,0],[290.0365,0],[303.924,.0312],[317.8144,.2],[331.7139,.5651],[345.5997,.7175],[359.487,.8027],[380.3266,.9804],[394.2129,.9882],[408.1048,.9922],[422.0038,1]];
export function weekTransitionPose(from,to,kind,ms){
  const progress=interpolateSample(profiles[kind],ms)[1];
  const mini=kind==='close'?interpolateSample(miniClose,ms)[1]:kind==='open'?interpolateSample([[profiles.open[1][0],0],[profiles.open[2][0],1]],ms)[1]:progress;
  return from.map((v,i)=>v+(to[i]-v)*(i===5?mini:progress));
}

// Native 60 fps frames from the 2026-12-11 emulator recordings (04fd5a17 same-row
// switches, 239b26b1 and 8d804aa0 event open/Back); one entry per source frame, native px.
export const frameMs=1000/60;
// Same-row day switch: the new day's rows start this far toward the tapped cell and decelerate to rest.
export const rowSlide=[88,64,47,35,25,19,14,10,7,5,4,3,2,2,1,1,1,0];
// Event row tapped: the old commands rise while the app bar swaps, ...
export const commandsLeave=[0,-5,-6,-9];
// ... the pressed row springs back after this many frames (calendar.css: 4 frames), and the details page rises from below ...
export const detailsDelay=13;
export const detailsRise=[241,185,141,108,84,64,49,38,29,22,17,13,10,8,6,4,2,1,0];
// ... Back drops it, accelerating, for this many frames before the week view returns.
export const detailsDrop=[0,1,1,2,3,5,8,17,17,25,53,113,165];
