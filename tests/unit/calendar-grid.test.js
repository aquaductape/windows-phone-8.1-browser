import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {monthGridDates,monthGridPose,monthExpansion,monthDrill,drillSample,monthScroll,monthState,mixMonthState,monthLayout,monthProgress,monthStart,monthDuration,monthSlide} from '../../src/calendar-grid.js';
import {interpolateSample} from '../../src/motion-math.js';

test('recorded November and December show five weeks, including adjacent dates',()=>{
 const november=monthGridDates(2026,10),december=monthGridDates(2026,11);
 assert.equal(november.length,35);
 assert.deepEqual(november.slice(0,7).map(d=>d.getDate()),[1,2,3,4,5,6,7]);
 assert.deepEqual(november.slice(-7).map(d=>d.getDate()),[29,30,1,2,3,4,5]);
 assert.equal(december.length,35);
 assert.deepEqual(december.slice(0,7).map(d=>d.getDate()),[29,30,1,2,3,4,5]);
 assert.equal(monthGridDates(2026,7).length,42);
 assert.equal(monthGridDates(2026,1).length,28);
});

test('Year drilldown reuses native planes within the independent high-confidence source fits',()=>{
 const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-calendar-audit/year-to-month-homographies.json',import.meta.url),'utf8'));
 const motion=JSON.parse(readFileSync(new URL('../../src/calendar-motion-data.js',import.meta.url),'utf8').match(/export default (\{.*\});/)[1]);
 const cut=monthDrill.enter[0][0];
 assert.equal(cut,225.61); // DA3187 is the first incoming Month raster.
 assert.deepEqual(drillSample(monthDrill.exit,100).slice(2),[1,0,0,0,1,0,0,0,1]);
 const checked={year:0,month:0};
 for(const row of source){
  const view=row.ms<cut?'year':'month',fit=row.fits[view];
  if(!fit||fit.inliers<80)continue;
  checked[view]++;
  let h;
  if(view==='year')h=drillSample(monthDrill.exit,row.ms).slice(2);
  else{
   const position=drillSample(monthDrill.enter,row.ms)[1],index=Math.floor(position),poses=motion.modeEntrance.week;
   const a=poses[index],b=poses[index+1]||a;
   h=a.map((v,i)=>v+(b[i]-v)*(position-index)).slice(1);
  }
  const native=fit.H.flat();
  const project=(h,x,y)=>[(h[0]*x+h[1]*y+h[2])/(h[6]*x+h[7]*y+h[8]),(h[3]*x+h[4]*y+h[5])/(h[6]*x+h[7]*y+h[8])];
  for(const [x,y] of [[0,198],[480,198],[0,543],[480,543]]){
   const actual=project(h,x,y),expected=project(native,x,y);
   assert.ok(Math.hypot(actual[0]-expected[0],actual[1]-expected[1])<1.3,`source frame${row.frame}, grid corner${x},${y}`);
  }
 }
 assert.deepEqual(checked,{year:6,month:10});
});

test('native month expansion keeps the selected row visible and moves subsequent weeks below the event area',()=>{
 // DA3262: closed grid top198, rows69px. DA3542: selected19; DA3743:
 // selected9; DA3998: selected7. These are measured native row coordinates.
 assert.deepEqual(monthGridPose(5),[0,69,138,207,276,0]);
 assert.deepEqual(monthGridPose(5,18),[-69,0,69,392,461,157]);
 assert.deepEqual(monthGridPose(5,8),[0,69,392,461,530,157]);
 assert.deepEqual(monthGridPose(5,6),[0,323,392,461,530,88]);
 // 2026-12-12 recording 17348eb0: Wed 23 (index 24 here) in the third row of five scrolls one row, not two, so the last row ends at the app bar:
 // rows 6-12/13-19/20-26 at y198/267/336, panel 405-659, last row 659-728.
 assert.deepEqual(monthGridPose(5,24),[-69,0,69,138,461,226]);
 assert.deepEqual(monthGridPose(5,24).slice(0,5).map(y=>198+y),[129,198,267,336,659]);
 assert.equal(monthScroll(5,24),69);
 assert.equal(monthScroll(5,30),69);// the last of five weeks clamps at the same maximum
 assert.equal(monthScroll(4,27),0);// four weeks plus the panel fit the 530 px list
 assert.equal(monthScroll(6,35),138);// six weeks: rows scroll to the end, never past it
 assert.deepEqual(monthGridPose(6,35),[-138,-69,0,69,138,207,295]);
});

