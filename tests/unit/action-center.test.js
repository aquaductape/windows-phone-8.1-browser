import test from 'node:test';
import assert from 'node:assert/strict';
import {actionCenterDuration,actionCenterTail,actionCenterBodyOffset,actionCenterBackgroundOpacity,actionCenterBackgroundScale,actionCenterClosingBodyOffset,actionCenterClosingOpacity,actionCenterClosingEmpty} from '../../src/action-center-model.js';

test('partial pulls preserve the native clipped content positions',()=>{
 for(const [height,quickTop] of [[199,7],[249,57],[299,92],[800,92]])assert.equal(92+actionCenterBodyOffset(height),quickTop);
 assert.equal(Math.max(52,92+actionCenterBodyOffset(199)),52);
});
test('native Back and release tails use compositor PTS and finish without a jump',()=>{
 assert.equal(actionCenterDuration(true),250.0161);
 assert.equal(actionCenterDuration(false),222.235);
 for(const open of [true,false]){
  let previous=1;
  for(let t=0;t<=300;t+=.5){const value=actionCenterTail(t,open);assert.ok(value>=0&&value<=previous);previous=value}
  assert.equal(actionCenterTail(300,open),0);
 }
 assert.equal(actionCenterTail(111.1192,false),.51125);
 assert.equal(actionCenterTail(138.9036,true),.387255);
});
test('observed underlying fade preserves closed content and fades continuously',()=>{
 assert.equal(actionCenterBackgroundOpacity(0),1);
 assert.equal(actionCenterBackgroundOpacity(57),1);
 assert.equal(actionCenterBackgroundOpacity(100),.8);
 assert.equal(actionCenterBackgroundOpacity(800),0);
 assert.ok(actionCenterBackgroundOpacity(199.5)<actionCenterBackgroundOpacity(199));
});
test('Back moves independent body and background planes rather than reversing the pull',()=>{
 assert.equal(actionCenterBackgroundScale(199),.966647);
 assert.equal(actionCenterClosingBodyOffset(55.5645),-34.457908);
 assert.notEqual(actionCenterClosingBodyOffset(55.5645),actionCenterBodyOffset(703));
 assert.deepEqual(actionCenterClosingEmpty(27.7659),[.823529,1]);
 assert.equal(actionCenterClosingOpacity(250),1);
});
