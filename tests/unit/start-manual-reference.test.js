import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createStartLayout,resizeTile} from '../../src/start-layout.js';
import {startSpringScale,startScrollTail} from '../../src/start-scroll-motion.js';
import {dropReturn} from '../../src/start-edit-motion.js';
import {holdPointer} from '../../src/hold-pointer.js';
import {homePanAxis} from '../../src/home-gesture.js';

const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/manual-start-measurements.json',import.meta.url)));
const paths=JSON.parse(readFileSync(new URL('../fixtures/native-start-replays.json',import.meta.url)));
const near=(actual,expected,tolerance)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${actual} is not within${tolerance} of${expected}`);
const sample=(data,ms)=>{for(let i=1;i<data.length;i++)if(ms<=data[i][0]){const[a,b]=data[i-1],[c,d]=data[i];return b+(d-b)*(ms-a)/(c-a)}return data.at(-1)[1]};

test('native cap pull translates and compresses Phone and Calendar on one independent plane',()=>{
 for(const frame of source.topPull.slice(1)){
  const scale=startSpringScale(frame.affineTranslation,480);
  near(56*scale+frame.affineTranslation,frame.phone[1],1);
  near(500*scale+frame.affineTranslation,frame.calendar[1],1);
  near(210*scale,frame.phone[3],2);
 }
});
test('native vertical release matches independently measured Phone top edges',()=>{
 const beginning=source.topReturn[0][1];
 for(const[,ms,y]of source.topReturn){
  const offset=126*startScrollTail(ms-beginning);
  near(56*startSpringScale(offset,480)+offset,y,1);
 }
 assert.equal(startScrollTail(500),0);
});
test('lifted Phone returns by its measured drop path instead of snapping at release',()=>{
 const beginning=source.drag.drop[0][1];
 for(const[,ms,x,y]of source.drag.drop){
  const left=sample(dropReturn,ms-beginning);
  near(35-10*left,x,2);near(80-13*left,y,2);
 }
 near(source.drag.alphaBlue/source.drag.normalBlue,.85,.004);
});
test('continuous wide shrink rolls back its temporary band while a reopened editor retains saved anchors',()=>{
 const original=createStartLayout(),small=resizeTile(original,'phone','small',original),wide=resizeTile(small,'phone','wide',original);
 const continuous=resizeTile(wide,'phone','medium',original),reopened=resizeTile(wide,'phone','medium');
 for(const[id,row]of Object.entries(source.continuousResize.wide))assert.equal(wide.find(tile=>tile.id===id.replace('Row','')).row,row);
 for(const[id,row]of Object.entries(source.continuousResize.medium))assert.equal(continuous.find(tile=>tile.id===id.replace('Row','')).row,row);
 assert.deepEqual(continuous,original);assert.deepEqual(reopened.slice(1),wide.slice(1));
});
test('every original slow-drift sample remains eligible for the native Start hold',()=>{
 const sample=paths.cases.find(item=>item.recordingId===source.sources.drift&&item.step==='step-0008'),scope=new EventTarget(),jobs=new Map();let held=0;
 const clock={setTimeout(fn){jobs.set(1,fn);return 1},clearTimeout(id){jobs.delete(id)}},hold=holdPointer({scope,clock,tolerance:32,onHold(){held++}}),[,x,y]=sample.points[0];
 hold.begin({pointerId:1,clientX:x,clientY:y,button:0},'kidcorner');
 for(const[,clientX,clientY]of sample.points.slice(1,-1))scope.dispatchEvent(Object.assign(new Event('pointermove'),{pointerId:1,clientX,clientY}));
 for(const fn of [...jobs.values()])fn();assert.equal(held,1);hold.dispose();
});
test('asymmetric first-cross acquisition reproduces both native diagonal winners and the held drift',()=>{
 for(const[step,expected]of [['step-0004','vertical'],['step-0005','horizontal'],['step-0008',null]]){
  const path=paths.cases.find(item=>item.recordingId===source.sources.drift&&item.step===step).points,[,x,y]=path[0];
  const first=path.map(([,px,py])=>homePanAxis(px-x,py-y,480)).find(Boolean)||null;
  assert.equal(first,expected,step);
 }
});
