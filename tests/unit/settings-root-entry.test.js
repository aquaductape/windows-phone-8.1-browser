import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {settingsRootPose,settingsRootDuration} from '../../src/settings-root-entry.js';
import {actionSettingsPose,actionSettingsDuration,settingsEntryEpoch} from '../../src/action-settings-motion.js';
const evidence=JSON.parse(readFileSync(new URL('../fixtures/measurements/navigation-settings-forward-audit/root-entry-points.json',import.meta.url)));
const recording=JSON.parse(readFileSync(new URL('../replay/fixtures/ba3f24e38cee4f8ea1fbb983f4a9a233.json',import.meta.url)));
const times=new Map(recording.steps.flatMap(step=>step.checkpoints.map(cp=>[cp.frameIndex,cp.videoTimeMs])));
// Independent point evidence also contains intermediate original frame times.
const pts=new Map(evidence.body.map(row=>[row.frame,row.ms]));
const project=(h,[x,y])=>{const w=h[6]*x+h[7]*y+1;return[(h[0]*x+h[1]*y+h[2])/w,(h[3]*x+h[4]*y+h[5])/w]};

test('All Settings departure retains its measured hold, vertical planes and final entry epoch',()=>{
 assert.deepEqual(actionSettingsPose(70.523),{bottom:800,black:775,body:-0,opacity:1,ink:29,start:0,tray:1});
 const p=actionSettingsPose(139.9785);assert.equal(p.bottom,630);assert.equal(p.black,510);assert.equal(p.ink,0);assert.ok(Math.abs(p.body+60.35)<.001);
 assert.equal(actionSettingsPose(299.7124).tray,1);assert.equal(actionSettingsPose(306.673).tray,0);
 assert.equal(actionSettingsDuration,320.5558);assert.equal(settingsEntryEpoch,480.323);assert.equal(settingsRootDuration,382.1102);
 assert.equal(settingsRootPose(0)[1],0);assert.equal(settingsRootPose(6.9245)[1],1);
 assert.ok(settingsRootPose(34.7157,0)[4]>60,'Forward body enters from the right');
});

test('shared forward root master and row phases match original native body/header point observations',()=>{
 let count=0,max=0;
 for(const row of [...evidence.header.map(r=>({...r,id:-1})),...evidence.body]){
  const ms=row.ms??pts.get(row.frame)??times.get(row.frame)-4527.3517;
  assert.ok(Number.isFinite(ms),`source frame${row.frame} has original PTS`);
  const h=settingsRootPose(ms-settingsEntryEpoch,row.id).slice(2);
  for(let i=0;i<row.source.length;i++){
   const actual=project(h,row.source[i]),target=row.target[i],error=Math.hypot(actual[0]-target[0],actual[1]-target[1]);
   max=Math.max(max,error);count++;assert.ok(error<1.65,`source frame${row.frame} row${row.id} error${error}`);
  }
 }
 assert.ok(count>13000);assert.ok(max>0.5);
});
