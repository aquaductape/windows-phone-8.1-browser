import test from 'node:test';
import assert from 'node:assert/strict';
import {editorOpen,editorClose,monthDetails,timeline} from '../../src/calendar-editor.js';
import {readFileSync} from 'node:fs';
import {detailsDrop,frameMs} from '../../src/calendar-week.js';

test('NEW EVENT from Year appears ~330 ms after the release, 240 px up, and settles by ~280 ms later (recording e2af9269)',()=>{
 assert.ok(editorOpen.pageAt>300,'the old 167 ms delay showed the page 160 ms early');
 assert.equal(editorOpen.page[0][1],240);
 assert.equal(editorOpen.page.at(-1)[1],0);
 for(let i=1;i<editorOpen.page.length;i++){assert.ok(editorOpen.page[i][0]>editorOpen.page[i-1][0]);assert.ok(editorOpen.page[i][1]<=editorOpen.page[i-1][1])}
 // native heading y per original frame: 296 196 163 138 119 104 92 84 77 72 68 65 63 61 60 59 58 57 (final 56)
 const y=(ms)=>{const rows=editorOpen.page,i=rows.findLastIndex(r=>r[0]<=ms),a=rows[i],b=rows[Math.min(i+1,rows.length-1)];return b===a?a[1]:a[1]+(b[1]-a[1])*(ms-a[0])/(b[0]-a[0])};
 for(const [ms,heading] of [[0,296],[13.9,196],[41.7,138],[90.3,92],[145.8,68],[222.2,59]])assert.ok(Math.abs(y(ms)+56-heading)<1,`${ms}`);
 const motion=JSON.parse(readFileSync(new URL('../../src/calendar-motion-data.js',import.meta.url),'utf8').match(/export default (\{.*\});/)[1]);
 assert.equal(motion.newEvent[0],240);// the older 30 fps table (week-origin recording) starts at the same offset
});

test('the Save/Cancel commands swap after a short fade and overshoot 8 px before settling',()=>{
 assert.ok(editorOpen.swapAt>editorOpen.leave.at(-2)[0]);
 assert.equal(editorOpen.leave.at(-1)[1],.48);
 assert.equal(Math.min(...editorOpen.commands.map(r=>r[1])),-8);
 assert.equal(editorOpen.commands.at(-1)[1],0);
 const kf=timeline(editorOpen.commands,row=>({y:row[1]}),editorOpen.swapAt);
 assert.equal(kf.keyframes[0].offset,0);assert.equal(kf.keyframes.at(-1).offset,1);
 assert.equal(kf.duration,448-122);
 // before its first time a shifted table holds its first row
 assert.deepEqual(timeline([[50,1],[100,2]],row=>({v:row[1]})).keyframes.map(k=>[k.offset,k.v]),[[0,1],[.5,1],[1,2]]);
});

test('Back drops the page along the details drop curve and the Year view returns at 345 ms',()=>{
 assert.equal(editorClose.doneAt,345);
 // the tail of the measured drop (53 113 165) is the event-details Back curve
 const tail=editorClose.page.map(r=>r[1]).filter(v=>detailsDrop.includes(v));
 assert.deepEqual(tail.slice(-3),[53,113,165]);
 assert.ok(editorClose.page.at(-1)[0]<editorClose.doneAt);
 assert.ok(editorClose.swapAt>editorClose.leave.at(-3)[0]&&editorClose.leave.at(-1)[0]>=editorClose.leave[2][0]+monthDetails.backSwapAt);// the fade holds until either swap
 assert.ok(frameMs>16);
});

test('event details from Month: commands swap 49 ms after the first fade, the page arrives with the browser mount cost taken off 256.7 ms (ev-dir2)',()=>{
 assert.ok(monthDetails.pageAt<256.7&&monthDetails.pageAt>240);
 assert.equal(monthDetails.swapAt,49);
 assert.equal(monthDetails.backSwapAt,63);
 // The page arrives as the commands settle their overshoot: NEW EVENT's table holds -8 until swap + 208 ms (native 8237 ms - 8028 ms)
 assert.ok(Math.abs(editorOpen.pageAt-editorOpen.swapAt-208)<1);
 assert.ok(Math.abs(monthDetails.backDoneAt+9-256.7)<.8);
});
