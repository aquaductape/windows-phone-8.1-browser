import {createEffect,createMemo,createSignal,For,onSettled,Show,untrack} from 'solid-js';
import {photoOffset,photoMode} from './photo-tile-preferences.js';
import {tileSizes,resizeTile,unpinTile,pinTile} from './start-layout.js';
import {captureStartEdit,captureStartLayout,playStartEdit,playStartEditExit,playStartResize,playStartUnpin,playStartDrop,playStartReflow} from './start-edit-motion.js';
import {holdPointer} from './hold-pointer.js';
import {tileContact} from './tile-contact.js';
import {playStartIdle} from './start-idle.js';
import {reorderTile} from './start-reorder.js';
import {moreTiles,startMetrics,startDensityRevision,startLayout as layout,setStartLayout as setLayout} from './start-density.js';
import {today} from './demo-date.js';
import {apps,nativeApps} from './data.js';
import {playStartTop} from './start-top-motion.js';
import {createStartPresentation,startHoldDelay,startPresentationLead,startResizeLead} from './start-presentation.js';
import {playStartOutsideExit} from './start-outside-motion.js';
import {ownEditOrigins} from './edit-origins.js';
import {playStartSelection,selectionHide,selectionShow} from './start-selection-motion.js';
import {playStartArrowExit} from './start-arrow-motion.js';
import {prefersReducedMotion} from './motion-math.js';
import {watchLiveTiles} from './live-tile-idle.js';
import {startBackground,photoShift} from './start-background.js';
import './start.css';

// Layout survives app navigation; edit/drag state belongs to this surface.
const fixedSizes={browser:['small','medium'],onenote:['small','medium'],kidcorner:['small','medium']};
const sizesFor=id=>fixedSizes[id]||['small','wide','medium'];
const originals={phone:[52,126],messages:[39,69],browser:[45,69],mail:[37,65],store:[40,66],music:[99,99],games:[99,99],office:[99,99],onenote:[99,99],kidcorner:[84,126]};
const variants={
 'phone-small':[26,69],'browser-medium':[83,126],'messages-medium':[77,126],
 'mail-medium':[82,126],'store-medium':[76,117],'games-medium':[82,126],
 'office-medium':[210,210],'office-wide':[432,210],'onenote-medium':[210,210],
 'music-medium':[210,210],'music-wide':[432,210],
 'people-small':[99,99],'photos-small':[99,99],'kidcorner-small':[47,68]
};
const glyph=(name,width,height,fixed=false)=><img class="native-start-asset" src={`/native/start-${name}.svg`} style={{width:fixed?`${width/4.8}cqw`:`calc(${width/4.8}cqw * var(--start-glyph,1))`,height:fixed?`${height/4.8}cqw`:`calc(${height/4.8}cqw * var(--start-glyph,1))`}} width={width} height={height} alt="" draggable="false"/>;
// The extracted slide sequence includes repeated photographs in slots 5, 6 and 8.
const photoSlides=[0,1,2,3,4,1,3,7,2];
function photoSource(index){const id=photoSlides[(index+photoOffset())%photoSlides.length];return id?`/native/start-photo-${id}.jpg`:'/native/start-photo.jpg'}
// Each People cell flips on its own schedule, replayed from native recording 2d5b9dd6 in start.css
// (cell n is :nth-child(9n+k); the wide tile's second nine run half a loop apart). The label stays on the stationary face.
const peopleCell=()=><i/>;
// --x/--y: the tile's offset from the display corner at scroll 0 (56 px of padding above the grid). The Start background photo is one
// display-sized layer that start.css shows through each accent tile at that offset.
const position=(tile,{step,gap,padding})=>({left:`${tile.column*step/4.8}cqw`,top:`${tile.row*step/4.8}cqw`,width:`${(tileSizes[tile.size][0]*step-gap)/4.8}cqw`,height:`${(tileSizes[tile.size][1]*step-gap)/4.8}cqw`,'--x':`${(padding+tile.column*step)/4.8}cqw`,'--y':`${(56+tile.row*step)/4.8}cqw`});

