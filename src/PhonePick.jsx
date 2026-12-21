import {createMemo,createSignal,For,onSettled,Show} from 'solid-js';
import {appCommand} from './Icon.jsx';
import {attachControlContact} from './control-contact.js';
import {contacts,contactById,fullName,hasNumber,numbersOf,shortName} from './contacts.js';
import {sortKey} from './PeopleSettings.jsx';
import ContactList from './ContactList.jsx';
import {addSpeedDial,placeCall} from './calls.js';
import './phone-pick.css';

// Phone's contact choosers (route 'pick-contact'): the phone book (detail 'call'), ADD TO SPEED DIAL ('speed-dial')
// and the number chooser ({id, purpose}) shown when the chosen contact has several numbers.
export default function PhonePick(props) {
  const detail=()=>props.detail,chooser=()=>typeof detail()==='object',purpose=()=>chooser()?detail().purpose:detail();
  const person=()=>chooser()&&contactById(detail().id);
  const items=createMemo(()=>contacts().filter(hasNumber).sort((a,b)=>sortKey(a).localeCompare(sortKey(b))));
  const [menu,setMenu]=createSignal(false);
  let root;
  onSettled(()=>attachControlContact(root,'.app-command:enabled,.phone-number-row'));
  function choose(contact,number) {
    const target={contactId:contact.id,name:shortName(contact),number:number.number,kind:number.kind};
    if(purpose()==='speed-dial'){addSpeedDial(target);props.onDone()}
    else placeCall(props.open,target);
  }
  function pick(contact) {
    const numbers=numbersOf(contact);
    if(numbers.length===1)choose(contact,numbers[0]);
    else props.open('pick-contact',{id:contact.id,purpose:purpose()});
  }
  return <div class="phone-pick" ref={el=>{root=el}}>
    <Show when={chooser()} fallback={<>
      <header class="message-caption" data-list-header>{purpose()==='call'?'CALL A CONTACT':'ADD TO SPEED DIAL'}</header>
      <Show when={items().length} fallback={<div class="message-no-contacts"><p>We couldn't find any contacts for that.</p><button onClick={()=>props.open('people')}>add some contacts</button></div>}>
        <div class="phone-pick-list"><ContactList items={items()} onSelect={pick}/></div>
      </Show>
      <footer class="app-bar message-bar" data-expanded={menu()||undefined}>
        <div class="app-bar-commands">{purpose()==='call'?'':appCommand('manage','select')}{appCommand('search','search',()=>props.open('contact-search'))}</div>
        <button class="message-more" aria-label="More options" aria-expanded={menu()} onClick={()=>setMenu(!menu())}/>
      </footer>
    </>}>
      <header class="phone-pick-title" data-list-header><h1>{person()&&fullName(person())}</h1><p>Microsoft account</p></header>
      <div class="phone-numbers"><For each={numbersOf(person()||{})}>{number=><button class="phone-number-row" data-list-item onClick={()=>choose(person(),number)}><b>{number.label}</b><small>{number.number}</small></button>}</For></div>
    </Show>
  </div>;
}
