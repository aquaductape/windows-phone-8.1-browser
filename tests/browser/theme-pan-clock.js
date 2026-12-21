// Test-only rAF ownership. Every original CDP contact still reaches the actual
// pointer handlers; frames can subsequently be sampled on the source PTS axis.
export async function installThemePanClock(page){
 await page.evaluate(()=>{
  let time=performance.now(),down,up,id=0;const work=new Map();
  performance.now=()=>time;
  requestAnimationFrame=fn=>{work.set(++id,fn);return id};cancelAnimationFrame=key=>work.delete(key);
  window.addEventListener('pointerdown',event=>{down=event.timeStamp;time=Math.min(time,down)},true);
  window.addEventListener('pointerup',event=>{up=event.timeStamp},true);
  window.themePanClock={advance(ms,afterUp=false){const target=(afterUp?up:down)+ms;while(time<target){time=Math.min(target,time+4);const pending=[...work.values()];work.clear();for(const fn of pending)fn(time)}},pending:()=>work.size};
 });
}
export const advanceThemePan=(page,ms,afterUp=false)=>page.evaluate(({ms,afterUp})=>window.themePanClock.advance(ms,afterUp),{ms,afterUp});
