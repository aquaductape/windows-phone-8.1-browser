import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {flicked,releaseVelocity,trackMovement} from '../../src/release-velocity.js';

test('only a finger flick turns the page early; the recorded mouse return keeps its page',()=>{
 const horizontal=JSON.parse(readFileSync(new URL('../fixtures/native-horizontal-replays.json',import.meta.url))).cases;
 const path=horizontal.find(item=>item.recordingId.startsWith('8283a130')&&item.step==='step-0002').points,samples=[];
 for(const[time,x]of path)trackMovement(samples,x,time);
 const distance=path.at(-1)[1]-path[0][1],velocity=releaseVelocity(samples,path.at(-1)[0]);
 assert.equal(flicked({pointerType:'mouse'},distance,velocity),false);
 assert.equal(flicked({pointerType:'touch'},distance,velocity),true);
 assert.equal(flicked({pointerType:'touch'},60,.1),false,'slow drag');
 assert.equal(flicked({pointerType:'touch'},60,-.8),false,'pulled back before release');
 assert.equal(flicked({pointerType:'touch'},10,.8),false,'a tap that slid');
});
