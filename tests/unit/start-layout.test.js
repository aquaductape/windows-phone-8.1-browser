import test from 'node:test';
import assert from 'node:assert/strict';
import {createStartLayout,tileRect,overlaps,resizeTile,placeTile,unpinTile,pinTile} from '../../src/start-layout.js';

function assertUsable(layout){
 assert.equal(new Set(layout.map(tile=>tile.id)).size,layout.length);
 for(const tile of layout){
  const box=tileRect(tile);
  assert.ok(box.x>=0&&box.x+box.width<=4&&box.y>=0);
  for(const other of layout)if(other!==tile)assert.equal(overlaps(box,tileRect(other)),false,`${tile.id} covers ${other.id}`);
 }
}
test('default anchors reproduce the native 480px Start reference',()=>{
 const layout=createStartLayout();
 assert.deepEqual(layout.map(tile=>[tile.id,24+tile.column*111,56+tile.row*111,tileRect(tile).width*111-12,tileRect(tile).height*111-12]),[
  ['phone',24,56,210,210],['messages',246,56,99,99],['browser',357,56,99,99],
  ['mail',246,167,99,99],['store',357,167,99,99],['people',24,278,210,210],
  ['music',246,278,99,99],['games',357,278,99,99],['office',246,389,99,99],
  ['onenote',357,389,99,99],['calendar',24,500,210,210],['kidcorner',246,500,210,210],['photos',24,722,432,210]
 ]);
 assertUsable(layout);
});
test('native Phone medium→small leaves a hole and retains every other anchor',()=>{
 const before=createStartLayout(),after=resizeTile(before,'phone','small');
 assert.deepEqual(tileRect(after[0]),{x:0,y:0,width:1,height:1});
 assert.deepEqual(after.slice(1),before.slice(1));
 assert.equal(before[0].size,'medium');
 assertUsable(after);
});
test('native growth to a wide tile inserts two complete rows',()=>{
 const before=resizeTile(createStartLayout(),'phone','small'),after=resizeTile(before,'phone','wide');
 assert.equal(after.find(tile=>tile.id==='phone').column,0);
 assert.equal(after.find(tile=>tile.id==='phone').size,'wide');
 for(const tile of before)if(tile.id!=='phone')assert.equal(after.find(item=>item.id===tile.id).row,tile.row+2);
 assertUsable(after);
});
test('native wide→medium shrink preserves the inserted band and its empty anchors',()=>{
 const wide=resizeTile(resizeTile(createStartLayout(),'phone','small'),'phone','wide'),medium=resizeTile(wide,'phone','medium');
 assert.deepEqual(tileRect(medium[0]),{x:0,y:0,width:2,height:2});
 assert.deepEqual(medium.slice(1),wide.slice(1));
 assert.equal(medium.find(tile=>tile.id==='messages').row,2);
 assert.equal(medium.find(tile=>tile.id==='people').row,4);
 assertUsable(medium);
});
test('repeated drag and resize operations stay inside the grid and preserve identities',()=>{
 let layout=createStartLayout();
 for(const tile of createStartLayout())for(const size of ['small','medium','wide']){
  layout=placeTile(layout,tile.id,7,-3,size);assertUsable(layout);
 }
 assert.equal(layout.length,13);
});
test('unpinning preserves unrelated anchors and repinning appends once',()=>{
 const original=createStartLayout(),removed=unpinTile(original,'phone');
 assert.deepEqual(removed,original.slice(1));
 const pinned=pinTile(removed,'phone');assert.equal(pinned.length,13);
 assert.equal(pinned.at(-1).row,8);
 assert.equal(pinTile(pinned,'phone'),pinned);
 assertUsable(pinned);
});
test('native unpin collapses an entirely empty leading band without filling column holes',()=>{
 const initial=createStartLayout(),grown=resizeTile(resizeTile(initial,'phone','small'),'phone','wide');
 const medium=resizeTile(grown,'phone','medium'),removed=unpinTile(medium,'phone');
 assert.deepEqual(removed,initial.slice(1));
 assert.equal(removed.find(tile=>tile.id==='messages').row,0);
 assert.equal(removed.find(tile=>tile.id==='people').row,2);
 assert.deepEqual(unpinTile([initial[0]],'phone'),[]);
 assertUsable(removed);
});
