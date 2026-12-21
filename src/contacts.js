import {createSignal} from 'solid-js';
import {people as seeds} from './data.js';

// The emulator ships with no contacts. The seeded names exist only in the `?demo=sample` library.
export const sampleContacts=new URLSearchParams(location.search).get('demo')==='sample';
const [added,setAdded]=createSignal([]);
export const contacts=()=>sampleContacts?[...seeds.filter(s=>!added().some(c=>c.id===s.id)),...added()]:added();
export const contactById=id=>contacts().find(p=>p.id===id);

// Contact fields: title first middle last suffix nick company, phones [[kind,number]], emails [[kind,address]],
// ringtone, textTone, address {street,city,state,zip,country,type}, website, birthday/anniversary 'M/D/YYYY',
// significant, children, office, job, notes, photo. `name` is the list name (no middle name); `phone` and
// `otherPhone` mirror the first two numbers for Messaging.
export const phoneKinds=['mobile','mobile 2','home','home 2','work','work 2','company','pager','home fax','work fax'];
export const emailKinds=['personal','work','other'];
export const phoneLabel=kind=>/fax|pager/.test(kind)?kind[0].toUpperCase()+kind.slice(1):kind[0].toUpperCase()+kind.slice(1)+' phone';
export const emailLabel=kind=>kind[0].toUpperCase()+kind.slice(1)+' email';
export const formatPhone=text=>{
  const digits=(text||'').replace(/\D/g,'');
  return digits.length===10?`(${digits.slice(0,3)}) ${digits.slice(3,6)}-${digits.slice(6)}`:digits.length===7?`${digits.slice(0,3)}-${digits.slice(3)}`:(text||'').trim();
};
export const shortName=c=>c.first===undefined?c.name:[c.title,c.first,c.last,c.suffix].filter(Boolean).join(' ');
export const fullName=c=>c.first===undefined?c.name:[c.title,c.first,c.middle,c.last,c.suffix].filter(Boolean).join(' ');
const named=c=>shortName(c)||c.company||c.nick||'';
// Callable numbers in form order: [{kind, number, label}] — label is "mobile phone"-style, call is "call mobile"-style.
export const numbersOf=c=>(c.phones||[['mobile',c.phone],['work',c.otherPhone]]).filter(([,n])=>n).map(([kind,number])=>({kind,number,label:phoneLabel(kind).toLowerCase()}));
export const emailsOf=c=>(c.emails||(c.email?[['personal',c.email]]:[])).filter(([,a])=>a);
export const hasNumber=c=>numbersOf(c).length>0;
export const initialsOf=name=>name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();

export function addContact(fields,color){
  const id=crypto.randomUUID(),contact=build({...fields,id,color});
  setAdded(items=>[...items,contact]);
  return id;
}
// An edited sample contact becomes a stored copy that replaces the seed.
export function updateContact(id,fields){setAdded(items=>items.some(c=>c.id===id)?items.map(c=>c.id===id?build({...c,...fields}):c):[...items,build({...seeds.find(c=>c.id===id),...fields})])}
function build(fields){
  const phones=(fields.phones||[]).filter(([,n])=>n&&n.trim()).map(([kind,n])=>[kind,formatPhone(n)]);
  const c={...fields,phones,emails:(fields.emails||[]).filter(([,a])=>a&&a.trim())};
  c.name=named(c)||phones[0]?.[1]||c.emails[0]?.[1]||'';c.full=fullName(c)||c.name;c.initials=initialsOf(c.name);
  c.phone=phones[0]?.[1];c.otherPhone=phones[1]?.[1];c.email=c.emails[0]?.[1];
  return c;
}
// Development and tests only (folded out of production): create or edit contacts without driving the form.
if(import.meta.env.DEV)globalThis.__contacts={addContact,updateContact};
