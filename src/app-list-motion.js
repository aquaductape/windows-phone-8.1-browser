import {jumpEntry,jumpExit} from './app-list-motion-data.js';

function matrix(q,scale){
 const p=[];for(let i=0;i<8;i+=2)p.push([q[i]*scale,q[i+1]*scale]);
 const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=p;
 const dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3;
 const det=dx1*dy2-dx2*dy1;
 const g=Math.abs(det)>1e-8?(dx3*dy2-dx2*dy3)/det:0,h=Math.abs(det)>1e-8?(dx1*dy3-dx3*dy1)/det:0,w=99*scale;
 return `matrix3d(${[(x1-x0+g*x1)/w,(y1-y0+g*y1)/w,0,g/w,(x3-x0+h*x3)/w,(y3-y0+h*y3)/w,0,h/w,0,0,1,0,x0,y0,0,1].join(',')})`;
}
export function playJumpGrid(grid,phase,frame){
 const entry=phase==='entry',first=entry?307:356,tracks=entry?jumpEntry:jumpExit,last=tracks[0].length-1;
 const scale=grid.closest('.phone').clientWidth/480,animations=[];
 [...grid.children].forEach((el,i)=>{
  const a=el.animate(tracks[i].map(([opacity,...corners])=>({opacity,transform:matrix(corners,scale)})),{duration:last*1000/30,fill:'both',easing:'linear'});
  if(frame!==undefined){a.pause();a.currentTime=Math.max(0,Math.min(last,frame-first))*1000/30}
  animations.push(a);
 });
 const cancel=()=>animations.forEach(a=>a.cancel());cancel.finished=Promise.all(animations.map(a=>a.finished.catch(()=>{})));return cancel;
}
// Tray layers are sampled independently: the signal lingers after the clock.
const entry={
 signal:[[0,1,0],[19,1,0],[20,1,-1],[21,1,-3],[22,1,-6],[23,1,-9],[24,1,-20],[25,1,-34]],
 battery:[[0,1,0],[2,.76,1.65],[3,.65,2.45],[4,.7,1.1],[5,.76,.7],[6,.88,-3.15],[7,1,-7],[8,1,-14],[9,1,-34]],
 time:[[0,1,0],[2,.79,1.1],[3,.64,2.6],[4,.71,.9],[5,.79,-.9],[6,1,-7],[7,1,-11],[8,1,-19],[9,1,-34]]
};
const exit={
 signal:[[0,1,-34],[7,1,-34],[8,1,-12],[9,1,-4],[10,1,8],[11,1,3],[12,1,0],[22,1,0]],
 battery:[[0,1,-34],[14,1,-34],[15,1,-22],[16,1,-11],[17,1,8],[18,1,3],[19,1,1],[20,1,0],[22,1,0]],
 time:[[0,1,-34],[15,1,-34],[16,1,-23],[17,1,-4],[18,1,8],[19,1,3],[20,1,0],[22,1,0]]
};
export function playJumpTray(tray,phase,frame){
 const first=phase==='entry'?307:356,tracks=phase==='entry'?entry:exit,last=phase==='entry'?25:22,scale=tray.closest('.phone').clientWidth/480,animations=[];
 for(const [name,rows]of Object.entries(tracks)){
  const el=tray.querySelector(`[data-tray="${name}"]`);
  const held=rows.at(-1)[0]<last?[...rows,[last,...rows.at(-1).slice(1)]]:rows;
  const a=el.animate(held.map(([f,s,y])=>({offset:f/last,transform:`matrix(1,0,0,${s},0,${y*scale})`})),{duration:last*1000/30,fill:'both',easing:'linear'});
  if(frame!==undefined){a.pause();a.currentTime=Math.max(0,Math.min(last,frame-first))*1000/30}animations.push(a);
 }
 return()=>animations.forEach(a=>a.cancel());
}
