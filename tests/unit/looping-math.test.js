import test from 'node:test';
import assert from 'node:assert/strict';
import {ALARM_COAST,COAST,REST,ROW,dayAt,flickRows,monthAt,monthLength,putDate,timeAt} from '../../src/looping-math.js';

test('months loop and days loop inside their month',()=>{
 assert.equal(monthAt(11,1),0);assert.equal(monthAt(0,-1),11);assert.equal(monthAt(5,24),5);
 assert.equal(monthLength(2026,1),28);assert.equal(monthLength(2028,1),29);assert.equal(monthLength(2026,9),31);
 assert.equal(dayAt(2026,9,31,1),1);assert.equal(dayAt(2026,1,1,-1),28);assert.equal(dayAt(2026,9,11,5),16);
});

test('changing the month or year clamps the day (native month column, Oct 31 -> Nov)',()=>{
 assert.equal(putDate(2026,10,31).getDate(),30);assert.equal(putDate(2026,10,31).getMonth(),10);
 assert.equal(putDate(2027,1,29).getDate(),28);assert.equal(putDate(2028,1,29).getDate(),29);
});

test('hour and minute columns loop; the period column is a plain toggle',()=>{
 assert.equal(timeAt([12,0,0],0,1),1);assert.equal(timeAt([1,0,0],0,-1),12);assert.equal(timeAt([6,59,1],1,1),0);assert.equal(timeAt([6,0,1],1,-1),59);
 assert.equal(timeAt([6,0,1],2,-1),0);assert.equal(timeAt([6,0,1],2,1),0,'wraps arithmetically; the column clamps the move itself');
});

test('a flick travels the finger distance plus the coast and snaps to a row',()=>{
 // Native 683e3ac1 (Alarms): 150px up in 320ms moves two rows; native 1f179c51 contact 21 releases at rest after 336px and moves 2.
 assert.equal(flickRows(-150/ROW,-.47,ROW,ALARM_COAST),2);
 assert.equal(flickRows(336/ROW,0,ROW),-2);
 // Calendar pickers: ba0e47ba contact 22 (473px down, releasing at 0.54px/ms) moves five rows, 1f179c51 contact 26 (450px, 1.33px/ms) eight.
 assert.equal(flickRows(473/ROW,.54,ROW),-5);assert.equal(flickRows(450/ROW,1.33,ROW),-8);
 assert.equal(flickRows(-197/ROW,-REST/2,ROW),1,'a slow release carries no momentum');
 assert.equal(flickRows(257/ROW,.3,ROW),-3,'ba0e47ba contact 23: 257px then a pause, 0.3px/ms before it');
 assert.equal(flickRows(-.2,0,ROW),0);
 assert.ok(COAST>0&&flickRows(0,-1,ROW)>flickRows(0,-.5,ROW));
});
