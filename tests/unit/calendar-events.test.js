import test from 'node:test';
import assert from 'node:assert/strict';
import {blankEvent,clockText,countText,dateOf,dayKey,defaults,durationText,endText,eventsOn,lengthOf,longDate,minutesOf,occurrences,reminderOf,reminders,statusOf,withDate} from '../../src/calendar-events.js';

const date=(y,m,d)=>new Date(y,m,d);

test('recurrence labels follow the event date (native 1f179c51 and cac15f5c lists)',()=>{
 assert.deepEqual(occurrences(date(2026,11,6)),['once','every day','every weekday','every Sunday','day 6 of every month','every December 6']);
 assert.deepEqual(occurrences(date(2026,11,27)),['once','every day','every weekday','every Sunday','day 27 of every month','every December 27']);
});

test('dates read like the native Date field',()=>{
 assert.equal(longDate(date(2026,11,19)),'Saturday, December 19, 2026');
 assert.equal(longDate(date(2022,3,8)),'Friday, April 8, 2022');
 assert.equal(clockText([6,0,1]),'6:00 PM');assert.equal(clockText([12,5,0]),'12:05 AM');
});

test('all-day and timed events start from different reminder, status and length',()=>{
 const allDay=blankEvent(date(2026,11,11)),timed=blankEvent(date(2026,11,11),[6,0,1]);
 assert.equal(reminders[reminderOf(allDay)],'4 hours');assert.equal(statusOf(allDay),0);assert.equal(durationText(allDay),'all day');
 assert.equal(reminders[reminderOf(timed)],'15 minutes');assert.equal(statusOf(timed),2);assert.equal(durationText(timed),'1 hour');
 const chosen={...timed,chosen:{reminder:0,length:4}};
 assert.equal(reminders[reminderOf(chosen)],'no reminder');assert.equal(durationText(chosen),'2 hours');assert.equal(minutesOf(chosen),120);
 assert.equal(endText(chosen),'8:00 PM');
 assert.deepEqual(defaults({allDay:false,chosen:{}}),{reminder:4,status:2,length:2});
});

test('events appear on their day and repeat according to Occurs',()=>{
 const base=blankEvent(date(2026,11,27),[6,0,1]);
 const once=withDate({...base,id:1},date(2026,11,27));
 assert.equal(eventsOn([once],date(2026,11,27)).length,1);assert.equal(eventsOn([once],date(2026,11,28)).length,0);
 const sundays={...once,id:2,occurs:3};
 assert.equal(eventsOn([sundays],date(2027,0,3)).length,1);assert.equal(eventsOn([sundays],date(2027,0,4)).length,0);assert.equal(eventsOn([sundays],date(2026,11,20)).length,0,'not before the first occurrence');
 const monthly={...once,id:3,occurs:4};
 assert.equal(eventsOn([monthly],date(2027,1,27)).length,1);assert.equal(eventsOn([monthly],date(2027,1,26)).length,0);
 const yearly={...once,id:4,occurs:5};
 assert.equal(eventsOn([yearly],date(2027,11,27)).length,1);assert.equal(eventsOn([yearly],date(2027,10,27)).length,0);
 const weekdays={...once,id:5,occurs:2};
 assert.equal(eventsOn([weekdays],date(2026,11,28)).length,1);assert.equal(eventsOn([weekdays],date(2026,11,26)).length,0,'Saturday is not a weekday');
});

test('all-day events list first, then by start time; counts are pluralised',()=>{
 const day=date(2026,11,19),items=[{...blankEvent(day,[6,0,1]),id:1},{...blankEvent(day,[9,30,0]),id:2},{...blankEvent(day),id:3}];
 assert.deepEqual(eventsOn(items,day).map(e=>e.id),[3,2,1]);
 assert.equal(countText(1),'1 event');assert.equal(countText(2),'2 events');
 assert.equal(dayKey(dateOf(items[0])),dayKey(day));
});
