// Scroll parents can retarget pointer events after capture. Watch a pending
// press before bubbling so holding and scrolling never compete.
export function holdPointer({delay=1000,tolerance=8,releaseDelay,onHold,onCancel,blockMove,scope=window,clock=globalThis}){
 let timer,press;
 function clear(){clock.clearTimeout(timer);timer=undefined;press=null}
 function recognize(active){if(press!==active)return;clear();onHold(active.value,active.event)}
 function cancel(event){if(press&&event.pointerId===press.id){const value=press.value;clear();onCancel?.(value,event)}}
 function move(event){if(press&&event.pointerId===press.id&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>tolerance)cancel(event)}
 function up(event){move(event);if(press&&event.pointerId===press.id){const duration=event.timeStamp-press.event.timeStamp;if(press.event.timeStamp>=0&&Number.isFinite(duration)&&duration>=(releaseDelay?.(press.value,event)??delay))recognize(press);else cancel(event)}}
 function blur(){if(press)cancel({pointerId:press.id})}
 function touchMove(event){if(blockMove?.()&&event.cancelable)event.preventDefault()}
 scope.addEventListener('pointermove',move,true);scope.addEventListener('pointerup',up,true);scope.addEventListener('pointercancel',cancel,true);
 scope.addEventListener('blur',blur);
 if(blockMove)scope.addEventListener('touchmove',touchMove,{capture:true,passive:false});
 return {begin(event,value){if(event.button)return;clear();const active=press={id:event.pointerId,x:event.clientX,y:event.clientY,value,event},elapsed=clock.performance?.now()-event.timeStamp;timer=clock.setTimeout(()=>recognize(active),Math.max(0,delay-(Number.isFinite(elapsed)&&event.timeStamp>=0?Math.max(0,elapsed):0)))},clear,dispose(){clear();scope.removeEventListener('pointermove',move,true);scope.removeEventListener('pointerup',up,true);scope.removeEventListener('pointercancel',cancel,true);scope.removeEventListener('blur',blur);scope.removeEventListener('touchmove',touchMove,true)}};
}
