export async function installCalendarClock(page){
 // Own only requestAnimationFrame and its time source, without a production
 // inspection hook. Mouse contacts still run the actual click/Back handlers.
 await page.evaluate(()=>{
  let time=performance.now(),start=time,id=0;const pending=new Map();
  performance.now=()=>time;
  window.requestAnimationFrame=callback=>{pending.set(++id,callback);return id};
  window.cancelAnimationFrame=key=>pending.delete(key);
  window.calendarClock={begin(){start=time},advance(ms){time=start+ms;const work=[...pending.values()];pending.clear();for(const callback of work)callback(time)},pending:()=>pending.size};
 });
}
export async function contact(page,locator){
 const box=await locator.boundingBox();await page.evaluate(()=>window.calendarClock.begin());
 await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
}
export const advance=(page,ms)=>page.evaluate(ms=>window.calendarClock.advance(ms),ms);
