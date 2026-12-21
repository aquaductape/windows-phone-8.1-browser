import {For,Show} from 'solid-js';
import {shortName} from './contacts.js';
import {sortKey} from './PeopleSettings.jsx';

// The native People list: an accent letter tile above each group, then a grey square (or the photograph) and the name.
// Used by the People hub, CALL A CONTACT, ADD TO SPEED DIAL and the Messaging contact chooser.
export const letterOf=c=>(sortKey(c)[0]||'#').toLowerCase();
export default function ContactList(props){
  const list=()=>props.items;
  return <div class="people-contact-list"><For each={list()}>{(person,index)=><>
    <Show when={index()===0||letterOf(list()[index()-1])!==letterOf(person)}><button class="people-contact-letter" aria-label={'Jump to '+letterOf(person)} onClick={()=>props.onLetter?.()}>{letterOf(person)}</button></Show>
    <button class="people-contact" onClick={()=>props.onSelect?.(person)}><span class="people-avatar" style={person.photo?{'background-image':`url(${person.photo})`}:{}}/><span>{props.label?props.label(person):shortName(person)}</span></button>
  </>}</For></div>;
}
