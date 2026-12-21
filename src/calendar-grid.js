import {interpolateSample} from './motion-math.js';
export function monthGridDates(year,month){
 const first=new Date(year,month,1),count=Math.ceil((first.getDay()+new Date(year,month+1,0).getDate())/7)*7;
 return Array.from({length:count},(_,i)=>new Date(year,month,i-first.getDay()+1));
}
// Native Month (re-exploration 2026-12-12, recordings 697237a2 open/switch/close and 17348eb0 cross-row): rows are 69 px, the
// selected day's panel is 254 px and sits under its row, and the list scrolls the selected row to the second visible row
// (one row per preceding week) but never past the end, so the last row stops at the app bar (5 weeks: at most 69 px).
// Opening, closing and moving all run the same curve at once: the old panel's height 254..0, the new panel's 0..254 and the scroll.
export const monthRow=69,monthPanel=254,monthViewport=530;
// `viewport` is the grid's real height (530 on the 800 px display; taller browser displays fit everything and never scroll).
export const monthScroll=(rows,index,viewport=monthViewport)=>index<0?0:Math.min(Math.max(0,Math.floor(index/7)-1)*monthRow,Math.max(0,rows*monthRow+monthPanel-viewport));
export const monthState=(rows,index=-1,viewport=monthViewport)=>({heights:Array.from({length:rows},(_,row)=>index>=0&&Math.floor(index/7)===row?monthPanel:0),scroll:monthScroll(rows,index,viewport)});
export const mixMonthState=(a,b,progress)=>({heights:a.heights.map((v,i)=>v+(b.heights[i]-v)*progress),scroll:a.scroll+(b.scroll-a.scroll)*progress});
/** Row tops and panel tops (relative to the first row's closed position) for a possibly mid-transition state. */
export function monthLayout({heights,scroll}){
 let above=0;const rows=[],panels=[];
 heights.forEach((height,row)=>{rows.push(row*monthRow+above-scroll);panels.push((row+1)*monthRow+above-scroll);above+=height});
 return {rows,panels};
}
/** Settled pose: [...row tops, panel top of the selected row (0 when none)]. */
export function monthGridPose(rows,index=-1){
 const {rows:tops,panels}=monthLayout(monthState(rows,index));
 return [...tops,index<0?0:panels[Math.floor(index/7)]+19];
}
// Original frame times of the Month open (697237a2, 1000 ms tap; the 144 Hz capture keeps every distinct guest frame). The curve is
// ~1-0.76^n per displayed frame (one frame ~15.2 ms); the first frame already shows 24% of 254 px. Row y of the first moving line:
// 327 373 408 434 455 471 483 492 499 504 508 511 514 516 517 518 519 520 520 521 (rest = 267+254).
// Close (4200 ms tap) is the mirror image and the cross-row move (2600 ms tap in 17348eb0) shows the same progress on every item.
export const monthExpansion=[[-7,0],[0,.236],[14,.417],[28,.555],[42,.658],[56,.74],[76,.803],[90,.85],[104,.886],[118,.913],[132,.933],[146,.949],[167,.961],[181,.972],[195,.98],[208,.984],[222,.988],[236,.992],[257,.996],[299,1]];
// Milliseconds from the release (host up dispatch) to that first moving frame: open, move (another week) and close.
export const monthStart={open:79,move:83,close:67};
export const monthDuration=kind=>monthStart[kind]+monthExpansion.at(-1)[0];
export const monthProgress=(kind,ms)=>interpolateSample(monthExpansion,ms-monthStart[kind])[1];
// All three tracks use elapsed milliseconds from the November tap release.
// A captured pose remains on screen until its next distinct compositor sample.
export const drillSample=(rows,ms)=>rows.findLast(row=>row[0]<=ms)??rows[0];
export const monthDrill={
 exit:[
  // Outgoing Year homographies; the last, edge-on pose reuses the measured turn endpoint.
  [0,1,1,0,0,0,1,0,0,0,1],
  [107.52,1,1.001371,.000339,-.31,.000138,1.001206,-.26,4.4e-07,1.3e-06,1],
  [121.43,1,.999584,.000177,-1.19,-.002689,1.001203,-.43,-6.88e-06,3.5e-07,1],
  [135.32,1,.997786,.000216,-2.49,-.005893,1.002033,-.7,-1.546e-05,8.2e-07,1],
  [156.15,1,.993776,.000252,-5.27,-.012906,1.002414,-.9,-3.244e-05,2.9e-07,1],
  [170.04,1,.983729,3.7e-05,-11.03,-.027862,1.004022,-1.55,-7.023e-05,3.8e-07,1],
  [183.93,1,.956328,3.8e-05,-23.14,-.058038,1.00631,-2.54,-.00014543,7e-08,1],
  [197.84,1,.870523,.000367,-48.19,-.120043,1.008895,-3.41,-.00030018,7.4e-07,1],
  [211.71,1,.5904,0,-96.15,-.2286,1.0019,-.74,-.00057162,0,1],
 ],
 enter:[
  // Sample positions on the Calendar entrance plane shared with Week.
  [225.61,0],[246.44,.606],[260.33,.992],[274.22,1.606],
  [288.11,1.999],[301.99,2.581],[315.89,3.006],[329.8,3.445],
  [350.62,3.762],[364.51,3.998],[378.41,4.58],[392.3,5.586],
  [406.21,6.019],[420.16,6.608],[440.91,7.022],[454.81,7.601],
  [468.7,8.015],[482.61,8.501],[496.5,8.778],[510.36,9.014],
  [531.23,9.666],[545.1,10.105],[559.02,10.87],[572.88,11.125],
  [586.77,11.183],[600.66,11.946],[621.5,12],[635.4,14],
 ],
 commands:[
  // Footer glyph displacement and opacity.
  [0,0,1],[65.86,-6,.697],[79.74,-8.4,.577],[93.63,-11.4,.428],
  [107.52,-14.2,.286],[121.43,50.2,1],[135.32,33.1,1],[156.15,19,1],
  [170.04,9.1,1],[183.93,2,1],[197.84,-3,1],[211.71,-6.5,1],
  [225.61,-9,1],[246.44,-9.9,1],[260.33,-9.8,1],[274.22,-9.4,1],
  [288.11,-9.1,1],[301.99,-8.7,1],[315.89,-8,1],[329.8,-7.2,1],
  [350.62,-6.2,1],[364.51,-4.8,1],[378.41,-3.5,1],[392.3,-2.6,1],
  [406.21,-1.8,1],[420.16,-1.2,1],[440.91,-.8,1],[454.81,-.4,1],
  [468.7,-.2,1],[482.61,0,1],[496.5,0,1],
 ],
};
// Switching to another day of the same week that has events slides its rows in from the new day's side of the PREVIOUS selection
// (native ev-dir2, original frames: 17->18 and 13->18 from the right, 18->17 and 18->13 from the left); no-event notes do not slide.
// [ms, x offset in px] from the first visible frame; one entry per distinct guest frame (~15 ms).
export const monthSlide=[[0,88],[14,64],[28,47],[42,34],[56,25],[76,18],[90,13],[104,9],[118,7],[132,5],[146,3],[160,2],[181,2],[195,1],[208,1],[222,0]];
