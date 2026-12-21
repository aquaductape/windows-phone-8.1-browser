import test from 'node:test';
import assert from 'node:assert/strict';
import {cropGeometry,cropOutput,portraitRatio,portraitSize} from '../../src/photo-crop-math.js';

const near=(actual,expected,tolerance=1e-9)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${actual} vs ${expected}`);
const nearAll=(actual,expected,tolerance)=>{assert.equal(actual.length,expected.length);actual.forEach((v,i)=>near(v,expected[i],tolerance))};

test('the Start background frame is 292x582 (native x94..386, y73..655), ratio 1:2',()=>{
 near(portraitRatio,582/292);assert.deepEqual(portraitSize,[480,960]);
 near(portraitRatio*2,4,.02);
});

test('a 480x800 source covers the portrait frame at the image height: 349 px wide, x66..415 (native 05-crop)',()=>{
 const {size,limits,rect}=cropGeometry({w:480,h:800},portraitRatio);
 // Frame-width units of 292 px: the photo is 582 px high and 349.2 px wide, and can travel 28.6 px each way, sideways only.
 near(size[1]*292,582,1e-6);near(size[0]*292,349.2,.1);
 near(limits[0]*292,28.6,.1);near(limits[1],0);
 // Centred, the frame shows the middle 401x800 of the source.
 nearAll(rect,[39.3,0,401.4,800],.1);
});

test('dragging to the limits shows the source edges and never beyond',()=>{
 const photo={w:480,h:800},{limits}=cropGeometry(photo,portraitRatio);
 const left=cropGeometry(photo,portraitRatio,[-limits[0],0]).rect,right=cropGeometry(photo,portraitRatio,[limits[0],0]).rect;
 near(left[0]+left[2],480,1e-6);near(right[0],0,1e-6);
 near(left[1],0,1e-6);near(left[3],800,1e-6);
});

test('a landscape source is scaled to the frame height and travels farther; a very thin one fills the width and travels vertically',()=>{
 let g=cropGeometry({w:640,h:480},portraitRatio);
 near(g.size[1],portraitRatio);near(g.size[0],640/480*portraitRatio);near(g.limits[1],0);near(g.limits[0],(g.size[0]-1)/2);
 g=cropGeometry({w:100,h:800},portraitRatio);
 near(g.size[0],1);near(g.limits[0],0);near(g.limits[1],(8-portraitRatio)/2);
 // Moved to the top limit, the frame shows the top rows of the source.
 near(cropGeometry({w:100,h:800},portraitRatio,[0,g.limits[1]]).rect[1],0,1e-6);
});

test('the square contact crop covers its frame: portrait photos are scaled to the width, landscape ones to the height',()=>{
 let g=cropGeometry({w:480,h:640},1);
 assert.deepEqual(g.size.map(v=>+v.toFixed(4)),[1,1.3333]);near(g.limits[1],1/6);near(g.limits[0],0);
 nearAll(g.rect,[0,80,480,480],1e-6);
 g=cropGeometry({w:640,h:480},1);near(g.size[0],640/480);near(g.limits[0],(640/480-1)/2);nearAll(g.rect,[80,0,480,480],1e-6);
 // 60 px dragged up in frame units (1 = 384 px) moves the window down the photo by the same share of its height.
 near(cropGeometry({w:480,h:640},1,[0,-60/384]).rect[1],80+60/384/(640/480)*640,1e-6);
});

test('without a photo the frame itself is the geometry and nothing can be exported',()=>{
 const g=cropGeometry(null,portraitRatio);
 assert.deepEqual(g.size,[1,portraitRatio]);assert.deepEqual(g.limits,[0,0]);assert.equal(g.rect,null);
});

test('the saved image is 480x960 for the portrait frame and a clamped square otherwise',()=>{
 assert.deepEqual(cropOutput([0,0,401,800],true),[480,960]);
 assert.deepEqual(cropOutput([0,0,480,480],false),[480,480]);
 assert.deepEqual(cropOutput([0,0,3000,3000],false),[640,640]);
 assert.deepEqual(cropOutput([0,0,20.4,20.4],false),[64,64]);
 assert.deepEqual(cropOutput([0,0,500,320],false),[320,320]);
});
