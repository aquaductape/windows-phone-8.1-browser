import {For,Show,createSignal,onSettled} from 'solid-js';
import {attachNativeScroll} from './native-scroll.js';
import {attachPan} from './calendar-scroll.js';
import {calendarName,clockText,dateOf,durationText,endText,longDate,occurrences,reminderOf,reminders,statusOf,statuses} from './calendar-events.js';
import {today} from './demo-date.js';

const same=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();
const tomorrow=()=>new Date(today.getFullYear(),today.getMonth(),today.getDate()+1);
// Native NEW EVENT shows "today"/"tomorrow" in the Date field, and EVENT DETAILS "Today"/"Tomorrow" (2026-12-12 phone).
const relative=date=>same(date,today)?'today':same(date,tomorrow())?'tomorrow':'';
export const dateText=date=>relative(date)||longDate(date);
const detailsDate=date=>{const word=relative(date);return word?word[0].toUpperCase()+word.slice(1):longDate(date)};

/** NEW EVENT / EDIT EVENT. Subject and Location are text inputs made by the host (soft keyboard); the rest are selectors. */
export function EventForm(props){
  const e=props.event,timed=()=>!e().allDay,full=()=>props.edit||props.details();
  const [statusOpen,setStatusOpen]=createSignal(false);
  let scroller;onSettled(()=>attachPan(scroller));
  const select=(label,text,kind,cls)=><><label class={['calendar-event-label',cls]} onClick={()=>props.open(kind)}>{label}</label><button class="calendar-field-selector" aria-label={label} onClick={()=>props.open(kind)}>{text()}</button></>;
  return <div class="calendar-form-page" ref={props.pageRef} style={{translate:props.panned()?`0 ${-props.panned()/4.8}cqw`:undefined}}>
    <header><h1>{props.edit?'EDIT EVENT':'NEW EVENT'}</h1><p>{calendarName}</p></header>
    <div class="calendar-form-scroller" ref={el=>{scroller=el}}><div class="calendar-event-form"><div class="calendar-event-fields">
      {props.input('subject','Subject')}{props.input('location','Location')}
      {select('Date',()=>dateText(dateOf(e())),'date')}
      <Show when={timed()||!full()}>{select('Time',()=>timed()?clockText(e().time):'all day','time',['calendar-time-label',{'calendar-time-details':full()}])}</Show>
      <Show when={!full()}><button class="calendar-more-details" onClick={()=>props.setDetails(true)}>more details</button></Show>
      <Show when={full()}><div class="calendar-extra-details">
        {select('How long',()=>durationText(e()),'length')}{select('Reminder',()=>reminders[reminderOf(e())],'reminder')}{select('Occurs',()=>occurrences(dateOf(e()))[e().occurs],'occurs')}
        <Show when={!props.edit}><label class="calendar-event-label calendar-calendar-label">Calendar</label><button class="calendar-field-selector calendar-calendar-select" aria-label="Calendar"><i/>{e().calendar}</button></Show>
        <label class="calendar-event-label calendar-status-label">Status</label>
        <Show when={statusOpen()} fallback={<button class="calendar-field-selector" aria-label="Status" onClick={()=>setStatusOpen(true)}>{statuses[statusOf(e())]}</button>}>
          <div class="calendar-status-list" role="listbox" aria-label="Status">{statuses.map((name,i)=><button role="option" aria-selected={statusOf(e())===i} onClick={()=>{props.choose('status',i);setStatusOpen(false)}}>{name}</button>)}</div></Show>
        <label class="calendar-event-label calendar-attendees-label">Attendees</label><button class="calendar-field-selector calendar-attendees" aria-label="Attendees" onClick={()=>props.open('attendees')}>add someone</button>
        <button class="calendar-private" role="checkbox" aria-checked={String(e().private)} onClick={()=>props.set('private',!e().private)}><i>{e().private&&'✓'}</i>Private</button>
        <label class="calendar-event-label calendar-description-label">Description</label>{props.input('description','Description',true)}
      </div></Show>
    </div></div></div>
  </div>;
}

/** Full-screen "CHOOSE AN ITEM" list; picking returns immediately. */
export function ChooseItem(props){
  let scroller;
  onSettled(()=>{const detach=attachNativeScroll(scroller);return detach});
  return <section class="calendar-choose" aria-label="Choose an item"><h2>CHOOSE AN ITEM</h2>
    <div class="calendar-choose-list" ref={el=>{scroller=el}}><div>{props.items.map((text,i)=><button role="option" aria-selected={i===props.selected} class={{chosen:i===props.selected}} onClick={()=>props.onPick(i)}>{text}</button>)}</div></div></section>;
}

export function Attendees(){
  return <section class="calendar-attendees-page" data-native-scroll="" aria-label="Meeting attendees"><h1>MEETING ATTENDEES</h1>
    {['required','optional'].map(name=><><h2>{name}</h2><button class="calendar-add-someone"><i/>add someone</button></>)}</section>;
}

export function EventDetails(props){
  const event=props.event,date=()=>dateOf(event());
  return <section class="calendar-details" data-native-scroll="" aria-label="Event details" ref={props.pageRef}><h1>EVENT DETAILS</h1>
    <h2>{event().subject}</h2>
    <p class="calendar-details-when">{detailsDate(date())}<Show when={!event().allDay}><br/>{`${clockText(event().time)} - ${endText(event())}`}</Show></p>
    <Show when={event().location}><p class="calendar-details-row"><span>Location:</span> {event().location}</p></Show>
    <p class="calendar-details-row"><span>Calendar:</span> {event().calendar}</p>
    <p class="calendar-details-row"><span>Reminder:</span> {reminders[reminderOf(event())]}</p>
    <Show when={event().description}><p class="calendar-details-note">{event().description}</p></Show>
  </section>;
}

/** The selected day's events under an expanded week cell. */
export function DayEvents(props){
  return <For each={props.items} fallback={<p>no events</p>}>{event=><button class="calendar-event-row" data-all-day={event.allDay?'':undefined} onClick={e=>props.onOpen(event,e.currentTarget)}>
    <Show when={!event.allDay}><time>{clockText(event.time)}</time></Show><span><b>{event.subject}</b><Show when={!event.allDay}><small>{durationText(event)}</small></Show></span></button>}</For>;
}
