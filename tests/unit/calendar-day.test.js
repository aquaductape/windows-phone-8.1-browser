import test from 'node:test';
import assert from 'node:assert/strict';
import {dayScrollTop,dayOpening,hourHeight} from '../../src/calendar-day.js';

test('Day opens with the current time four hours below the top of the list, never above 12 AM',()=>{
 // 2026-12-12 emulator at 1:09 AM: native/day-today.png starts at "12 AM" (scrollTop 0).
 assert.equal(dayScrollTop(new Date(2026,11,12,1,9)),0);
 assert.equal(dayScrollTop(new Date(2026,11,12,3,59)),0);
 // XDE reference at 5:03 PM: first visible hour is 1 PM, 3 minutes into it (hour-20 line at y666 = 199+1344-877).
 assert.ok(Math.abs(dayScrollTop(new Date(2026,11,9,17,3))-877.0)<.05);
 assert.ok(Math.abs(dayScrollTop(new Date(2026,11,9,17,3))-(13+3/60)*hourHeight)<1e-9);
 assert.ok(dayScrollTop(new Date(2026,11,9,4,0))===0);
});

test('Day opens on today when the shown week has it, on the week start otherwise, and on the expanded day first',()=>{
 const today=new Date(2026,11,12),thisWeek=new Date(2026,11,7),nextWeek=new Date(2026,11,14),swiped=new Date(2026,11,28);
 assert.equal(dayOpening(thisWeek,today,-1),today);
 assert.equal(dayOpening(nextWeek,today,-1),nextWeek);
 assert.equal(dayOpening(swiped,today,-1),swiped);// XDE: a swiped-to week opened Monday Dec 28
 assert.equal(dayOpening(thisWeek,today,2).getDate(),9);
 assert.equal(dayOpening(new Date(2026,11,28),today,6).getDate(),3);
});
