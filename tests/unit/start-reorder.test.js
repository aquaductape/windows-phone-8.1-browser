import test from 'node:test';
import assert from 'node:assert/strict';
import {createStartLayout,tileRect,overlaps} from '../../src/start-layout.js';
import {reorderTile} from '../../src/start-reorder.js';

function valid(layout){for(const tile of layout){const a=tileRect(tile);assert.ok(a.x>=0&&a.x+a.width<=4&&a.y>=0);for(const other of layout)if(other!==tile)assert.equal(overlaps(a,tileRect(other)),false)}}
test('native left-column hover fills Phone’s hole with People and Calendar without shifting the other column',()=>{
 const original=createStartLayout(),next=reorderTile(original,'phone',0,4);
 assert.equal(next.find(tile=>tile.id==='people').row,0);
 assert.equal(next.find(tile=>tile.id==='calendar').row,2);
 assert.equal(next.find(tile=>tile.id==='phone').row,4);
 for(const tile of original.filter(tile=>tile.column===2||tile.column===3))assert.deepEqual(next.find(other=>other.id===tile.id),tile);
 valid(next);assert.equal(original[0].row,0);
});
test('native right-top hover transfers the four small app tiles into the lifted left block',()=>{
 const original=createStartLayout(),next=reorderTile(original,'phone',2,0);
 for(const id of ['messages','browser','mail','store'])assert.equal(next.find(tile=>tile.id===id).column,original.find(tile=>tile.id===id).column-2);
 assert.equal(next.find(tile=>tile.id==='people').row,2);
 valid(next);
});
test('reversing a hover recomputes from its immutable lift snapshot instead of accumulating displacement',()=>{
 const original=createStartLayout();
 for(let row=0;row<10;row++)for(let column=0;column<5;column++)valid(reorderTile(original,'phone',column,row));
 assert.equal(reorderTile(original,'phone',0,0),original);
});
