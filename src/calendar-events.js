import {createSignal} from 'solid-js';
import {weekdays} from './demo-date.js';

export const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
export const reminders=['no reminder','at start time','5 minutes','10 minutes','15 minutes','30 minutes','1 hour','4 hours','18 hours','1 day','1 week'];
export const durations=['0 minutes','30 minutes','1 hour','90 minutes','2 hours','all day','custom'];
export const statuses=['free','tentative','busy','out of office'];
export const calendarName='Calendar - Microsoft account';
const lengths=[0,30,60,90,120];

export const pad=n=>String(n).padStart(2,'0');
export const dayKey=date=>`${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
export const clockText=([h,m,pm])=>`${h}:${pad(m)} ${pm?'PM':'AM'}`;
export const longDate=date=>`${weekdays[date.getDay()]}, ${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
/** Native recurrence labels follow the event's date. */
export const occurrences=date=>['once','every day','every weekday',`every ${weekdays[date.getDay()]}`,`day ${date.getDate()} of every month`,`every ${months[date.getMonth()]} ${date.getDate()}`];
/** Reminder, status and length are not remembered until chosen: all-day and timed events differ. */
export const defaults=event=>({reminder:event.allDay?7:4,status:event.allDay?0:2,length:2,...event.chosen});
export const blankEvent=(date,time)=>({id:null,subject:'',location:'',date:dayKey(date),allDay:!time,time:time||[12,0,0],chosen:{},occurs:0,calendar:calendarName,private:false,description:'',attendees:[]});
export const dateOf=event=>{const [y,m,d]=event.date.split('-').map(Number);return new Date(y,m,d)};
export const withDate=(event,date)=>({...event,date:dayKey(date)});
export const reminderOf=event=>defaults(event).reminder;
export const statusOf=event=>defaults(event).status;
export const lengthOf=event=>event.allDay?5:defaults(event).length;
export const minutesOf=event=>lengths[lengthOf(event)]??0;
export const durationText=event=>durations[lengthOf(event)];
export const startMinutes=event=>(event.time[0]%12+event.time[2]*12)*60+event.time[1];
export function endText(event){const end=startMinutes(event)+minutesOf(event)||0,h=Math.floor(end/60)%24;return clockText([h%12||12,end%60,h>=12?1:0])}

let saved=[];
try{const read=JSON.parse(localStorage.getItem('phone.calendar.events'));if(Array.isArray(read))saved=read}catch{}
const [events,setStored]=createSignal(saved);
export {events};
export const writeEvents=update=>setStored(items=>{const next=update(items);try{localStorage.setItem('phone.calendar.events',JSON.stringify(next))}catch{}return next});
export const saveEvent=event=>{
  const item={...event,id:event.id??Date.now()+Math.random(),subject:event.subject.trim()||'(no subject)'};
  writeEvents(items=>event.id==null?[...items,item]:items.map(e=>e.id===event.id?item:e));return item;
};
export const deleteEvent=id=>writeEvents(items=>items.filter(e=>e.id!==id));

/** Events visible on a day, all-day first and then by start time; recurring events repeat from their first day. */
export function eventsOn(items,date){
  const key=dayKey(date),weekday=date.getDay();
  return items.filter(event=>{
    const start=dateOf(event);if(date<start)return false;
    return [()=>dayKey(start)===key,()=>true,()=>weekday>0&&weekday<6,()=>weekday===start.getDay(),()=>date.getDate()===start.getDate(),()=>date.getMonth()===start.getMonth()&&date.getDate()===start.getDate()][event.occurs]();
  }).sort((a,b)=>(b.allDay-a.allDay)||(a.allDay?0:startMinutes(a)-startMinutes(b)));
}
export const countText=n=>`${n} event${n===1?'':'s'}`;
