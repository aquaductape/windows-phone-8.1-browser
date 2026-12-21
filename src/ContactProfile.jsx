import {createSignal,For,onSettled,Show} from 'solid-js';
import Icon from './Icon.jsx';
import {attachControlContact} from './control-contact.js';
import {attachNativeScroll} from './native-scroll.js';
import {attachWheelSwipe} from './trackpad.js';
import {emailsOf,fullName,numbersOf,shortName} from './contacts.js';
import {placeCall} from './calls.js';
import './contact-profile.css';

const offline={title:"Can't connect",body:'We’re having trouble connecting right now. Try again in a little while.'};
// Native info rows (grey), in profile order. Dates are stored as M/D/YYYY.
const info=[['company','company'],['job','job title'],['office','office location'],['birthday','birthday'],['anniversary','anniversary'],['significant','significant other'],['children','children'],['notes','notes']];

// The contact card: a profile / connect pivot. Action rows are white with an accent detail line, info rows are grey.
export default function ContactProfile(props) {
  let root,scroller,bar,barTimer;
  const [pivot,setPivot]=createSignal(0),[expanded,setExpanded]=createSignal(false);
  const c=()=>props.contact,address=()=>{const a=c().address;return a&&Object.values(a).some(Boolean)&&a};
  onSettled(()=>{
    const contact=attachControlContact(root,'.cp-action,.app-command,.cp-pivot button'),scroll=attachNativeScroll(scroller,{appList:true,clip:true}),wheel=attachWheelSwipe(root,{disabled:e=>expanded()||!!e.target.closest('footer'),onEnd(t,v,d){if(d)setPivot(p=>p?0:1)}});
    return ()=>{contact();scroll();wheel();clearTimeout(barTimer)};
  });
  function indicator(){
    const {scrollTop,scrollHeight,clientHeight}=scroller;
    if(scrollHeight<=clientHeight+1)return;
    bar.style.height=clientHeight*clientHeight/scrollHeight+'px';
    bar.style.transform=`translateY(${scrollTop*clientHeight/scrollHeight}px)`;
    bar.dataset.on='';clearTimeout(barTimer);barTimer=setTimeout(()=>bar.removeAttribute('data-on'),700);
  }
  const action=(title,detail,run,lines)=><button class="cp-action" onClick={run}><b>{title instanceof Function?title():title}</b><For each={lines?lines():[detail]}>{line=><small>{line}</small>}</For></button>;
  const lines=a=>[(a.street||'').split('\n')[0],[[a.city,a.state].filter(Boolean).join(', '),a.zip].filter(Boolean).join('  ')].filter(Boolean);
  const call=n=>action('call '+n.kind,n.number,()=>placeCall(props.open,{contactId:c().id,name:shortName(c()),number:n.number,kind:n.kind}));
  const command=(icon,label,run)=><button class="app-command" aria-label={label} onClick={run}><span><Icon name={icon}/></span><Show when={expanded()}><small>{label}</small></Show></button>;
  return <section class="contact-profile" aria-label="Contact profile" ref={el=>{root=el}}>
    <header><p>{fullName(c()).toUpperCase()}</p><small>Microsoft account</small>
      <div class="cp-pivot" data-pivot={pivot()}><button aria-pressed={String(pivot()===0)} onClick={()=>setPivot(0)}>profile</button><button aria-pressed={String(pivot()===1)} onClick={()=>setPivot(1)}>connect</button></div>
    </header>
    <div class="cp-scroll" ref={el=>{scroller=el}} onScroll={indicator} hidden={pivot()===1}><div>
      <Show when={c().photo}><img class="cp-photo" src={c().photo} alt="" draggable="false"/></Show>
      {numbersOf(c()).map((n,i)=>[call(n),!i&&action('text','SMS',()=>props.open('thread',c().id))])}
      {emailsOf(c()).map(([,address])=>action('send email',address,()=>props.onNotice({title:'Microsoft account',body:'Sign in with a Microsoft account to send email.'})))}
      <Show when={address()}>{a=>action(()=>'map '+(a().type||'home')+' address','',()=>props.onNotice(offline),()=>lines(a()))}</Show>
      <Show when={c().website}>{action('view website',c().website,()=>props.open('browser'))}</Show>
      <For each={info}>{([key,label])=><Show when={c()[key]}><div class="cp-info"><b>{label}</b><small>{c()[key]}</small></div></Show>}</For>
    </div></div>
    <i class="cp-scrollbar" ref={el=>{bar=el}} aria-hidden="true"/>
    <footer class={['app-bar',{expanded:expanded()}]}><div class="app-bar-commands">
      {command('pin','pin to start',()=>setExpanded(false))}{command('link','link',()=>setExpanded(false))}{command('edit','edit',()=>props.open('editcontact',c().id))}
    </div><button class="ellipsis" aria-label="More options" aria-expanded={String(expanded())} onClick={()=>setExpanded(!expanded())}>•••</button></footer>
  </section>;
}
