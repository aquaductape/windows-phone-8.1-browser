import {createSignal} from 'solid-js';
import {weekdays} from './demo-date.js';

// Phone's shared state. Calls are logged as soon as they are placed, newest first:
// {id, contactId?, name, number, kind?, direction, time}. Speed dial holds {id, contactId, name, number, kind}.
export const [callLog,setCallLog]=createSignal([]);
export const [speedDial,setSpeedDial]=createSignal([]);
export const logCall=call=>setCallLog(items=>[{direction:'Outgoing',time:Date.now(),...call},...items]);
export const addSpeedDial=entry=>setSpeedDial(items=>items.some(item=>item.contactId===entry.contactId&&item.number===entry.number)?items:[...items,{id:crypto.randomUUID(),...entry}]);
export const removeSpeedDial=entry=>setSpeedDial(items=>items.filter(item=>item!==entry));
/** Opens the call screen. Each call gets its own route identity so a finished call is never reused. */
export const placeCall=(open,target)=>open('call',{...target,id:crypto.randomUUID()});
export const kindWord=kind=>kind?kind[0].toUpperCase()+kind.slice(1):'';
/** "Fri 2:17a" */
export function callStamp(time){
  const date=new Date(time),hour=date.getHours();
  return `${weekdays[date.getDay()].slice(0,3)} ${hour%12||12}:${String(date.getMinutes()).padStart(2,'0')}${hour<12?'a':'p'}`;
}
