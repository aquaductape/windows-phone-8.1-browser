// After a quick swipe Chrome can swallow the next tap as one that stops a fling: pointerdown and pointerup arrive, the
// click never does. Send it. A tap that stops a list still in motion is meant to be swallowed.
export function recoverLostTaps(scope=window){
  let press,lost,scrolled=-Infinity;
  const on=(type,run)=>scope.addEventListener(type,run,true);
  on('scroll',event=>{scrolled=event.timeStamp});
  on('pointerdown',event=>{lost=null;press=event.pointerType==='touch'&&event.isPrimary&&event.timeStamp-scrolled>150&&event});
  on('click',()=>{lost=null});
  on('pointerup',event=>{
    const from=press,button=from&&from.target.closest('button');press=null;
    if(!button||event.timeStamp-from.timeStamp>450||Math.hypot(event.clientX-from.clientX,event.clientY-from.clientY)>10)return;
    lost=from;setTimeout(()=>{if(lost===from)button.click()},60);
  });
}
