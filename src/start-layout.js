// Native Start uses four 99px cells with 12px gutters at WVGA. Resizing keeps
// existing anchors: in the emulator Phone→small leaves its other three cells empty.
export const tileSizes={small:[1,1],medium:[2,2],wide:[4,2]};
const defaults=[
 ['phone','medium',0,0],['messages','small',2,0],['browser','small',3,0],
 ['mail','small',2,1],['store','small',3,1],['people','medium',0,2],
 ['music','small',2,2],['games','small',3,2],['office','small',2,3],
 ['onenote','small',3,3],['calendar','medium',0,4],['kidcorner','medium',2,4],
 ['photos','wide',0,6]
];
export const createStartLayout=()=>defaults.map(([id,size,column,row])=>({id,size,column,row}));
export const tileRect=tile=>({x:tile.column,y:tile.row,width:tileSizes[tile.size][0],height:tileSizes[tile.size][1]});
export const overlaps=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
function collapseStartRows(layout){
 const bottom=layout.reduce((end,tile)=>Math.max(end,tile.row+tileSizes[tile.size][1]),0),empty=[];
 for(let row=0;row<bottom;row++)if(!layout.some(tile=>tile.row<=row&&tile.row+tileSizes[tile.size][1]>row))empty.push(row);
 return empty.length?layout.map(tile=>({...tile,row:tile.row-empty.filter(row=>row<tile.row).length})):layout;
}

// Only tiles intersecting the moved/grown tile move. Existing gaps and unrelated
// columns survive; cascading down prevents a resize from covering another tile.
export function placeTile(layout,id,column,row,size,columns=4){
 const old=layout.find(tile=>tile.id===id);
 if(!old)return layout;
 const next=layout.map(tile=>({...tile})),active=next.find(tile=>tile.id===id);
 active.size=size||active.size;
 active.column=Math.max(0,Math.min(columns-tileSizes[active.size][0],Math.round(column)));
 active.row=Math.max(0,Math.round(row));
 // The captured Phone small→wide transition inserts a complete two-row band.
 // Messaging and all rows below move down together, including the other column.
 if(columns===4&&active.size==='wide'&&old.size!=='wide'&&next.some(tile=>tile!==active&&overlaps(tileRect(active),tileRect(tile)))){
  for(const tile of next)if(tile!==active&&tile.row+tileSizes[tile.size][1]>active.row)tile.row+=2;
  return next;
 }
 const pending=[active];
 while(pending.length){
  const blocker=pending.shift(),box=tileRect(blocker);
  for(const tile of next){
   if(tile===blocker||tile===active||!overlaps(box,tileRect(tile)))continue;
   if(columns===6){
    const width=tileSizes[tile.size][0],candidates=Array.from({length:columns-width+1},(_,column)=>column).sort((a,b)=>Math.abs(a-tile.column)-Math.abs(b-tile.column));
    const column=candidates.find(column=>!next.some(other=>other!==tile&&overlaps(tileRect({...tile,column}),tileRect(other))));
    if(column!==undefined){tile.column=column;continue;}
   }
   tile.row=box.y+box.height;pending.push(tile);
  }
 }
 return next;
}
export function resizeTile(layout,id,size,baseline,columns=4){
 const tile=layout.find(tile=>tile.id===id);
 if(!tile)return layout;
 // Continuous resize can undo its temporary inserted band. Once editing ends,
 // those anchors are saved: reopening a wide tile retains that existing gap.
 if(tile.size==='wide'&&size!=='wide'&&baseline){
  const restored=layout.map(item=>item.id===id?{...tile,size}:baseline.find(previous=>previous.id===item.id)||item);
  const active=restored.find(item=>item.id===id);
  if(!restored.some(item=>item!==active&&overlaps(tileRect(active),tileRect(item))))return collapseStartRows(restored);
 }
 return collapseStartRows(placeTile(layout,id,tile.column,tile.row,size,columns));
}
export function fitStartColumns(layout,columns){
 const fits=tile=>tile.column+tileSizes[tile.size][0]<=columns,kept=layout.filter(fits),overflow=layout.filter(tile=>!fits(tile));
 if(!overflow.length)return layout;
 const next=collapseStartRows(kept).map(tile=>({...tile}));
 for(const tile of overflow){
  const row=next.reduce((end,item)=>Math.max(end,item.row+tileSizes[item.size][1]),0);
  next.push({...tile,column:0,row});
 }
 // Keep DOM identity/order independent of the spatial overflow queue.
 return layout.map(tile=>next.find(item=>item.id===tile.id));
}
export function unpinTile(layout,id){
 const next=layout.filter(tile=>tile.id!==id),top=next.reduce((first,tile)=>Math.min(first,tile.row),Infinity);
 // Native removes a completely empty leading band; a gap in only one column
 // remains. This restores the two rows inserted by the captured wide Phone.
 return top>0&&Number.isFinite(top)?next.map(tile=>({...tile,row:tile.row-top})):next;
}
export function pinTile(layout,id,size='medium'){
 if(layout.some(tile=>tile.id===id))return layout;
 const row=layout.reduce((bottom,tile)=>Math.max(bottom,tile.row+tileSizes[tile.size][1]),0);
 return [...layout,{id,size,column:0,row}];
}
