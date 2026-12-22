import {createSignal, For, onSettled, Show} from 'solid-js';
import Icon from './Icon.jsx';
import {attachControlContact} from './control-contact.js';
import {attachWheelSwipe} from './trackpad.js';
import {flicked} from './release-velocity.js';
import {contactById,formatPhone} from './contacts.js';
import {callLog,setCallLog,speedDial,removeSpeedDial,placeCall,kindWord,callStamp} from './calls.js';
import './phone.css';
export {playPhoneEntry} from './phone-motion.js';

export default function Phone(props) {
  const [speed,setSpeed]=createSignal(false), [expanded,setExpanded]=createSignal(false), [editing,setEditing]=createSignal(false);
  const [drag,setDrag]=createSignal(null), [closing,setClosing]=createSignal(false);
  let root, origin, footer, closeTimer, barFrame;
  const reveal=()=>expanded()||drag()!==null||closing();
  // Labels and menu rows stay mounted while the bar shrinks back.
  function setBar(open,wasRevealed=reveal()) {
    clearTimeout(closeTimer);
    if(!open&&wasRevealed){setClosing(true);closeTimer=setTimeout(()=>setClosing(false),190)}
    setExpanded(open);
  }
  const dismiss=()=>{if(!expanded())return false;setBar(false);return true};
  onSettled(()=>{
    props.registerBack(dismiss);
    const commands=attachControlContact(root,'.phone-command',.68);
    const options=attachControlContact(root,'.phone-options button:enabled');
    const wheelSwipe=attachWheelSwipe(root,{disabled:e=>expanded()||!!e.target.closest('footer'),onEnd(t,v,d){if(d){setEditing(false);setSpeed(s=>!s)}}});
    // a7ac6314 drag 15: a finger pulled up from the collapsed bar raises its top edge to the finger (clamped to the
    // open height, ~55 ms behind); releasing settles open past halfway, closed otherwise.
    let bar,swallow=false;
    const scale=()=>root.clientWidth/480;
    function tick() {
      barFrame=requestAnimationFrame(now=>{
        if(!bar?.active)return;
        bar.top+=(bar.aim-bar.top)*(1-Math.exp(-(now-bar.at)/55));bar.at=now;
        setDrag(bar.top);tick();
      });
    }
    function down(e) {
      bar=null;swallow=false;
      if(e.isPrimary&&!e.button&&!expanded())bar={id:e.pointerId,y:e.clientY,active:false,top:72,aim:72,at:0};
    }
    function move(e) {
      if(bar?.id!==e.pointerId)return;
      if(!bar.active){
        if(bar.y-e.clientY<12*scale())return;
        bar.active=true;bar.at=performance.now();footer.setPointerCapture(e.pointerId);tick();
      }
      bar.aim=Math.min(327,Math.max(72,(root.getBoundingClientRect().bottom-e.clientY)/scale()));
    }
    function up(e) {
      if(bar?.id!==e.pointerId)return;
      const done=bar;bar=null;cancelAnimationFrame(barFrame);
      if(!done.active)return;
      swallow=true;setDrag(null);setBar(done.aim>199,true);
    }
    const click=e=>{if(swallow){swallow=false;e.stopPropagation();e.preventDefault()}};
    footer.addEventListener('pointerdown',down);footer.addEventListener('click',click,true);
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
    return ()=>{
      commands();options();wheelSwipe();props.registerBack(null);clearTimeout(closeTimer);cancelAnimationFrame(barFrame);
      window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
    };
  });
  function command(icon,name,label,action) {
    return <button class="phone-command" aria-label={name} onClick={()=>{setBar(false);action?.()}}>
      <span><Icon name={icon}/></span><Show when={reveal()}><small>{label}</small></Show>
    </button>;
  }
  const redial=({contactId,name,number,kind})=>placeCall(props.onOpen,{contactId,name,number,kind});
  function swipeEnd(e) {
    if(origin?.id!==e.pointerId)return;
    const dx=e.clientX-origin.x, dy=e.clientY-origin.y, native=dx*480/root.clientWidth, time=e.timeStamp-origin.time;
    origin=null;
    if((Math.abs(dx)>root.clientWidth*.14||flicked(e,native,native/time))&&Math.abs(dx)>Math.abs(dy)*1.4)setSpeed(!speed());
  }
  return <div class="native-phone" ref={el=>{root=el}} data-speed={speed()}
    onPointerDown={e=>{if(e.isPrimary&&!e.button&&!expanded()&&!e.target.closest('footer,button'))origin={x:e.clientX,y:e.clientY,id:e.pointerId,time:e.timeStamp}}}
    onPointerUp={swipeEnd} onPointerCancel={()=>{origin=null}}>
    <header><p>Phone</p><div><button class="selected" onClick={dismiss}>{speed()?'speed dial':'history'}</button><button onClick={()=>{setBar(false);setEditing(false);setSpeed(!speed())}}>{speed()?'history':'speed dial'}</button></div></header>
    <Show when={speed()?speedDial().length:callLog().length} fallback={<p class="native-phone-empty">{speed()?'Looking for quicker calling? Tap the plus sign to add someone to speed dial.':'Calls you make or receive will appear here. Tap the keypad icon to call someone.'}</p>}>
      <div class="native-phone-empty native-phone-list">
        <Show when={speed()} fallback={<For each={callLog()}>{call=><div class="phone-call">
          <button onClick={()=>redial(call)}><span>{call.name}</span><small>{[call.direction,kindWord(call.kind),callStamp(call.time)].filter(Boolean).join(', ')}</small></button>
          <Show when={call.contactId}><button class="phone-call-card" aria-label={'View '+call.name} onClick={()=>props.onOpen('person',call.contactId)}><img src="/native/phone/card.svg" alt="" draggable="false"/></button></Show>
        </div>}</For>}>
          <For each={speedDial()}>{entry=><button class="phone-speed" onClick={()=>editing()?removeSpeedDial(entry):redial(entry)}>
            <i style={{'background-image':contactById(entry.contactId)?.photo?`url(${contactById(entry.contactId).photo})`:undefined}}/><span><b>{entry.name}</b><small>{kindWord(entry.kind)}</small></span>
          </button>}</For>
        </Show>
      </div>
    </Show>
    <Show when={expanded()}><button class="phone-dismiss" aria-label="Dismiss phone menu" onClick={dismiss}/></Show>
    <footer data-expanded={expanded()} data-drag={drag()!==null} data-native-scroll style={drag()===null?undefined:{height:drag()/4.8+'cqw'}} ref={el=>{footer=el}}>
      <div>{command('voicemail','voicemail','voicemail')}{command('dialpad','keypad','keypad',props.openDialer)}{command('contactcard','contacts','phone book',()=>props.onOpen('pick-contact','call'))}
        {speed()?command('plus','add','add',()=>props.onOpen('pick-contact','speed-dial')):command('search','search','search',()=>props.onOpen('contact-search'))}</div>
      <button class="native-phone-more" aria-label="More options" aria-expanded={String(expanded())} onClick={()=>setBar(!expanded())}>•••</button>
      <Show when={reveal()}><section class="phone-options">
        <Show when={speed()}><button disabled={!speedDial().length} onClick={()=>{dismiss();setEditing(!editing())}}>edit</button></Show>
        <button onClick={()=>{dismiss();props.onOpen('phonesettings')}}>settings</button>
        <Show when={!speed()}><button disabled={!callLog().length} onClick={()=>{dismiss();setCallLog([])}}>delete all</button></Show>
      </section></Show>
    </footer>
  </div>;
}

