import {wrap} from './motion-math.js';

// Pure rules behind the looping selectors (LoopingPicker.jsx).
export const ROW=148;                // 136px square + 12px gap at 480px
export const COAST=600;              // ms a flick keeps travelling at its release speed (fit to native 1f179c51 contacts 21-26 and ba0e47ba 22-23)
export const ALARM_COAST=420;        // Alarms' wheels: native 683e3ac1 moves two rows for 150px in 320ms
export const REST=.25;               // px/ms: slower than this a release carries no momentum (native 1f179c51 contacts 21-22)
export const monthLength=(year,month)=>new Date(year,month+1,0).getDate();
/** Moving to another month or year keeps the day, clamped to the new month's length. */
export const putDate=(year,month,day)=>new Date(year,month,Math.min(day,monthLength(year,month)));
/** The day `n` rows from `day`; days loop inside the month. */
export const dayAt=(year,month,day,n)=>wrap(day-1+n,monthLength(year,month))+1;
export const monthAt=(month,n)=>wrap(month+n,12);
/** Whole rows a release moves: the finger's distance plus the coast, snapped. `shown` is in rows (down is positive), `velocity` in px/ms. */
export const flickRows=(shown,velocity,step,coast=COAST)=>Math.round(-(shown+(Math.abs(velocity)<REST?0:velocity)*coast/step));
/** Hour 1-12, minute 0-59 loop; the period (0 AM, 1 PM) does not. */
export const timeAt=(time,column,n)=>{const min=column===0?1:0;return min+wrap(time[column]-min+n,[12,60,2][column])};
