// Executed only by the development replay runner, never bundled into the demo.
export function readDomSummary() {
 const visible=el=>{
  if(!el||!el.getClientRects().length||el.closest('[hidden]'))return false;
  const box=el.getBoundingClientRect(),style=getComputedStyle(el);
  return box.width>0&&box.height>0&&style.visibility!=='hidden'&&style.display!=='none';
 };
 const rect=el=>{const b=el.getBoundingClientRect();return{x:b.x,y:b.y,width:b.width,height:b.height}};
 const summary=el=>{
  const style=getComputedStyle(el);
  return{tag:el.tagName,classes:el.className,route:el.dataset.route,
   label:el.getAttribute('aria-label'),inert:el.inert,hidden:el.hidden,ariaHidden:el.getAttribute('aria-hidden'),rect:rect(el),
   transform:style.transform,translate:style.translate,scale:style.scale,transformOrigin:style.transformOrigin,opacity:style.opacity,
   scrollTop:el.scrollTop,scrollLeft:el.scrollLeft};
 };
 const nodes=selector=>Array.from(document.querySelectorAll(selector)).filter(visible).map(summary);
 return{
  performanceNow:performance.now(),timeOrigin:performance.timeOrigin,
  routes:nodes('.route-session[data-active="true"]'),home:nodes('.home-session'),
  panes:nodes('.home-pane'),track:nodes('.home-track'),
  pages:nodes('.page'),
  preferences:{background:document.querySelector('.phone')?.dataset.theme,accent:getComputedStyle(document.querySelector('.phone')).getPropertyValue('--accent').trim(),moreTiles:document.querySelector('.native-start')?.dataset.moreTiles},
  settingsScroll:nodes('.native-settings-scroll'),
  switches:Array.from(document.querySelectorAll('.native-settings [role="switch"]')).filter(visible).map(el=>({...summary(el),checked:el.getAttribute('aria-checked')})),
  appTiles:nodes('.native-app-tile'),
  styledNodes:nodes('[style*="transform"],[style*="translate"],[data-list-item]'),
  animations:document.getAnimations().filter(animation=>visible(animation.effect?.target)).map(animation=>({
   target:animation.effect.target.className,playState:animation.playState,currentTime:animation.currentTime,
   timing:animation.effect.getComputedTiming(),rect:rect(animation.effect.target)})),
  editing:Array.from(document.querySelectorAll('.native-start')).filter(visible).map(el=>({editing:el.dataset.editing,dragging:el.dataset.dragging})),
  tiles:Array.from(document.querySelectorAll('.native-start-tile')).filter(visible).map(el=>({label:el.getAttribute('aria-label'),selected:el.getAttribute('aria-pressed'),rect:rect(el)})),
  overlays:nodes('[role="dialog"],[role="alertdialog"],.task-switcher,.native-task-switcher,.native-action-center,.keyboard-space'),
  taskStage:nodes('.task-stage,.task-track'),
  taskCards:Array.from(document.querySelectorAll('.task-card')).filter(visible).map(el=>({
   task:el.dataset.task,selected:el.dataset.selected,caption:el.querySelector('.task-caption')?.textContent.trim(),
   returnButton:el.querySelector('.task-preview')?.getAttribute('aria-label'),
   closeButton:el.querySelector('.task-close')?.getAttribute('aria-label'),rect:rect(el)})),
  headings:Array.from(document.querySelectorAll('h1,h2,[data-list-header]')).filter(visible).map(el=>el.textContent.trim()).filter(Boolean),
  inputs:Array.from(document.querySelectorAll('input,textarea')).filter(visible).map(el=>({label:el.getAttribute('aria-label'),placeholder:el.placeholder,value:el.value,focused:el===document.activeElement,selectionStart:el.selectionStart,selectionEnd:el.selectionEnd})),
  focus:document.activeElement?.getAttribute('aria-label')||document.activeElement?.tagName,
  selectedText:window.getSelection()?.toString(),canvasCount:document.querySelectorAll('canvas').length
 };
}