const numbers='123456789*0#'.split(''), letters=['','ABC','DEF','GHI','JKL','MNO','PQRS','TUV','WXYZ','','+',''];
export function Dialer(props) {
  let root, pressed;
  onSettled(()=>attachControlContact(root,'button:enabled',.68));
  function enter(n) { props.setNumber(value=>value+n); }
  return <div class="native-dialer" ref={el=>{root=el}}>
    <header>Phone</header>
    <div class="dial-entry"><output aria-label="Phone number">{props.number}</output>
      <Show when={props.number}><button aria-label="Delete number" onClick={()=>props.setNumber(value=>value.slice(0,-1))}><Icon name="backspace"/></button></Show></div>
    <div class="dialpad">{numbers.map((n,i)=><button aria-label={`Dial ${n}`} data-symbol={n} onPointerDown={e=>{if(e.isPrimary&&!e.button){pressed=n;enter(n)}}}
      onKeyDown={()=>{pressed=null}} onClick={()=>{if(pressed!==n)enter(n);pressed=null}}><b>{n}</b><small>{letters[i]}</small></button>)}
      <button class="dial-call" disabled={!props.number} onClick={()=>{const number=formatPhone(props.number);placeCall(props.onOpen,{name:number,number})}}>call</button>
      <button class="dial-save" disabled={!props.number} onClick={()=>props.onOpen('newcontact',props.number)}><Icon name="save"/>save</button>
    </div>
  </div>;
}
