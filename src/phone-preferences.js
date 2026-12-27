import {createSignal} from 'solid-js';

export const accents=[['lime','#a4c400'],['green','#60a917'],['emerald','#008a00'],['teal','#00aba9'],['cyan','#1ba1e2'],['cobalt','#3e65ff'],['indigo','#6a00ff'],['violet','#aa00ff'],['pink','#f472d0'],['magenta','#d80073'],['crimson','#a20025'],['red','#e51400'],['orange','#fa6800'],['amber','#f0a30a'],['yellow','#e3c800'],['brown','#825a2c'],['olive','#6d8764'],['steel','#647687'],['mauve','#76608a'],['taupe','#87794e']];
export const [accent,setAccent]=createSignal('#3e65ff');
// The Start flag of older Lumias: one pane four times, the right pair turned half round.
export const flyingFlag='M15.57 11.12q6.84 -3.54 13.67 0.85l-3.54 12.7q-6.84 -4.39 -13.67 -0.85zM31.5 13.19q6.84 4.39 13.67 0.85l-3.54 12.7q-6.84 3.54 -13.67 -0.85zM11.42 25.77q6.84 -3.54 13.67 0.85l-3.54 12.7q-6.84 -4.39 -13.67 -0.85zM27.35 27.84q6.84 4.39 13.67 0.85l-3.54 12.7q-6.84 3.54 -13.67 -0.85z';
// Volumes as the slider leaves them; the phone counts a started step as a whole one.
export const [ringer,setRinger]=createSignal(8),[media,setMedia]=createSignal(15),[vibrate,setVibrate]=createSignal(true);
// What the case's keys may ask of the running phone.
export const shell={};
export const [background,setBackground]=createSignal('dark');
export const navigationBars=['always dark','match background','match accent color'];
export const [navigationBar,setNavigationBar]=createSignal(0);
export const [lockTimeout,setTimeoutChoice]=createSignal('never');

export const quickActions={airplane:'airplane mode',bluetooth:'Bluetooth',camera:'camera',sharing:'Internet sharing',location:'location',project:'project my screen',quiet:'quiet hours',rotation:'rotation lock',vpn:'VPN',wifi:'Wi-Fi'};
const [quickSlots,setQuickSlots]=createSignal(['wifi','bluetooth','airplane','rotation']);
export {quickSlots};
export function assignQuickSlot(slot,key){
 setQuickSlots(previous=>{
  const next=[...previous],other=next.indexOf(key);
  if(other>=0)next[other]=previous[slot];
  next[slot]=key;return next;
 });
}