test('month open follows the original frames of recording 697237a2 (144 Hz capture, every distinct frame)',()=>{
 // First moving line (row 2, closed y267) per guest frame, ms after the first moving frame; rest y = 267+254. Browser progress at the same instants.
 const frames=[[0,327],[13.9,373],[27.8,408],[41.7,434],[55.6,455],[76.4,471],[90.3,483],[104.2,492],[118.1,499],[132,504],[145.9,508],[166.7,511],[180.6,514],[194.5,516],[208.4,517],[222.3,518],[236.2,519],[257,520],[298.7,521]];
 for(const [ms,y] of frames){
  const progress=monthProgress('open',monthStart.open+ms);
  assert.ok(Math.abs(267+254*progress-y)<1.2,`${ms}ms after the first frame: row ${y}, got ${(267+254*progress).toFixed(2)}`);
  // Close is the same curve backwards (4347.9 ms frames: 461 415 380 354 333 317 305 296 ...): y=521-(y-267)
  assert.ok(Math.abs(521-254*monthProgress("close",monthStart.close+ms)-(788-y))<1.2);
 }
 assert.equal(monthProgress('open',monthStart.open-8),0);// nothing moves before the first frame
 assert.equal(monthProgress('open',monthDuration('open')+1),1);
 for(let i=1;i<monthExpansion.length;i++){
  assert.ok(monthExpansion[i][0]>monthExpansion[i-1][0]);
  assert.ok(monthExpansion[i][1]>=monthExpansion[i-1][1]);
 }
});

test('cross-week move runs the old panel, the new panel and the scroll on one progress (17348eb0)',()=>{
 const from=monthState(5,1),to=monthState(5,24),first=monthLayout(mixMonthState(from,to,.2362));
 // native first frame 2764.3 ms: weeks at y 251(top row, scrolled) 445 514 583 652 and the new panel text at 675 (panel top 652)
 assert.deepEqual(first.rows.map(y=>Math.round(198+y)),[182,445,514,583,712]);
 assert.equal(Math.round(198+first.panels[3]+23),675);
 assert.equal(Math.round(198+first.panels[0]+23),274);// old note: panel top follows the scroll only (frame 398: text y274)
 const mid=monthLayout(mixMonthState(from,to,.74));
 assert.equal(Math.round(198+mid.rows[1]),282);// frame 407: 282
 assert.equal(Math.round(198+mid.panels[3]+23),512);
 // the old note is cut at the next row's top: panel height 254*(1-p)
 assert.equal(Math.round(mixMonthState(from,to,.74).heights[0]),66);
});


test('Month scroll clamps with the real grid height, so a tall browser display never scrolls',()=>{
 assert.equal(monthScroll(5,24,530),69);
 assert.equal(monthScroll(5,24,1000),0);// 480x1173 display: 5 weeks + the 254 px panel fit
 assert.equal(monthScroll(6,35,1000),0);
 assert.equal(monthScroll(6,35,600),68+0*1);// 6*69+254-600
 assert.deepEqual(monthState(5,24,1000).scroll,0);
 assert.deepEqual(monthGridPose(5,24),[-69,0,69,138,461,226]);// the default stays the 800 px display
});

test('same-week slide offsets are the native guest-frame sequence of recording 81a3092e',()=>{
 assert.deepEqual(monthSlide.map(r=>r[1]),[88,64,47,34,25,18,13,9,7,5,3,2,2,1,1,0]);
 for(let i=1;i<monthSlide.length;i++)assert.ok(monthSlide[i][0]>monthSlide[i-1][0]);
 assert.equal(monthSlide.at(-1)[0],222);
});
