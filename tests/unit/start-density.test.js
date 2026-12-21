import test from 'node:test';
import assert from 'node:assert/strict';
import {createStartLayout,resizeTile,tileSizes,tileRect,overlaps,fitStartColumns} from '../../src/start-layout.js';
import {reorderTile} from '../../src/start-reorder.js';
import {startMetrics} from '../../src/start-density.js';

const find=(layout,id)=>layout.find(tile=>tile.id===id);
function valid(layout,columns){for(const tile of layout){const box=tileRect(tile);assert.ok(box.x>=0&&box.x+box.width<=columns);for(const other of layout)if(other!==tile)assert.equal(overlaps(box,tileRect(other)),false,`${tile.id}/${other.id}`)}}
function compactEdits(){
 let layout=createStartLayout();
 layout=reorderTile(layout,'mail',4,0,6);
 for(const size of ['small','medium','small'])layout=resizeTile(layout,'kidcorner',size,undefined,6);
 layout=resizeTile(layout,'calendar','small',undefined,6);
 return layout;
}
test('native compact Start uses66/144/300px faces,78px pitch and12px side padding',()=>{
 const metrics=startMetrics(true);assert.deepEqual(metrics,{columns:6,step:78,gap:12,padding:12});
 assert.deepEqual(Object.values(tileSizes).map(([width])=>width*metrics.step-metrics.gap),[66,144,300]);
 const layout=createStartLayout(),boxes=layout.map(tile=>[tile.id,metrics.padding+tile.column*metrics.step,56+tile.row*metrics.step]);
 assert.deepEqual(boxes.filter(([id])=>['phone','messages','calendar','photos'].includes(id)),[['phone',12,56],['messages',168,56],['calendar',12,368],['photos',12,524]]);
 assert.equal(fitStartColumns(layout,6),layout);valid(layout,6);
});
test('native compact Calendar shrink closes the completely empty row below it',()=>{
 const layout=compactEdits();
 assert.equal(find(layout,'mail').column,4);assert.equal(find(layout,'mail').row,0);
 assert.equal(find(layout,'calendar').size,'small');assert.equal(find(layout,'photos').row,5);
 assert.equal(find(layout,'kidcorner').row,4);valid(layout,6);
});
test('native compact wide growth finds horizontal room before pushing the next wide row down',()=>{
 const layout=resizeTile(compactEdits(),'calendar','wide',undefined,6);
 assert.equal(find(layout,'kidcorner').column,4);assert.equal(find(layout,'kidcorner').row,4);
 assert.equal(find(layout,'calendar').column,0);assert.equal(find(layout,'calendar').row,4);
 assert.equal(find(layout,'photos').row,6);valid(layout,6);
});
test('moving the compact wide Calendar right relocates Kid’s Corner into the nearest available cell',()=>{
 const wide=resizeTile(compactEdits(),'calendar','wide',undefined,6),next=reorderTile(wide,'calendar',2,4,6);
 assert.equal(find(next,'calendar').column,2);assert.equal(find(next,'calendar').row,4);
 assert.equal(find(next,'kidcorner').column,1);assert.equal(find(next,'kidcorner').row,4);
 assert.equal(find(next,'photos').row,6);valid(next,6);
});
test('turning density off preserves valid anchors, closes empty rows and appends overflow tiles in order',()=>{
 const compact=reorderTile(resizeTile(compactEdits(),'calendar','wide',undefined,6),'calendar',2,4,6),normal=fitStartColumns(compact,4);
 assert.deepEqual(normal.map(tile=>tile.id),compact.map(tile=>tile.id));
 for(const[id,column,row]of [['kidcorner',1,4],['photos',0,5],['mail',0,7],['calendar',0,8]]){
  assert.equal(find(normal,id).column,column,id);assert.equal(find(normal,id).row,row,id);
 }
 assert.equal(find(normal,'phone').row,0);valid(normal,4);
});
