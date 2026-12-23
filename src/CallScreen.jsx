import {createSignal,onSettled,Show} from 'solid-js';
import {attachControlContact} from './control-contact.js';
import {logCall,kindWord} from './calls.js';
import './call-screen.css';

// Native in-call controls (UIXMobileAssets PHONE.BTN.*); [asset, label, disabled]. Bluetooth, hold and add call
// are unavailable on the emulator's fake network.
const buttons=[['speaker','speaker'],['mute','mute'],['bluetooth','Bluetooth',1],['hold','hold',1],['video','video'],['addcall','add call',1]];
const clock=seconds=>`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;

export default function CallScreen(props) {
  const call=props.detail;
  const [ended,setEnded]=createSignal('');
  let root,timer;
  const started=performance.now();
  const finish=leave=>{
    if(ended())return;
    setEnded(clock(Math.round((performance.now()-started)/1000)));
    if(leave)timer=setTimeout(props.onEnd,1500);
  };
  onSettled(()=>{
    // The call enters the log as it is dialed; every route identity dials once.
    logCall({id:call.id,contactId:call.contactId,name:call.name||call.number,number:call.number,kind:call.kind});
    const contact=attachControlContact(root,'.call-buttons button:enabled');
    // Leaving the screen (the Back button, Start) hangs up.
    const session=root.closest('.route-session'),hide=new MutationObserver(()=>{if(session.hidden||session.dataset.active==='false')finish()});
    session&&hide.observe(session,{attributes:true,attributeFilter:['hidden','data-active']});
    return()=>{hide.disconnect();contact();clearTimeout(timer)};
  });
  return <section class="call-screen" aria-label="Call" ref={el=>{root=el}}>
    <p class="call-status"><span class="call-state" role="status">{ended()?ended()+' ENDED':'DIALING...'}</span><span>Phone</span></p>
    <h1>{call.name||call.number}</h1>
    <Show when={call.name&&call.name!==call.number}><p class="call-number">{call.kind?kindWord(call.kind)+': ':''}{call.number}</p></Show>
    <Show when={!ended()}><div class="call-buttons">
      {buttons.map(([name,label,disabled])=><button disabled={!!disabled} aria-pressed={disabled?undefined:'false'} onClick={e=>e.currentTarget.setAttribute('aria-pressed',String(e.currentTarget.getAttribute('aria-pressed')!=='true'))}>
        <img src={`/native/phone/${name}.svg`} alt="" draggable="false"/>{label}</button>)}
      <button class="call-end" onClick={()=>finish(true)}>end call</button>
      <button aria-label="keypad"><img src="/native/phone/keypad.svg" alt="" draggable="false"/></button>
    </div></Show>
  </section>;
}
