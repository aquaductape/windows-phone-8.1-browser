import {For,Show,Switch,Match,createSignal,onSettled} from 'solid-js';
import Icon,{appCommand} from './Icon.jsx';
import {attachControlContact} from './control-contact.js';
import {attachWheelSwipe} from './trackpad.js';
import {flicked} from './release-velocity.js';
import {emptyPictures} from './data.js';
import './messaging.css';

export function MessageBar(props){
 let bar;
 onSettled(()=>attachControlContact(bar,'.app-command:enabled,.message-menu-row'));
 const command=(icon,label,click,disabled)=>appCommand(icon,label,click,undefined,disabled);
 return <footer class="app-bar message-bar" data-expanded={props.menu?props.view==='messages'?'menu':'':undefined} ref={el=>{bar=el}} onPointerDown={e=>{if(props.view==='compose')e.preventDefault()}}>
  <div class="app-bar-commands"><Switch>
   <Match when={props.view==='messages'}>{command('plus','new',()=>props.open('compose'))}{command('manage','select',props.select,props.empty)}{command('search','search',()=>props.open('message-search'))}</Match>
   <Match when={props.view==='message-drafts'}>{command('manage','select',undefined,true)}</Match>
   <Match when={props.view==='pick-contact'}>{command('manage','select',undefined,true)}{command('search','search',()=>props.open('contact-search'))}</Match>
   <Match when={true}>{command('send','send',props.send,props.sendDisabled)}{command('attach','attach',()=>props.open('message-attach'))}{command('microphone','speak',props.speak)}</Match>
  </Switch></div>
  <button class="message-more" aria-label="More options" aria-expanded={!!props.menu} onClick={props.more}/>
  <Show when={props.menu&&props.view==='messages'}><div class="message-menu">
   <button class="message-menu-row" onClick={()=>props.open('message-settings')}>settings</button>
   <button class="message-menu-row" onClick={()=>props.open('message-drafts')}>drafts</button>
  </div></Show>
 </footer>;
}

const [messagePrefs,setMessagePrefs]=createSignal({backup:false,sms:false,mms:false,ack:true,group:true,span:'the last month'});
export function MessageSettings(props){
 const prefs=messagePrefs;
 const edit=(key,value)=>setMessagePrefs(v=>({...v,[key]:value}));
 const toggle=(label,key)=>props.toggle(label,prefs()[key],()=>edit(key,!prefs()[key]));
 return <div class="message-settings-body">
  {toggle('Text message backup','backup')}
  <div class="setting-field message-download"><label>Download messages from</label><button class="setting-choice" disabled={!prefs().backup} onClick={()=>props.choose('DOWNLOAD MESSAGES FROM',['the last month','the last year','any time'],x=>edit('span',x))}>{prefs().span}</button></div>
  {toggle('SMS delivery confirmation','sms')}{toggle('MMS delivery confirmation','mms')}{toggle('Send MMS acknowledgement','ack')}
  <p class="setting-caption">Lets sender know that you received the MMS.</p>
  {toggle('Group text','group')}
  <p class="setting-caption">Keeps replies in one thread using MMS. When you respond, you'll be sending an MMS message to a group of recipients and may incur additional charges.</p>
  <div class="setting-field sms-center"><label>SMS center number</label><button class="outline-button">4259999999</button></div>
  <p class="setting-caption">This is used to send and receive messages. Check with your mobile operator before changing it.</p>
 </div>
}

export function AttachMenu(props){
 let root;
 onSettled(()=>attachControlContact(root,'button'));
 return <section class="message-attach" ref={el=>{root=el}}><header>ATTACH SOMETHING</header>
  <div><For each={['picture','video','my location','voice note','contact']}>{label=><button onClick={()=>props.choose(label)}>{label}</button>}</For></div>
 </section>;
}

export function PictureChooser(props){
 const [pivot,setPivot]=createSignal(0);
 const labels=['all','albums','favorites'];
 let root,start;
 onSettled(()=>attachWheelSwipe(root,{disabled:()=>!!props.video,onEnd(t,v,d){if(d)setPivot(p=>(p+(d>0?1:2))%3)}}));
 return <section class="message-picture" ref={el=>{root=el}} onPointerDown={e=>{start=e}} onPointerUp={e=>{const dx=e.clientX-start?.clientX,native=dx*480/root.clientWidth;if(!props.video&&(Math.abs(dx)>70||flicked(e,native,native/(e.timeStamp-start?.timeStamp))))setPivot((pivot()+(dx<0?1:2))%3)}}>
  <header>{props.video?'CHOOSE VIDEO':'CHOOSE PICTURE'}</header><nav><For each={props.video?['all']:labels}>{(_,i)=><button class={{selected:i()===0}} onClick={()=>setPivot((pivot()+i())%3)}>{labels[(pivot()+i())%3]}</button>}</For></nav>
  <Show when={pivot()===0}><p>{emptyPictures}</p></Show>
  <Show when={!props.video}><footer><button class="picture-camera" aria-label="camera" onClick={()=>props.open('camera')}><Icon name="camera"/></button><span aria-hidden="true"/></footer></Show>
 </section>;
}
