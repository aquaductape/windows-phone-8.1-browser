import {createSignal,onSettled,Show} from 'solid-js';
import {Portal} from '@solidjs/web';
import Icon from './Icon.jsx';
import InlineSetting from './InlineSetting.jsx';
import {lockTimeout,setTimeoutChoice} from './phone-preferences.js';
import './lock-settings.css';

const apps={none:'plus',Calendar:'calendar',Messaging:'messages',Phone:'phone'};
const times=['30 seconds','1 minute','3 minutes','5 minutes','15 minutes','30 minutes','never'];
const [slots,setSlots]=createSignal(['Phone','Messaging','none','none','none']),[detail,setDetail]=createSignal('Calendar'),[artist,setArtist]=createSignal(false),[background,setBackground]=createSignal('choose background'),[hasPassword,setHasPassword]=createSignal(false);

export default function LockSettings(props){
 const [inline,setInline]=createSignal(false),[password,setPassword]=createSignal(false),[activeField,setActiveField]=createSignal(null);
 let root;
 function close(){if(inline()){setInline(false);return true}if(!password())return false;if(activeField()!==null){document.activeElement?.blur();setActiveField(null)}else setPassword(false);return true}
 onSettled(()=>{props.registerBack(close);return()=>props.registerBack(null)});
 return <div class="lock-fields" ref={el=>{root=el}}>
  {props.choice('Background',background(),()=>props.choose('CHOOSE BACKGROUND',['photo','Bing'],setBackground,'status',background()))}
  {props.toggle('Show artist when playing music',artist(),()=>setArtist(!artist()))}
  <h2 class="setting-subheading" data-list-item>notifications</h2>
  <InlineSetting label="Choose an app to show detailed status" value={detail()} options={Object.keys(apps)} onSelect={setDetail} expanded={inline()} onExpand={()=>setInline(true)} onCollapse={()=>setInline(false)}/>
  <div class="setting-field" data-list-item><label>Choose apps to show quick status</label><div class="setting-quick-status">
   {slots().map((name,i)=><button aria-label={`Quick status ${i+1}: ${name}`} onClick={()=>props.choose('CHOOSE AN APP',Object.keys(apps),value=>setSlots(old=>old.map((prev,j)=>j===i?value:prev)),'status',name)}><Icon name={apps[name]}/></button>)}
  </div></div>
  <div class="lock-lower">{props.choice('Screen times out after',lockTimeout(),()=>props.choose('CHOOSE AN ITEM',times,setTimeoutChoice,'status',lockTimeout()))}
   {props.toggle('Password',hasPassword(),()=>{if(hasPassword())setHasPassword(false);else{setPassword(true);setActiveField(0)}})}
  </div>
  <Show when={password()}><Portal mount={root.closest('.native-settings')}><PasswordForm field={activeField()} select={setActiveField} close={()=>{setActiveField(null);setPassword(false)}} save={()=>setHasPassword(true)}/></Portal></Show>
 </div>
}

function PasswordForm(props){
 const [values,setValues]=createSignal(['','']),[shown,setShown]=createSignal([false,false]);const inputs=[];
 const change=(i,value)=>setValues(old=>old.map((v,j)=>j===i?value.replace(/\D/g,''):v));
 onSettled(()=>{inputs[0]?.focus()});
 function press(key){const i=props.field;if(i===null)return;const el=inputs[i],a=el.selectionStart,b=el.selectionEnd,v=values()[i],start=key==='⌫'&&a===b?Math.max(0,a-1):a;
  change(i,v.slice(0,start)+(key==='⌫'?'':key)+v.slice(b));el.focus();const pos=start+(key==='⌫'?0:1);el.setSelectionRange(pos,pos)}
 return <section class="lock-password" role="dialog" aria-label="Create a password"><div class="lock-password-body"><h2>Create a password</h2>
  {['New password','Confirm password'].map((label,i)=><div><label>{label}<input type={shown()[i]?'text':'password'} inputmode="none" autocomplete="off" ref={el=>{inputs[i]=el}} value={values()[i]} onInput={e=>change(i,e.currentTarget.value)} onFocus={()=>props.select(i)}/></label>
   <button role="checkbox" aria-label={'Show '+label.toLowerCase()} aria-checked={String(shown()[i])} onClick={()=>setShown(old=>old.map((v,j)=>i===j?!v:v))}><i>{shown()[i]?'✓':''}</i>Show password</button></div>)}
 </div><Show when={props.field!==null}><div class="lock-keypad" role="group" aria-label="Numeric keypad">{['1','2','3','4','5','6','7','8','9','','0','⌫'].map(key=><button disabled={!key} aria-label={key==='⌫'?'Backspace':key||'Blank'} onPointerDown={e=>e.preventDefault()} onClick={()=>press(key)}>{key==='⌫'?<svg viewBox="0 0 48 36" aria-hidden="true"><path d="M17 2h29v32H17L2 18zM25 11l13 14m0-14L25 25" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>:key}</button>)}</div></Show>
 <footer><button disabled={values()[0].length<4||values()[0]!==values()[1]} onClick={()=>{props.save();props.close()}}>done</button><button onClick={()=>props.close()}>cancel</button></footer></section>
}
