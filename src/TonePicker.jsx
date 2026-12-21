import {createSignal,onSettled,Show} from 'solid-js';
import {attachNativeScroll} from './native-scroll.js';
import {attachControlContact} from './control-contact.js';
import {ringtones} from './phone-ringtones.js';
import './tone-picker.css';

// f0f85e54 and 8684c6c1: display order is different for ringtones and notifications.
const reminders=['none','Windows message','Windows reminder','Windows voicemail','Windows email',...Array.from({length:7},(_,i)=>'alert '+(i+1))];

export default function TonePicker(props){
 let root,scroller;
 const [playing,setPlaying]=createSignal(null);
 const names=()=>props.reminders?reminders:ringtones;
 const stop=()=>setPlaying(null);
 function preview(name){
  const wasPlaying=playing()===name;stop();if(wasPlaying||name==='none'||name==='Default')return;
  setPlaying(name);
 }
 onSettled(()=>{
  const detach=attachControlContact(root,'button'),scroll=attachNativeScroll(scroller,{appList:true});
  const session=root.closest('.route-session'),hide=new MutationObserver(()=>{if(session.hidden||session.dataset.active==='false')stop()});
  hide.observe(session,{attributes:true,attributeFilter:['hidden','data-active']});
  return()=>{hide.disconnect();detach();scroll();stop()};
 });
 const row=name=><div class="tone-row"><button class="tone-icon" aria-label={'Preview '+name} aria-pressed={String(playing()===name)} onClick={()=>name==='Default'?props.commit(name):preview(name)}>
  <svg aria-hidden="true" viewBox="0 0 44 44"><circle cx="22" cy="22" r="19.7" fill="none" stroke="currentColor" stroke-width="3"/>
  <path fill="currentColor" d={name==='Default'?'M12.5 22.5l3-3 4.5 4.5 8-8.5 3 3-11 11.5z':name==='none'?'M14 16l2-2 6 6 6-6 2 2-6 6 6 6-2 2-6-6-6 6-2-2 6-6z':playing()===name?'M15 15h14v14H15z':'M18 12.5l14 9.5-14 9.5z'}/></svg></button>
  <button class="tone-name" aria-pressed={String(props.selected===name)} onClick={()=>props.commit(name)}>{name}</button></div>;
 return <section class="tone-picker" role="dialog" aria-modal="true" aria-label="CHOOSE AN ITEM" ref={el=>{root=el}}>
  <header class="native-settings-heading"><p>CHOOSE AN ITEM</p></header>
  <div class="tone-scroll" ref={el=>{scroller=el}}><div><Show when={props.reminders||props.defaultRow}>{row(props.defaultRow?'Default':'none')}</Show>
   <p>Windows Phone</p>{names().filter(n=>n!=='none').map(row)}
  </div></div>
 </section>;
}
