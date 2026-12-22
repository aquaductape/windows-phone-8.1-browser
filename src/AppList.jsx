import { createMemo, createSignal, onSettled, Show, For, untrack } from 'solid-js';
import {Portal} from '@solidjs/web';
import Icon from './Icon.jsx';
import {nativeApps} from './data.js';
import {attachNativeScroll} from './native-scroll.js';
import {listPoses,listBars} from './app-list-motion-data.js';
import {playJumpGrid,playJumpTray} from './app-list-motion.js';
import {holdPointer} from './hold-pointer.js';
import {tileContact} from './tile-contact.js';
import {attachControlContact} from './control-contact.js';
import {playAppContext} from './app-context-motion.js';
import {usePhoneTime} from './demo-date.js';
import {inspectedFrame} from './dev-inspection.js';
import {moreTiles} from './start-density.js';
import './app-list.css';

const alphabet = ['#', ...'abcdefghijklmnopqrstuvwxyz', 'globe'];

function AppRow(props){
 const app=untrack(()=>props.app);
 return <button class={['native-app-item',props.class]} data-list-item={props.listItem?'':undefined} style={props.style} aria-label={app[1]} onPointerDown={event=>props.onPress?.(event,app)} onContextMenu={event=>props.onContext?.(event,app)} onClick={event=>props.onOpen?.(app,event)}><span class="native-app-tile" style={app[3]?{background:app[3]}:undefined}><img src={`/native/app-list/${app[2]}.svg`} alt="" draggable="false"/></span><span class="native-app-name">{app[1]}</span></button>;
}

function AppContext(props){
 const state=untrack(()=>props.state),surface=untrack(()=>props.surface);
 let menu;
 onSettled(()=>{
  const previous={transform:surface.style.transform,origin:surface.style.transformOrigin,opacity:surface.style.opacity,visibility:state.element.style.visibility},display=surface.closest('.display').getBoundingClientRect(),box=surface.getBoundingClientRect();
  surface.style.transformOrigin=`50% ${display.top+display.height/2-box.top}px`;surface.style.transform='scale(.95)';surface.style.opacity='.6';state.element.style.visibility='hidden';
  const cancel=playAppContext(surface,menu);
  let restored=false;
  const api={close:cancel.close,dismiss(){if(restored)return;restored=true;cancel();surface.style.transform=previous.transform;surface.style.transformOrigin=previous.origin;surface.style.opacity=previous.opacity;state.element.style.visibility=previous.visibility}};
  props.onReady?.(api);
  return()=>{api.dismiss();props.onReady?.(null,api)};
 });
 return <div class="native-app-context" data-more-tiles={moreTiles()?'true':'false'} role="dialog" aria-label={`${state.app[1]} options`} aria-modal="true" data-closing={props.closing?'true':'false'} onPointerDown={event=>{if(event.target===event.currentTarget)props.onClose()}} onContextMenu={event=>event.preventDefault()}>
  <AppRow app={state.app} class="native-app-context-row" style={{left:`${state.left}px`,top:`${state.top}px`,width:`${state.width}px`}} onOpen={()=>props.onClose()}/>
  <div class="native-app-context-menu" role="menu" ref={element=>{menu=element}} style={{top:`${state.menuTop}px`}}><button role="menuitem" disabled={state.pinned} onClick={()=>props.onPin(state.app[0])}><span>pin to start</span></button></div>
 </div>;
}

function JumpOverlay(props){
 const frame=untrack(()=>props.frame),phase=untrack(()=>props.phase),available=untrack(()=>props.available),choose=untrack(()=>props.onChoose);
 let grid,tray,cancelGrid=()=>{},cancelTray=()=>{};
 onSettled(()=>{
  const kind=phase==='closing'?'exit':'entry';
  const release=attachControlContact(grid,'button:enabled');
  cancelGrid=playJumpGrid(grid,kind,frame);cancelTray=playJumpTray(tray,kind,frame);
  if(frame===undefined&&kind==='entry')cancelGrid.finished.then(cancelGrid);
  return()=>{release();cancelGrid();cancelTray()};
 });
 return <div class={['native-app-jump',{'native-app-jump-closing':phase==='closing'}]} role="dialog" aria-label="Jump to letter" aria-modal="true">
  <div class="native-jump-tray" ref={el=>{tray=el}} aria-hidden="true">
   <span class="native-jump-signal" data-tray="signal"><Icon name="signal"/></span>
   <span class="native-jump-battery" data-tray="battery"><Icon name="battery"/></span>
   <span class="native-jump-time" data-tray="time"><time>{props.clock}</time></span>
  </div>
  <div class="native-app-jump-grid" ref={el=>{grid=el}}>{alphabet.map(letter=><button disabled={!available.has(letter)} aria-label={letter==='globe'?'Other languages':`Letter ${letter}`} onClick={()=>choose(letter)}>{letter==='globe'?<img src="/native/app-list/globe.svg" alt=""/>:<span>{letter}</span>}</button>)}</div>
 </div>;
}

