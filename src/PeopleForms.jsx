import {createSignal, onSettled, Show, untrack} from 'solid-js';
import Icon from './Icon.jsx';
import {attachControlContact} from './control-contact.js';
import {peopleFilter,setPeopleFilter} from './PeopleSettings.jsx';

// newcontact and editcontact are the lazy ContactForm; this file keeps ADD CONTACTS and FILTER CONTACTS.
export const peopleForms=['addcontacts','filtercontacts','newcontact','editcontact'];

export function PeopleForm(props) {
  let root;
  const [filter,setFilter]=createSignal({...untrack(peopleFilter)});
  const adding=untrack(()=>props.view)==='addcontacts';
  onSettled(()=>attachControlContact(root,'.setting-add-account,.app-command:enabled'));
  function save() {
    setPeopleFilter(filter());
    props.onBack();
  }
  const accountRow=(label,help,action)=><button class="setting-add-account" onClick={action}><span><Icon name="plus"/></span><div>{label}<small>{help}</small></div></button>;
  return <div class="people-form" ref={el=>{root=el}}>
    <header>{adding?'ADD CONTACTS':'FILTER CONTACTS'}</header>
    <div class="people-form-body">
      <Show when={adding}>{accountRow('add an account','set up email, contacts, and others',()=>props.onOpen('accounts'))}{accountRow('get apps','find apps that add contacts',()=>props.onOpen('store'))}</Show>
      <Show when={!adding}>
        <div class="setting-field setting-switch-field"><label>Hide contacts without phone numbers</label><span>{filter().number?'On':'Off'}</span><button class={['setting-switch',{'is-on':filter().number}]} role="switch" aria-label="Hide contacts without phone numbers" aria-checked={filter().number} onClick={()=>setFilter({...filter(),number:!filter().number})}><i/></button></div>
        <p class="setting-caption">Shows only the contacts you can call or text. You can still find the rest by searching.</p>
        <p>show contacts from my</p><label><input type="checkbox" checked={filter().account} onChange={e=>setFilter({...filter(),account:e.currentTarget.checked})}/> Microsoft account</label>
      </Show>
    </div>
    <Show when={!adding}><footer class="app-bar"><div class="app-bar-commands">
      <button class="app-command" aria-label="Save" onClick={save}><span><Icon name="check"/></span></button>
      <button class="app-command" aria-label="Cancel" onClick={props.onBack}><span><Icon name="close"/></span></button>
    </div></footer></Show>
  </div>;
}
