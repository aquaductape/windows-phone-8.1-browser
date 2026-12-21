// Native Start, 0b1b7d… first pull and 54e4f6… settled vertical drags.
// Original WGC samples592–618, relative to the first presented return.
// Host input dispatch precedes that return by~56ms; guest receipt is unobserved.
const startScrollReturn=[[0,1],[13.89,.893443],[27.8,.754098],[41.71,.606557],[55.58,.483607],[69.48,.393443],[111.15,.311475],[125.04,.245902],[138.93,.180328],[152.81,.114754],[166.7,.065574],[180.6,.016393],[194.48,0]];
export function startScrollTail(ms){
 if(ms<=0)return 1;
 for(let i=1;i<startScrollReturn.length;i++){
  const [end,value]=startScrollReturn[i],[start,previous]=startScrollReturn[i-1];
  if(ms<=end)return previous+(value-previous)*(ms-start)/(end-start);
 }
 return 0;
}
// Phone/Calendar top edges fit one affine plane: native cap translation126px,
// y-scale.92793 (the first tile moves122px because it is already56px down).
export const startSpringScale=(offset,width)=>1-Math.min(.2,Math.abs(offset)/(width*175/48));
