// DA739… frames590–634. Native Calendar y274→500, no local cadence gaps.
// Host release precedes the first retained return pose by74.8233ms; guest
// delivery and routing latency cannot be separated from this observed delay.
export const topDelay=74.8233;
export const topReturn=[[0,1],[13.8844,1],[20.8157,.924779],[34.7262,.845133],[69.4294,.69469],[104.1662,.539823],[111.1005,.464602],[124.9914,.389381],[138.9076,.314159],[152.79,.314159],[166.6618,.238938],[173.616,.181416],[194.4493,.132743],[208.367,.097345],[222.2552,.070796],[236.1384,.048673],[250.0327,.030973],[263.9262,.017699],[277.8045,.004425],[291.6933,.004425],[305.574,0]];
export function startTopTail(ms){
 if(ms<=0)return 1;
 for(let i=1;i<topReturn.length;i++)if(ms<=topReturn[i][0]){const[a,b]=topReturn[i-1],[c,d]=topReturn[i];return b+(d-b)*(ms-a)/(c-a)}
 return 0;
}
export function playStartTop(scroller,clock=globalThis){
 const from=scroller.scrollTop,reduced=clock.matchMedia('(prefers-reduced-motion: reduce)'),began=clock.performance.now();
 let frame,alive=true;
 function unbind(){scroller.removeEventListener('pointerdown',cancel,true);scroller.removeEventListener('wheel',cancel,true)}
 function cancel(){alive=false;clock.cancelAnimationFrame(frame);unbind()}
 function tick(now){
  if(!alive)return;
  if(scroller.isConnected===false){cancel();return}
  const left=reduced.matches?0:startTopTail(now-began-topDelay);scroller.scrollTop=from*left;
  if(left)frame=clock.requestAnimationFrame(tick);else{alive=false;unbind()}
 }
 if(reduced.matches||!from){scroller.scrollTop=0;alive=false}else{scroller.addEventListener('pointerdown',cancel,true);scroller.addEventListener('wheel',cancel,{capture:true,passive:true});frame=clock.requestAnimationFrame(tick)}
 return {cancel};
}
