import {playNativeSequence} from './motion-player.js';
import entry from './settings-entry-data.js';
import {phoneEntrySequence} from './phone-motion.js';
import {master} from './column-motion.js';

// [time, y(native px), opacity] rows -> projective rows [time, opacity, a..h].
export const track=rows=>rows.map(([time,y,opacity=1])=>[time,opacity,1,0,0,0,1,y,0,0]);

// App list launch -> Alarms "all" (alarms-launch 3180e7ee, 60 Hz display frames 109..134). Time 0 is the first
// app-bar frame. The page, first visible one frame later, follows the shared native swivel; the bar and the add
// circle rise with the curves Phone measured (offsets 47 34 21 16 8 7 4 2 1 1 0 px, ring top +54 px at 83 ms).
export const alarmsEntrySequence=[0,phoneEntrySequence[1],{
 body:[[0,0,...entry[2].page[0].slice(2)],[13.8,0,...entry[2].page[0].slice(2)],...entry[2].page.slice(2)],
 bar:phoneEntrySequence[2].bar,commands:phoneEntrySequence[2].commands
},1000];

export const alarmsSelector=name=>({body:'.native-alarms>header,.native-alarms>.alarm-items',bar:'.native-alarms>.app-bar',commands:'.native-alarms>.app-bar>.app-bar-commands'})[name];

/** The page turns in from the left as the app bar and its circle rise separately. */
export function playAlarmsEntry(root,options={}){
 return playNativeSequence(alarmsEntrySequence,alarmsSelector,{...options,root});
}

// Back from "all" to the App list (5c6cd5c6e9544de89756c0d129771630, Back at 1002 ms; the page first moves at 1062.6 ms).
// The page leaves as the shared column swivel (master) remapped to this recording's 72 Hz frames, the bar dips 72 px at
// once, and black follows until the list feathers in (first list pixel 270.9 ms after the call; the next display frame
// paints the entry, so enter one frame early).
const exitTimes=[0,13.9,27.8,48.7,76.5,90.4,108];
export const alarmsExitBlack=257;
export const alarmsExitSequence=[0,108,{
 plane:master.slice(1).map((row,i)=>[exitTimes[i],...row.slice(1)]),
 bar:track([[0,0],[13.9,0],[27.8,14],[48.7,31],[62.6,46],[76.5,60],[90.3,67],[104.2,71],[108,72,0]])
},1000];
export function playAlarmsExit(root,options={}){
 return playNativeSequence(alarmsExitSequence,name=>({plane:'.native-alarms>header,.native-alarms>.alarm-items,.native-alarms>.alarm-form',bar:'.native-alarms>.app-bar'})[name],{...options,root});
}