export default function AppList(props) {
 const time=usePhoneTime('5:06');
 const inspection=import.meta.env.DEV?inspectedFrame(view=>view.startsWith('apps')):undefined;
 const frozen=import.meta.env.DEV&&Number.isFinite(inspection);
 const [searching,setSearching]=createSignal(false),[jumping,setJumping]=createSignal(null),[localQuery,setLocalQuery]=createSignal(''),[context,setContext]=createSignal(null),[contextClosing,setContextClosing]=createSignal(false);
 let root,column,indicator,scroller,detach,hold,press,contextMotion,restoreScroll=0,timer,barTimer,dragging=false,suppressUntil=0;
 const query=createMemo(()=>String(props.query??localQuery()).trim().toLocaleLowerCase());
 const entries=createMemo(()=>nativeApps.filter(app=>!searching()||app[1].toLocaleLowerCase().includes(query())));
 const available=createMemo(()=>new Set(nativeApps.map(app=>app[1][0].toLocaleLowerCase())));
 const rows=createMemo(()=>{let previous='';return entries().flatMap(app=>{const letter=app[1][0].toLocaleLowerCase(),header=!searching()&&previous!==letter;previous=letter;return header?[{letter},{app}]:[{app}]})});
 const groups=createMemo(()=>{const list=[];for(const row of rows()){if(row.letter||!list.length)list.push({letter:row.letter,apps:[]});if(row.app)list.at(-1).apps.push(row.app)}return list});
 function showBar(delay=650){
  if(!indicator||jumping()||frozen)return;
  const ratio=root.clientWidth/480,height=Math.min(scroller.clientHeight,195*ratio);
  indicator.style.height=`${height}px`;indicator.style.top=`${scroller.scrollTop*.191-24*ratio}px`;
  indicator.style.opacity='1';clearTimeout(barTimer);if(!dragging)barTimer=setTimeout(()=>{if(indicator)indicator.style.opacity='0'},typeof delay==='number'?delay:650);
 }
 function openSearch(){
  closeContext(true);
  clearTimeout(timer);detach?.stop();scroller.scrollTop=0;setSearching(true);props.onSearch?.();
  requestAnimationFrame(()=>root.querySelector('input')?.focus());
 }
 function openLetters(){
  closeContext(true);hold?.clear();
  if(jumping())return;
  detach?.stop();restoreScroll=scroller.scrollTop;setJumping({phase:'open'});if(indicator)indicator.style.opacity='0';
 }
 function finishContext(state){
  if(untrack(context)!==state)return;
  contextMotion?.dismiss();contextMotion=null;setContext(null);setContextClosing(false);suppressUntil=performance.now()+350;
 }
 function closeContext(immediate=false){
  const state=context();if(!state)return;
  if(immediate){finishContext(state);return}
  if(contextClosing())return;setContextClosing(true);
  onSettled(()=>{if(untrack(context)===state){if(contextMotion)contextMotion.close(()=>finishContext(state));else finishContext(state)}});
 }
 function openContext(app,element){
  if(jumping()||!element?.isConnected)return;
  press?.reset();
  closeContext(true);
  hold?.clear();detach?.stop();detach?.inspect({scroll:scroller.scrollTop,offset:0,scale:1});
  const display=root.closest('.display').getBoundingClientRect(),row=element.getBoundingClientRect(),ratio=root.clientWidth/480,height=112*ratio,bottom=row.bottom-display.top+13*ratio;
  setContext({app,element,left:row.left-display.left,top:row.top-display.top,width:row.width,menuTop:bottom+height<=display.height?bottom:Math.max(0,row.top-display.top-height-13*ratio),pinned:untrack(()=>!!props.isPinned?.(app[0]))});suppressUntil=performance.now()+450;
 }
 function contextMenu(event,app){event.preventDefault();event.stopPropagation();openContext(app,event.currentTarget)}
 function launch(app,event){if(context()||performance.now()<suppressUntil){event.preventDefault();event.stopPropagation();return}props.onOpen(app[0])}
 function pin(id){closeContext(true);props.onPin?.(id)}
 function finishJump(letter){
  if(jumping()?.phase==='closing')return;
  const marker=letter?root.querySelector(`[data-group="${letter}"]`):null;
  detach?.stop();
  // A native letter jump aligns the group to y33, directly under the32px tray. Measure the
  // group, since its sticky letter reports the pinned position.
  scroller.scrollTop=marker?marker.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop-root.clientWidth/480:restoreScroll;
  setJumping({phase:'closing'});clearTimeout(timer);timer=setTimeout(()=>setJumping(null),22*1000/30);
 }
 function dismiss(){
  press?.reset();hold?.clear();closeContext(true);
  clearTimeout(timer);clearTimeout(barTimer);dragging=false;
  if(scroller)detach?.inspect({scroll:scroller.scrollTop,offset:0,scale:1});
  if(indicator)indicator.style.opacity='0';
  setJumping(null);setSearching(false);setLocalQuery('');
 }
 function back(){
  if(context()){closeContext();return true}
  if(jumping()){if(jumping().phase!=='closing')finishJump();return true}
  if(searching()){setSearching(false);setLocalQuery('');props.onSearchClose?.();return true}
  return false;
 }
 function inspect(frame){
  clearTimeout(barTimer);
  let pose=listPoses[Math.min(307,frame)];
  if(frame>=356){const index=rows().findIndex(row=>row.letter==='s');pose=[1,33-(57+index*(moreTiles()?64:74))]}
  const [s,t]=pose,scroll=Math.max(0,-t),offset=(s-1)*57+t+scroll,ratio=root.clientWidth/480;
  detach.inspect({scroll:scroll*ratio,offset:offset*ratio,scale:s});
  const bar=listBars[Math.min(433,Math.max(0,frame))];
  indicator.style.transition='none';indicator.style.height=`${bar[1]*ratio}px`;indicator.style.top=`${(bar[0]-56)*ratio}px`;indicator.style.opacity=String(bar[2]);
  if(frame>=308&&frame<=377)setJumping({phase:frame>=356?'closing':'open',frame});
 }
 onSettled(()=>{
  scroller=root.closest('.home-pane,.scrollbox');
  press=tileContact(root.closest('.display'));
  const down=event=>{const face=event.target.closest('[data-list-item]');if(face)press.begin(event,face)};
  column.addEventListener('pointerdown',down);
  detach=attachNativeScroll(scroller,{content:column,appList:true,compression:1779,onPosition:showBar,onDrag:active=>{dragging=active;if(active)press.reset();showBar()}});
  hold=holdPointer({delay:750,blockMove:()=>untrack(()=>!!context()),onHold:({app,element})=>openContext(app,element)});
  scroller.addEventListener('scroll',showBar,{passive:true});
  const api={back,dismiss,resume:(entry=0)=>showBar(650+entry)};
  props.onReady?.(import.meta.env.DEV?{...api,inspect}:api);
  if(import.meta.env.DEV&&Number.isFinite(inspection))requestAnimationFrame(()=>inspect(inspection));
  return()=>{column.removeEventListener('pointerdown',down);press.dispose();hold.dispose();detach();clearTimeout(timer);clearTimeout(barTimer);scroller.removeEventListener('scroll',showBar);props.onReady?.(null)};
 });
 return <div class={['native-apps',{'native-apps-searching':searching(),'native-apps-jumping':jumping()?.phase==='open'}]} data-more-tiles={moreTiles()?'true':'false'} inert={!!context()} ref={el=>{root=el}}>
  <div class="native-app-search-anchor" data-list-header>
   <Show when={searching()} fallback={<button class="native-app-search-button" data-list-header aria-label="Search apps" onClick={openSearch}><img src="/native/app-list/search-button.svg" alt="" draggable="false"/></button>}>
    <div class="native-app-search-input" data-list-header>{props.input?props.input():<input aria-label="search apps" placeholder="search apps" value={localQuery()} onInput={e=>setLocalQuery(e.currentTarget.value)}/>}</div>
   </Show>
   <i class="native-app-scroll-indicator" ref={el=>{indicator=el}} aria-hidden="true"/>
  </div>
  <div class="native-app-column" ref={el=>{column=el}} inert={jumping()?.phase==='open'}>
   {groups().map(group=><div class="native-app-group" data-group={group.letter}>
    {group.letter&&<div class="native-app-heading"><button class="native-app-letter" data-list-item data-letter={group.letter} aria-label={`Jump to ${group.letter.toUpperCase()}`} onClick={openLetters}>{group.letter}</button></div>}
    {group.apps.map(app=><AppRow app={app} listItem onOpen={launch} onContext={contextMenu} onPress={(event,app)=>hold?.begin(event,{app,element:event.currentTarget})}/>)}
   </div>)}
   <Show when={!entries().length}><p class="native-app-no-results">No results</p></Show>
  </div>
  <Show when={jumping()}><For each={[jumping()]}>{state=><Portal mount={root.closest('.display')}><JumpOverlay phase={state.phase} frame={state.frame} clock={time()} available={available()} onChoose={finishJump}/></Portal>}</For></Show>
  <Show when={context()}><For each={[context()]}>{state=><Portal mount={root.closest('.display')}><AppContext state={state} surface={scroller} closing={contextClosing()} onReady={(next,previous)=>{if(next||contextMotion===previous)contextMotion=next}} onClose={closeContext} onPin={pin}/></Portal>}</For></Show>
 </div>;
}
