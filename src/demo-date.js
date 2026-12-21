import {createSignal,onSettled} from 'solid-js';

const frozen=import.meta.env?.DEV&&new URLSearchParams(location.search).has('inspect');
// One local day per demo session; old explicit inspection scenes stay stable.
export const today=new Date();
today.setHours(0,0,0,0);
if(frozen)today.setFullYear(2026,11,9);
Object.freeze(today);

export const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export const formatPhoneTime=date=>`${date.getHours()%12||12}:${String(date.getMinutes()).padStart(2,'0')}`;

// All retained app trays share one minute-aligned timeout and visibility listener.
export function createMinuteClock(publish,clock=globalThis){
 let owners=0,timer,revision=0;
 function stop(){revision++;clock.clearTimeout(timer)}
 function sync(){
  stop();const now=clock.Date.now(),version=revision;
  publish(formatPhoneTime(new Date(now)));
  timer=clock.setTimeout(()=>{if(version===revision)sync()},60000-now%60000);
 }
 return()=>{
  if(!owners++){clock.document?.addEventListener('visibilitychange',sync);sync()}
  let released=false;
  return()=>{if(released)return;released=true;if(!--owners){stop();clock.document?.removeEventListener('visibilitychange',sync)}};
 };
}
const [phoneTime,setPhoneTime]=createSignal(formatPhoneTime(new Date()));
const retainClock=createMinuteClock(setPhoneTime);
export function usePhoneTime(reference='4:04'){
 if(frozen)return typeof reference==='function'?reference:()=>reference;
 onSettled(retainClock);
 return phoneTime;
}
