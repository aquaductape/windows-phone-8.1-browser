/** Development precondition only: settle actual active-app geometry before
 * recording a reconstructed suspension. No assumed native animation duration.
 */
export async function waitForAppRest(page){
 await page.locator('.route-session[data-active="true"] .page').waitFor({state:'visible'});
 return page.evaluate(async()=>{
  const started=performance.now();let previous,stable=0,samples=0;
  while(performance.now()-started<5000){
   await new Promise(resolve=>requestAnimationFrame(resolve));
   const root=document.querySelector('.route-session[data-active="true"] .page');
   if(!root)throw new Error('Active app disappeared while preparing replay');
   const running=root.getAnimations({subtree:true}).filter(animation=>animation.playState==='running');
   const active=running.some(animation=>Number.isFinite(Number(animation.effect?.getComputedTiming().endTime)));
   // Loading dots can intentionally run forever. Their leaf poses do not make
   // the whole app's entry unfinished; still check every surrounding container.
   const continuous=running.filter(animation=>!Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))).map(animation=>animation.effect?.target).filter(Boolean);
   const geometry=[root,...root.querySelectorAll('*')].filter(el=>el===root||!continuous.some(target=>target===el||target.contains(el))).map(el=>{
    const rect=el.getBoundingClientRect(),style=getComputedStyle(el);
    return[rect.x,rect.y,rect.width,rect.height,style.transform,style.translate,style.scale,style.opacity];
   });
   const snapshot=JSON.stringify(geometry);
   stable=!active&&snapshot===previous?stable+1:0;previous=snapshot;samples++;
   if(stable>=4)return{sampledAnimationFrames:samples,stableAnimationFrames:stable,page:root.className,ignoredContinuousAnimations:continuous.length};
  }
  throw new Error('Active app did not reach stable geometry within5s');
 });
}
