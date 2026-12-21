import {Show} from 'solid-js';
import './inline-setting.css';

// Short native Settings lists expand inside the current scroller. Back closes
// the list without undoing the small scroll that revealed the last choice.
export default function InlineSetting(props){
 let menu;
 function reveal(){
  const el=menu;if(!el?.isConnected||!props.expanded)return;
  const scroll=el.closest('.native-settings-scroll');if(!scroll)return;
  const r=scroll.getBoundingClientRect();
  scroll.scrollTop+=Math.max(0,el.getBoundingClientRect().bottom-r.bottom+r.width*11/480);
 }
 return <div class="setting-field setting-inline-choice" data-list-item><label>{props.label}</label>
  <Show when={props.expanded} fallback={<button class="setting-choice" aria-expanded="false" onClick={props.onExpand}>{props.value}</button>}>
   <div class="setting-inline-options" role="listbox" aria-label={props.label} ref={el=>{menu=el;requestAnimationFrame(reveal)}}>
    {props.options.map(name=><button role="option" aria-selected={String(props.value===name)} onClick={()=>{props.onSelect(name);props.onCollapse()}}>{name}</button>)}
   </div>
  </Show></div>
}
