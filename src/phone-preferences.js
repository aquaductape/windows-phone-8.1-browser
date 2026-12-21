import {createSignal} from 'solid-js';

export const [background,setBackground]=createSignal('dark');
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
