import { createSignal, onSettled, Show } from 'solid-js';
import { Portal } from '@solidjs/web';
import { createFieldKeyboard, FieldKeyboard, clearance } from './field-keyboard.jsx';
import { shortName } from './contacts.js';

const [sortBy, setSortBy] = createSignal(0);
const [displayBy, setDisplayBy] = createSignal(0);
export const [peopleFilter,setPeopleFilter]=createSignal({number:true,account:true});
export function contactName(person) {
  if(!displayBy())return shortName(person);
  const named=person.first===undefined,last=named?person.name.split(' ').at(-1):person.last;
  const rest=named?person.name.split(' ').slice(0,-1).join(' '):[person.title,person.first].filter(Boolean).join(' ');
  return last&&rest?last+', '+rest+(person.suffix?' '+person.suffix:''):shortName(person);
}
export function sortKey(person) {
  const named=person.first===undefined;
  return (sortBy()?named?person.name.split(' ').at(-1):person.last||person.first:named?person.name:person.first)||shortName(person);
}
export const sortName=sortKey;

const [location,setLocation] = createSignal(false), [saveSearch,setSaveSearch] = createSignal(false);
export const radioGroup=(title,items,value,select)=><div class="setting-field people-radio" role="radiogroup" aria-label={title}>
  <label>{title}</label>{items.map((item,i)=><button data-list-item role="radio" aria-checked={String(value()===i)} onClick={()=>select(i)}><i/>{item}</button>)}</div>;
export default function PeopleSettings(props) {
  return <>
    <div class="settings-native-list">{[['add contacts','set up accounts and social apps','addcontacts'],['filter contact list',"pick which accounts you'll see",'filtercontacts'],['import from SIM','copy contacts from your SIM']].map(([name,help,route])=><button data-list-item onClick={()=>route?props.onOpen(route):props.onNotice({title:name,body:'No contacts are available on this SIM.'})}><b>{name}</b><small>{help}</small></button>)}</div>
    {radioGroup('Sort list by',['First name','Last name'],sortBy,setSortBy)}
    {radioGroup('Display names by',['First Last','Last, First'],displayBy,setDisplayBy)}
    {props.toggle('Use my location',location(),()=>setLocation(!location()))}
    <p class="setting-caption">Uses your location to let you find nearby places and check in.</p>
    {props.check('Save check-in searches and locations with my Microsoft account to improve search results',saveSearch(),()=>setSaveSearch(!saveSearch()))}
    <button class="setting-link" onClick={()=>props.onOpen('browser')}>Privacy Statement</button>
  </>;
}

const [defaultMailbox,setDefaultMailbox]=createSignal(true),[mailbox,setMailbox]=createSignal('+1 (425) 444-9999');
const [forward,setForward]=createSignal(false),[reply,setReply]=createSignal(true),[caller,setCaller]=createSignal('everyone');
export function PhoneSettings(props) {
  // The voicemail number takes the phone keypad at the foot of the page, which pans up until the field clears it.
  let mailboxField, board, page, offset = 0;
  const pan = by => { offset = by; if (!page) return; page.style.setProperty('--keyboard-pan', offset); page.toggleAttribute('data-keyboard-pan', offset > 0); };
  const kb = createFieldKeyboard({ onOpen: el => { page = el.closest('.native-settings'); if (board) pan(offset + clearance(el, board)); }, onClose: () => pan(0) });
  onSettled(() => { props.registerBack?.(() => { if (!kb.active()) return false; kb.close(); return true; }); return () => { kb.close(); props.registerBack?.(null); }; });
  return <>
    <div class="setting-field"><label>My phone number</label><span>+1 (425) 001-0001</span></div>
    {props.toggle('Use default voicemail number',defaultMailbox(),()=>setDefaultMailbox(!defaultMailbox()))}
    <input class="phone-mailbox" type="tel" aria-label="Voicemail number" disabled={defaultMailbox()} value={mailbox()} ref={el => { mailboxField = el; }} {...kb.bind({ mode: 'phone' }, e => setMailbox(e.currentTarget.value))}/>
    {props.choice('Show my caller ID to',caller(),()=>props.choose('SHOW MY CALLER ID TO',['everyone','no one','my contacts'],setCaller))}
    {props.toggle('Call forwarding',forward(),()=>setForward(!forward()))}
    {props.toggle('Text reply',reply(),()=>setReply(!reply()))}
    <Show when={kb.active()}><Portal mount={mailboxField.closest('.native-settings')}><FieldKeyboard keyboard={kb} class="settings-keyboard" ref={el => { board = el; }}/></Portal></Show>
  </>;
}
