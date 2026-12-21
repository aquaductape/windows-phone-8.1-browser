// A54 step4 reaches y20 at x37 and scrolls vertically; step5 reaches x40
// before y20 and pans horizontally.40 is an inferred horizontal claim within
// those observed bounds; it is consumed so claiming never jumps the surface.
export const homePanSlop=(width,appList=false)=>(appList?56:40)*width/480;
export function homePanAxis(dx,dy,width,appList=false){
 // The App List scrolls after 21px vertically, including diagonals that
 // travelled farther horizontally (0696c7dd, steps31–38).
 if(appList){
  if(Math.abs(dy)>=21*width/480)return 'vertical';
  return Math.abs(dx)>=homePanSlop(width,true)?'horizontal':null;
 }
 const x=Math.abs(dx)/homePanSlop(width),y=Math.abs(dy)/(20*width/480);
 return y>=1&&y>=x?'vertical':x>=1?'horizontal':null;
}
