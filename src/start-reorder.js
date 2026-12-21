import {tileRect,overlaps,placeTile} from './start-layout.js';

// During a same-column insertion the intervening tiles fill the lifted hole.
// Across an equal-height row, a destination block transfers into that hole.
// These are the two visible hover arrangements in0b1b7d… frames4450/4750.
export function reorderTile(layout,id,column,row,columns=4){
 const old=layout.find(tile=>tile.id===id);if(!old)return layout;
 const active=placeTile([old],id,column,row,undefined,columns)[0];
 if(active.column===old.column&&active.row===old.row)return layout;
 const next=layout.map(tile=>({...tile})),held=next.find(tile=>tile.id===id),from=tileRect(old),to=tileRect(active);
 Object.assign(held,active);
 if(active.column===old.column){
  const down=active.row>old.row;
  for(const tile of next){
   if(tile===held)continue;
   const box=tileRect(tile);
   if(box.x<from.x||box.x+box.width>from.x+from.width)continue;
   if(down&&box.y>=from.y+from.height&&box.y<to.y+to.height)tile.row-=from.height;
   else if(!down&&box.y>=to.y&&box.y<from.y)tile.row+=from.height;
  }
 }else if(active.row===old.row){
  const displaced=next.filter(tile=>tile!==held&&overlaps(to,tileRect(tile)));
  if(displaced.some(tile=>{const box=tileRect(tile);return box.x<to.x||box.x+box.width>to.x+to.width||box.y<to.y||box.y+box.height>to.y+to.height}))return placeTile(layout,id,column,row,undefined,columns);
  for(const tile of displaced){tile.column+=from.x-to.x;tile.row+=from.y-to.y}
 }else return placeTile(layout,id,column,row,undefined,columns);
 // A captured block transfer is only valid if every resulting rectangle fits.
 // Other arrangements retain the collision-safe anchored insertion policy.
 if(next.some((tile,i)=>next.slice(i+1).some(other=>overlaps(tileRect(tile),tileRect(other)))))return placeTile(layout,id,column,row,undefined,columns);
 return next;
}
