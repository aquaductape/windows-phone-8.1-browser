import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNativeScale} from '../../src/native-scale.js';

test('suspending a retained app keeps its last nonzero native scale',()=>{
 const element={clientWidth:480},scale=createNativeScale(()=>element);
 assert.equal(scale(),1);
 element.clientWidth=393;assert.equal(scale(),393/480);
 element.clientWidth=0;assert.equal(scale(),393/480);
 assert.ok(Number.isFinite(.000625/scale()));
 element.clientWidth=720;assert.equal(scale(),1.5);
 element.clientWidth=0;assert.equal(scale(),1.5);
});

test('a not-yet-mounted session has a finite native fallback until its first real layout',()=>{
 let element;const scale=createNativeScale(()=>element);
 assert.equal(scale(),1);
 element={clientWidth:0};assert.equal(scale(),1);
 element.clientWidth=360;assert.equal(scale(),.75);
});