export default function Start(props){
 const [editor,setEditor]=createSignal({density:untrack(startDensityRevision),selected:null,active:false,presented:false,dragging:false,controls:true});
 const value=key=>createMemo(()=>editor().density===startDensityRevision()?editor()[key]:key==='selected'?null:false);
 const selected=value('selected'),editMode=value('active'),presented=value('presented'),dragging=value('dragging'),controls=value('controls');
 const setDragging=dragging=>setEditor(previous=>({...previous,dragging}));
 const presentation=createStartPresentation(),actionPresentation=createStartPresentation(),selectionPresentation=createStartPresentation();
 let pendingResize,selectionRevision=0;
 const ids=createMemo(()=>layout().map(tile=>tile.id));
 const metrics=createMemo(()=>startMetrics(moreTiles()));
 const rows=createMemo(()=>layout().reduce((bottom,tile)=>Math.max(bottom,tile.row+tileSizes[tile.size][1]),0));
 let root,grid,gesture,hold,press,suppressUntil=0,animation,dragElement,scrollFrame,reflowTimer,scroller,resizeBaseline,topMotion,idle=()=>{},origins=()=>{},idleTimer,idleStarted=0,previousDensity=untrack(startDensityRevision);
 const scale=()=>root.closest('.phone').clientWidth/480;
 const title=id=>apps[id]||id;
 function clearHold(){hold?.clear()}
 function cancelResize(){actionPresentation.cancel();pendingResize=undefined}
 function cancelSelection(write=true){selectionRevision++;selectionPresentation.cancel();if(animation?.kind==='selection')stopAnimation();if(write)setEditor(previous=>previous.controls?previous:{...previous,controls:true})}
 function stopTop(){topMotion?.cancel();topMotion=undefined}
 function scrollToTop(){stopTop();cancel();if(scroller)topMotion=playStartTop(scroller)}
 function stopIdle(){clearTimeout(idleTimer);idle();idle=()=>{}}
 function stopOrigins(){origins();origins=()=>{}}
 function startIdle(id,entering,ready=false){
  stopIdle();if(entering)idleStarted=performance.now()+400;
  const begin=()=>{if(grid.isConnected&&editMode()&&selected()===id)idle=playStartIdle(grid,id,Math.max(0,performance.now()-idleStarted),untrack(moreTiles)?2/3:1)};
  if(entering)idleTimer=setTimeout(()=>{onSettled(begin)},400);else if(ready)begin();else onSettled(begin);
 }
 function releaseCapture(drag=gesture){if(drag&&grid?.hasPointerCapture(drag.id))grid.releasePointerCapture(drag.id)}
 function editing(id,active=id!==null){
  if(active&&!editMode()){
   const display=root.closest('.display').getBoundingClientRect(),box=grid.getBoundingClientRect();
   grid.style.transformOrigin=`50% ${display.top+display.height/2-box.top}px`;
  }
  const wasActive=editMode();setEditor(previous=>({...previous,density:untrack(startDensityRevision),selected:id,active,presented:active&&wasActive&&previous.presented,dragging:active&&wasActive&&previous.dragging,controls:true}));props.onEditingChange?.(active);
  if(!active){presentation.cancel();cancelResize();cancelSelection();stopIdle();stopOrigins()}
  if(!active)resizeBaseline=undefined;
 }
 function stopAnimation(){animation?.cancel();animation=undefined}
 function back(){if(!editMode())return false;dismiss();return true}
 function dismiss(outside=false,stamp){
  stopTop();
  const began=outside&&Number.isFinite(stamp)?stamp+startPresentationLead:performance.now();
  const previous=outside?grid.querySelector(`[data-tile-id="${selected()}"]`):null,from=previous?.getBoundingClientRect();
  const snapshot=presented()&&!prefersReducedMotion()?captureStartEdit(grid):null;
  cancel();stopAnimation();editing(null);
  if(snapshot)onSettled(()=>{if(grid.isConnected&&!editMode()){
   const body=outside?playStartOutsideExit(snapshot,{grid,selected:previous,from}):playStartEditExit(snapshot,grid),arrow=playStartArrowExit(root.querySelector('.native-all-apps'),root.closest('.display'),{outside,startedAt:began});
   animation={...body,cancel(){body.cancel();arrow.cancel()}};
  }});
 }
 function outside(event){cancelResize();cancelSelection();actionPresentation.queue(()=>dismiss(true,event.timeStamp),event.timeStamp,0,startPresentationLead)}
 function showPresentation(){
  if(!editMode())return;
  press?.reset();
  const id=selected();stopOrigins();origins=ownEditOrigins(grid.querySelectorAll('.native-start-slot,.native-start-tile'));setEditor(previous=>({...previous,presented:true}));startIdle(id,true);
  onSettled(()=>{
   if(!presented()||selected()!==id)return;
   if(!prefersReducedMotion()){stopAnimation();animation=playStartEdit(grid,id);if(!gesture)animation.release()}
   if(gesture?.deferred){const event=gesture.deferred;delete gesture.deferred;move({...event,preventDefault(){},stopPropagation(){}})}
  });
 }
 function select(id,pressedAt){
  const previous=selected();if(previous===id)return;
  cancelResize();
  const entering=!editMode();
  resizeBaseline=layout();
  if(!entering&&animation?.kind!=='unpin')stopAnimation();
  editing(id);
  if(entering){stopAnimation();presentation.queue(showPresentation,pressedAt)}else if(presented())startIdle(id,false);
 }
 function selectAfterRelease(id,stamp){
  if(selected()===id)return;
  cancelResize();cancelSelection();const revision=untrack(startDensityRevision),owner=selectionRevision,previous=selected();
  const active=()=>editMode()&&startDensityRevision()===revision&&selectionRevision===owner;
  selectionPresentation.steps([[selectionHide,()=>{if(active())setEditor(old=>({...old,controls:false}))}],[selectionShow,()=>{
   if(!active())return;
   stopAnimation();stopIdle();resizeBaseline=layout();editing(id);
   onSettled(()=>{if(!active()||selected()!==id)return;startIdle(id,false,true);if(!prefersReducedMotion())animation=playStartSelection(grid,previous,id,stamp+selectionShow)});
  }]],stamp);
 }
 function editReleaseDelay(press,event){return Math.hypot(press.x-event.clientX,press.y-event.clientY)<=16*scale()?990:startHoldDelay}
 function down(event){
  if(event.button||event.target.closest('[data-tile-control]'))return;
  const tile=event.target.closest('[data-tile-id]');if(!tile)return;
  stopTop();
  clearHold();gesture={id:event.pointerId,tile:tile.dataset.tileId,x:event.clientX,y:event.clientY,scroll:scroller.scrollTop,layout:layout(),bounds:root.closest('.display').getBoundingClientRect(),active:false};
  if(editMode()){cancelResize();cancelSelection();event.stopPropagation()}
  else {press?.begin(event,tile.querySelector('.native-start-tile'),tile);hold?.begin(event,gesture)}
 }
 function paintDrag(){
  const {dx,dy,scroll}=gesture;
  const from=gesture.layout.find(tile=>tile.id===gesture.tile),current=layout().find(tile=>tile.id===gesture.tile),unit=metrics().step*scale();
  dragElement.style.translate=`${dx/.9+(from.column-current.column)*unit}px ${(dy+scroller.scrollTop-scroll)/.9+(from.row-current.row)*unit}px`;
 }
 function dragTarget(drag){
  const tile=drag.layout.find(tile=>tile.id===drag.tile),unit=metrics().step*scale()*.9;
  return [tile.column+drag.dx/unit,tile.row+(drag.dy+scroller.scrollTop-drag.scroll)/unit];
 }
 function previewDrag(){
  const target=dragTarget(gesture),key=target.map(Math.round).join(':');
  if(key===gesture.preview)return;
  gesture.preview=key;clearTimeout(reflowTimer);
  // Reflow awaits a stable insertion cell; pointer-following stays independent.
  reflowTimer=setTimeout(()=>{
   if(!gesture?.active)return;
   const before=captureStartLayout(grid);stopAnimation();
   setLayout(reorderTile(gesture.layout,gesture.tile,...target,metrics().columns));
   onSettled(()=>{if(gesture?.active){paintDrag();if(!prefersReducedMotion())animation=playStartReflow(grid,gesture.tile,before)}});
  },250);
 }
 function scrollDrag(now){
  scrollFrame=undefined;
  const {top,bottom}=scroller.getBoundingClientRect(),y=gesture.y+gesture.dy,ratio=scale(),edge=64*ratio;
  const direction=y<top+edge?-1:y>bottom-edge?1:0;
  if(!direction)return;
  const before=scroller.scrollTop,step=Math.max(1,Math.min(32,now-gesture.time)*.36*ratio);
  gesture.time=now;
  scroller.scrollTop=Math.min(gesture.scrollLimit,before+direction*step);
  if(scroller.scrollTop===before)return;
  paintDrag();previewDrag();scrollFrame=requestAnimationFrame(scrollDrag);
 }
 function endDrag(write=true){
  cancelAnimationFrame(scrollFrame);scrollFrame=undefined;
  clearTimeout(reflowTimer);
  if(dragElement){dragElement.style.translate='';dragElement=null}
  if(write)setDragging(false);
 }
 function move(event){
  if(gesture?.id!==event.pointerId)return;
  if(event.pointerType==='mouse'&&!(event.buttons&1)){animation?.release?.();cancel(event);return}
  const {left,right,top,bottom}=gesture.bounds;
  if(event.clientX<left||event.clientX>=right||event.clientY<top||event.clientY>=bottom){cancelAnimationFrame(scrollFrame);scrollFrame=undefined;return}
  const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
  if(!editMode()){if(Math.hypot(dx,dy)>32*scale()){clearHold();gesture=null}return}
  if(!presented()){gesture.deferred={pointerId:event.pointerId,pointerType:event.pointerType,buttons:event.buttons,clientX:event.clientX,clientY:event.clientY};event.preventDefault();event.stopPropagation();return}
  if(!gesture.active&&Math.hypot(dx,dy)<8)return;
  event.preventDefault();event.stopPropagation();clearHold();
  if(!gesture.active){cancelSelection();select(gesture.tile);stopAnimation();gesture.active=true;gesture.scrollLimit=scroller.scrollHeight-scroller.clientHeight;setDragging(true);grid.setPointerCapture(event.pointerId);dragElement=grid.querySelector(`[data-tile-id="${gesture.tile}"]`)}
  gesture.dx=dx;gesture.dy=dy;paintDrag();
  previewDrag();
  if(scrollFrame===undefined){gesture.time=performance.now();scrollFrame=requestAnimationFrame(scrollDrag)}
 }
 function up(event){
  if(gesture?.id!==event.pointerId)return;
  const drag=gesture;gesture=null;clearHold();
  if(grid.hasPointerCapture(event.pointerId))grid.releasePointerCapture(event.pointerId);
  animation?.release?.();
  // Capture retargets a held tile's eventual click to the grid. Its release is
  // still that hold, even when the finger outlasts the entry animation.
  if(editMode())suppressUntil=performance.now()+400;
  if(!drag.active){if(editMode())selectAfterRelease(drag.tile,event.timeStamp);return}
  event.preventDefault();event.stopPropagation();suppressUntil=performance.now()+400;
  const before=dragElement.getBoundingClientRect(),{left,right,top,bottom}=drag.bounds;
  if(event.clientX>=left&&event.clientX<right&&event.clientY>=top&&event.clientY<bottom){drag.dx=event.clientX-drag.x;drag.dy=event.clientY-drag.y;}
  setLayout(reorderTile(drag.layout,drag.tile,...dragTarget(drag),metrics().columns));
  endDrag();
  resizeBaseline=layout();
  if(!prefersReducedMotion())onSettled(()=>{if(selected()===drag.tile)animation=playStartDrop(grid,drag.tile,before)});
 }
 function cancel(event,write=true){if(event&&gesture&&event.pointerId!==gesture.id)return;clearHold();const previous=gesture;gesture=null;releaseCapture(previous);endDrag(write)}
 function open(id,event){
  if(editMode()){event.preventDefault();event.stopPropagation();if(performance.now()>=suppressUntil)selectAfterRelease(id,event.timeStamp);return}
  if(performance.now()<suppressUntil){event.preventDefault();event.stopPropagation();return}
  props.onOpen(id);
 }
 function resize(id,stamp){
  cancelSelection();
  const source=pendingResize?.id===id?pendingResize.layout:layout(),tile=source.find(tile=>tile.id===id),sizes=sizesFor(id);
  pendingResize={id,layout:resizeTile(source,id,sizes[(sizes.indexOf(tile.size)+1)%sizes.length],resizeBaseline,metrics().columns)};
  actionPresentation.queue(()=>{
   if(!editMode()||selected()!==id||!pendingResize)return;
   const next=pendingResize.layout,before=captureStartLayout(grid),previous=layout().find(tile=>tile.id===id).size;pendingResize=undefined;stopAnimation();setLayout(next);
   if(!prefersReducedMotion())onSettled(()=>{if(selected()===id&&editMode())animation=playStartResize(grid,id,previous,before)});
  },stamp,0,startResizeLead);
 }
 function unpin(id){
  cancelResize();cancelSelection();
  const before=captureStartLayout(grid),slot=grid.querySelector(`[data-tile-id="${id}"]`),face=slot.querySelector('.native-start-tile'),ghost=slot.cloneNode(true),style=getComputedStyle(slot),factor=Number(style.transform.match(/matrix(?:3d)?\(([^,]+)/)?.[1]||1.111111);
  ghost.className='native-start-unpin-ghost';ghost.removeAttribute('data-tile-id');ghost.inert=true;ghost.setAttribute('aria-hidden','true');ghost.style.transform=style.transform;ghost.style.translate=style.translate;
  ghost.querySelectorAll('[data-tile-control]').forEach(control=>control.remove());
  const clone=ghost.querySelector('.native-start-tile');clone.classList.remove('native-start-tile',`native-start-${id}`);clone.classList.add('native-start-ghost-face');clone.style.background=getComputedStyle(face).backgroundColor;clone.style.opacity='1';clone.style.transform='none';
  grid.append(ghost);cancel();stopAnimation();
  setLayout(items=>unpinTile(items,id));editing(null,true);startIdle(null,false);suppressUntil=performance.now()+400;
  if(prefersReducedMotion())ghost.remove();else onSettled(()=>{if(grid.isConnected&&editMode())animation=playStartUnpin(grid,before,ghost,factor);else ghost.remove()});
 }
 function pin(id){
  if(layout().some(tile=>tile.id===id))return false;
  stopTop();setLayout(items=>pinTile(items,id));
  onSettled(()=>{if(scroller?.isConnected)scroller.scrollTop=scroller.scrollHeight});
  return true;
 }
 function content(id,size){
  if(id==='familyroom')return <img class="native-start-photo" src="/native/family-room.webp" alt="" draggable="false"/>;
  if(id==='people'&&size!=='small')return <span class="native-people-mosaic" aria-hidden="true">{Array.from({length:size==='wide'?18:9},(_,i)=>peopleCell(i))}</span>;
  if(id==='calendar')return size==='small'?<svg class="native-calendar-small" viewBox="0 0 60 66" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M2 7.5H58V60H2ZM6 21H54V56H6ZM7 7.5H20V13Q20 16 17 16H10Q7 16 7 13ZM41 7.5H54V13Q54 16 51 16H44Q41 16 41 13Z"/><rect x="11" y="1" width="5" height="11" rx="2.5" fill="currentColor"/><rect x="45" y="1" width="5" height="11" rx="2.5" fill="currentColor"/><text x="30" y="46" text-anchor="middle">{today.getDate()}</text></svg>:<span class="native-calendar-date"><span>{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][today.getDay()]}</span><b>{today.getDate()}</b></span>;
  if(id==='photos'&&size!=='small')return <Show when={photoMode()==='all photos'}>{photoSlides.map((_,index)=><span class="native-start-photo-scene" style={{'--photo-delay':`${(index-photoSlides.length)*12.2-.3}s`}} aria-hidden="true"><img class="native-start-photo" src={photoSource(index)} alt="" draggable="false"/></span>)}</Show>;
  const variant=`${id}-${size}`;
  if(variants[variant])return glyph(variant,...variants[variant]);
  if(originals[id])return glyph(id,...originals[id]);
  const icon=nativeApps.find(([appId])=>appId===id)?.[2]||id;
  return <img class="native-start-asset native-start-pinned-asset" src={`/native/app-list/${icon}.svg`} alt="" draggable="false"/>;
 }
 function caption(id,size){return size!=='small'&&(id!=='calendar'||size==='wide')?title(id):''}
 // Parallax of the Start background: --sy is how far the photo drifts down through a tile as Start scrolls.
 createEffect(startBackground,url=>{
  const pane=url&&root?.closest('.home-pane-start');if(!pane)return;
  const sync=()=>{const {scrollTop,scrollHeight,clientHeight}=pane;root.style.setProperty('--sy',`${scrollTop-photoShift(scrollTop,scrollHeight-clientHeight)}px`)};
  sync();pane.addEventListener('scroll',sync,{passive:true});return()=>pane.removeEventListener('scroll',sync);
 });
 createEffect(startDensityRevision,revision=>{
  if(previousDensity!==revision){stopTop();if(root){press?.reset();cancel(undefined,false);stopAnimation();stopIdle();stopOrigins();presentation.cancel();cancelResize();cancelSelection(false);resizeBaseline=undefined;props.onEditingChange?.(false)}onSettled(()=>{if(scroller)scroller.scrollTop=0})}
  previousDensity=revision;
 });
 onSettled(()=>{
  scroller=root.closest('.home-pane-start');props.onReady?.({back,dismiss,pin,removePin:id=>setLayout(rows=>unpinTile(rows,id)),scrollToTop,isPinned:id=>layout().some(tile=>tile.id===id),editing:editMode});
  press=tileContact(root.closest('.display'));
  // Live tiles stop 30 s after the last input and resume on the next (live-tile-idle.js).
  const liveTiles=watchLiveTiles(grid);
  // A nearly stationary Phone contact activates edit at 992ms in 0696c7dd (step 17).
  // The 991ms People path with 26px of drift settles without entering edit.
  hold=holdPointer({delay:startHoldDelay,tolerance:32*scale(),releaseDelay:editReleaseDelay,blockMove:()=>untrack(editMode),onHold:(press,event)=>{if(gesture?.id===press.id){press.recognizedAt=event.timeStamp;select(press.tile,event.timeStamp);suppressUntil=performance.now()+450;grid.setPointerCapture(press.id)}},onCancel:(press,event)=>{if(!editMode()&&gesture?.id===press.id){if(event.type==='pointermove')suppressUntil=performance.now()+400;gesture=null}}});
  // A queued release can reach the renderer after the hold timer, even
  // though its input timestamp is earlier than the edit deadline.
  const reconcileHold=event=>{
   if(gesture?.id!==event.pointerId||gesture.recognizedAt===undefined)return;
   const duration=event.timeStamp-gesture.recognizedAt;
   if(duration>=0&&duration<editReleaseDelay(gesture,event)){
    cancel(event);stopAnimation();editing(null);suppressUntil=performance.now()+400;
   }else if(!grid.contains(event.target)){
    // A hold recognized on release outside the grid cannot bubble through its up handler.
    up(event);
   }
  };
  window.addEventListener('pointerup',reconcileHold,true);
  const canceled=event=>{if(gesture?.id===event.pointerId&&(event.type!=='lostpointercapture'||event.target===grid)){animation?.release?.();cancel(event)}};
  const blurred=()=>{cancelSelection();if(gesture)canceled({pointerId:gesture.id})};
  // Claim an edit drag on the grid before the parent sees a vertical scroll.
  grid.addEventListener('pointerdown',down);
  grid.addEventListener('pointermove',move,{passive:false});grid.addEventListener('pointerup',up);grid.addEventListener('pointercancel',cancel);
  window.addEventListener('pointercancel',canceled,true);
  window.addEventListener('blur',blurred);grid.addEventListener('lostpointercapture',canceled);
  return()=>{presentation.cancel();cancelResize();cancelSelection(false);hold.dispose();press.dispose();stopTop();cancel();stopIdle();stopAnimation();stopOrigins();liveTiles();grid.removeEventListener('pointerdown',down);grid.removeEventListener('pointermove',move);grid.removeEventListener('pointerup',up);grid.removeEventListener('pointercancel',cancel);window.removeEventListener('pointerup',reconcileHold,true);window.removeEventListener('pointercancel',canceled,true);window.removeEventListener('blur',blurred);grid.removeEventListener('lostpointercapture',canceled);props.onReady?.(null);props.onEditingChange?.(false)};
 });
 return <div class="native-start" data-more-tiles={moreTiles()?'true':'false'} style={{'--start-padding':`${metrics().padding/4.8}cqw`,'--start-glyph':moreTiles()?2/3:1,'--start-caption':moreTiles()?.8:1,'--start-control':`${(moreTiles()?34.4:43)/4.8}cqw`}} data-editing={editMode()?'true':'false'} data-presented={presented()?'true':'false'} data-dragging={dragging()?'true':'false'} ref={el=>{root=el}} onContextMenu={event=>event.preventDefault()} onClick={event=>{if(editMode()&&performance.now()>=suppressUntil&&!event.target.closest('[data-tile-id],button'))outside(event)}}>
  <div class="native-start-grid" ref={el=>{grid=el}} style={{height:`${Math.max(0,rows()*metrics().step-metrics().gap)/4.8}cqw`}}>
   <For each={ids()}>{id=>{
    const initial=untrack(()=>layout().find(item=>item.id===id)),tile=()=>layout().find(item=>item.id===id)||initial;
    const size=createMemo(()=>tile().size);
    return <div class={['native-start-slot',{'native-start-selected':presented()&&selected()===id}]} data-tile-id={id} data-tile-size={tile().size} style={position(tile(),metrics())}>
     <button class={['native-start-tile',`native-start-${id}`,`native-start-size-${tile().size}`,{'native-start-small':tile().size==='small'}]} aria-label={title(id)} aria-pressed={String(selected()===id)} onClick={event=>open(id,event)}>
      {content(id,size())}<Show when={caption(id,size())}><span class="native-start-label">{caption(id,size())}</span></Show>
     </button>
     <Show when={presented()&&controls()&&selected()===id}>
      <button class="native-start-edit-control native-start-unpin" data-tile-control aria-label={`Unpin ${title(id)}`} onClick={()=>unpin(id)}><img src="/native/start-edit-unpin.svg" alt="" draggable="false"/></button>
      <button class="native-start-edit-control native-start-resize" data-tile-control aria-label={`Resize ${title(id)}`} onClick={event=>resize(id,event.timeStamp)}><img src={`/native/start-edit-${tile().size==='medium'?'med':tile().size==='wide'?'large':'small'}.svg`} alt="" draggable="false"/></button>
     </Show>
    </div>;
   }}</For>
  </div>
  <button class="native-all-apps" aria-label="All apps" onClick={()=>{if(!editMode())props.onApps();else dismiss()}}>{glyph('all-apps',43,43,true)}</button>
 </div>;
}
