import {createSignal,createMemo} from 'solid-js';
import {createStartLayout,fitStartColumns} from './start-layout.js';

// Native theme's "Show more Tiles" keeps anchors and changes the cell pitch.
const [model,setModel]=createSignal({compact:false,density:0,layout:createStartLayout()});
export const moreTiles=createMemo(()=>model().compact),startLayout=createMemo(()=>model().layout),startDensityRevision=createMemo(()=>model().density);
// Density and its editable anchors commit together. An effect relay would let
// readers paint the new pitch against the previous, overflowing layout first.
export const setMoreTiles=value=>setModel(previous=>{
 const compact=!!(typeof value==='function'?value(previous.compact):value);
 return compact===previous.compact?previous:{compact,density:previous.density+1,layout:compact?previous.layout:fitStartColumns(previous.layout,4)};
});
export const setStartLayout=value=>setModel(previous=>{
 const layout=typeof value==='function'?value(previous.layout):value;
 return layout===previous.layout?previous:{...previous,layout};
});
export const startMetrics=compact=>compact?{columns:6,step:78,gap:12,padding:12}:{columns:4,step:111,gap:12,padding:24};
