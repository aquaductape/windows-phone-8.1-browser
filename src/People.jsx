import {microsoftAccountPrompt} from './account-prompt.js';
import { createMemo, createSignal, onSettled, Show, untrack } from 'solid-js';
import Icon from './Icon.jsx';
import { attachSpring } from './spring.js';
import { attachWheelSwipe } from './trackpad.js';
import { createNativeScale } from './native-scale.js';
import { attachControlContact } from './control-contact.js';
import { prefersReducedMotion } from './motion-math.js';
import { contactName, sortKey, peopleFilter } from './PeopleSettings.jsx';
import { hasNumber } from './contacts.js';
import ContactList from './ContactList.jsx';
import './people.css';

const roomPages = [
  ['', 'Invite someone to your room to set it up. Then you can privately share a calendar, photos, group chat, and notes, all right here!'],
  ['CHAT', "Who's making dinner? Will you be home late? Group chat keeps everyone in the loop."],
  ['CALENDAR', 'Get everyone on the same page with a synced calendar the whole family can see and update.'],
  ['PHOTOS', "Here's where everyone in the room can add photos and videos for all to enjoy."],
  ['NOTES', "Don’t forget the milk! Use shared notes to keep track of everything from grocery lists to family trips."]
];
const paneWidth = 432;
// Resting title offsets and the cyclic title period, measured from People swipes.


const headingDragRatio = .072;
const ease = t => (Math.exp(-7 * t) - Math.exp(-5.6)) / (1 - Math.exp(-5.6));

export default function People(props) {
  const room=!!untrack(()=>props.room);
  const sections=room?roomPages.map(([label])=>label):['CONTACTS','WHAT’S NEW','ROOMS'];
  const titleSlots=room?[0,-36,-72,-108,-145]:[0,-47,-93];
  const titlePeriod=room?1008:728, count=sections.length;
  const relative=(index,current)=>(index-current+count+1)%count-1;
  // A Start or App list launch re-bases the panorama: the section shown then becomes
  // the first title position and the cycle continues from it.
  let base=0;
  const order=index=>(index-base+count)%count;
  const hubTitle=room?'Family Room':'people';
  const [page, setPage] = createSignal(0);
  const [roomBar,setRoomBar]=createSignal(true);
  const [menu, setMenu] = createSignal(false), [adding, setAdding] = createSignal(false);
  const sorted = createMemo(() => (props.people || []).filter(p => peopleFilter().account && (!peopleFilter().number || hasNumber(p))).sort((a, b) => sortKey(a).localeCompare(sortKey(b))));
  function open(name) { setMenu(false); props.onOpen(name); }
  const scrollers = [], panes = [];
  let hub, panels, title, copies, gesture, frame, barTimer, landing, offset = 0, titleOffset = 0, suppressUntil = 0;
  const scale=createNativeScale(()=>hub);

  function paint() {
    const ratio = scale(), current = page();
    if(room){
      const x=(offset*.30-current*129.5)*ratio+'px';
      hub.style.backgroundPositionX=x;
      if(hub.closest('.route-session[data-active=true]'))hub.closest('.display').style.setProperty('--room-tray-x',x);
    }
    panels.style.transform = `translate3d(${offset * ratio}px,0,0)`;
    title.style.transform = `translate3d(${titleOffset * ratio}px,0,0)`;
    copies.children[0].hidden = titleOffset <= 250;
    copies.children[1].hidden = titleOffset >= -250;
    copies.style.transform = title.style.transform;
    // Move the off-screen pane early enough to reveal the next heading.
    for (let i = 0; i < panes.length; i++) {
      const slot = relative(i, current);
      panes[i].style.left = slot === -1 && offset < -paneWidth / 2 ? '200%' :
        slot === 1 && offset > paneWidth / 2 ? '-200%' : '';
    }
  }
  function moveTo(next) {
    cancelAnimationFrame(frame);
    clearTimeout(barTimer);
    frame = undefined;
    const current = page(), direction = relative(next, current);
    const target = -direction * paneWidth;
    const from = offset, fromTitle = titleOffset;
    const targetTitle = titleSlots[order(next)] + (order(next) - order(current) - direction) / count * titlePeriod;
    const commit = () => {
      setPage(next);
      if(room)setRoomBar(next===0);
      offset = 0;
      titleOffset = titleSlots[order(next)];
      paint();
    };
    if (prefersReducedMotion()) {
      commit(); return;
    }
    // c1fc01fa: the ellipsis survives the held swipe, disappears 71 ms
    // after release, and returns 136 ms into the wrap back to the intro.
    if(room)barTimer=setTimeout(()=>setRoomBar(next===0),next===0?136:71);
    const started = performance.now();
    function tick(now) {
      const t = Math.max(0, (now - started) / 1000);
      if (t >= .8) {
        frame = undefined;
        commit();
        return;
      }
      const remaining = ease(t);
      offset = target + (from - target) * remaining;
      titleOffset = targetTitle + (fromTitle - targetTitle) * remaining;
      paint();
      frame = requestAnimationFrame(tick);
    }
    landing = next;
    frame = requestAnimationFrame(tick);
  }
  // Reopening from a Start tile or the App list restores the section but starts the
  // title cycle over at that section. Back and Recents resume without calling this.
  function rebase() {
    const current = frame === undefined ? page() : landing;
    cancelAnimationFrame(frame);
    frame = undefined;
    setPage(current);
    base = current;
    offset = 0;
    titleOffset = 0;
    paint();
  }
  onSettled(() => {
    if(!room)props.registerLaunch?.(rebase);
    const contact = attachControlContact(hub,'.people-empty>button:enabled,.people-filter-note>button,.people-contact,.people-contact-letter,.people-family-room:is(button),.app-command,.room-invite,.more-options>button');
    props.registerBack?.(()=>{if (adding()) { setAdding(false); return true }if (!menu()) return false; setMenu(false); return true});
    const detach = scrollers.map(el => attachSpring(el));
    let wOrigin = 0, wHeading = 0;
    detach.push(attachWheelSwipe(hub, {
      capture: true,
      disabled: e => adding() || menu() || !!e.target.closest('.people-bottom-bar,.people-add-new,input,textarea'),
      onStart() {
        if (Math.abs(offset) > paneWidth / 2) {
          const direction = -Math.sign(offset), previous = page(), next = (previous + direction + count) % count;
          setPage(next); offset += direction * paneWidth;
          titleOffset -= (order(next) - order(previous) - direction) / count * titlePeriod;
        }
        wOrigin = offset; wHeading = titleOffset;
        cancelAnimationFrame(frame); frame = undefined;
      },
      onMove(total) {
        offset = Math.max(-paneWidth, Math.min(paneWidth, wOrigin + total / scale()));
        titleOffset = wHeading + (offset - wOrigin) * headingDragRatio;
        paint();
      },
      onEnd(total, velocity, direction) {
        moveTo(direction ? (page() + (direction > 0 ? 1 : count - 1)) % count : page());
      },
      onCancel() { moveTo(page()); }
    }));
    function down(event) {
      if (!event.isPrimary || event.button !== 0) return;
      suppressUntil = 0;
      if (event.target.closest('.people-bottom-bar,.people-add-new,input,textarea')) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false,
        room:room||!!event.target.closest('.people-family-room'),lagFrames:[],
        lastX: event.clientX, lastTime: event.timeStamp, velocity: 0 };
    }
    function move(event) {
      if (gesture?.id !== event.pointerId) return;
      const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
      if (!gesture.active) {
        if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.1) { gesture = null; return; }
        // 5e5a6009 consumes the first 62 device pixels. Its next two
        // displacements of 241 and 365 move the Rooms heading by 179 and 303.
        const slop=(gesture.room?62:12)*scale();
        if (Math.abs(dx) <= slop || Math.abs(dx) < Math.abs(dy) * 1.15) return;
        // A second swipe can arrive on a visually settled page while its
        // previous tail is finishing. Rebase around the displayed pane.
        if(Math.abs(offset)>paneWidth/2){
          const direction=-Math.sign(offset),previous=page(),next=(previous+direction+count)%count;
          setPage(next);offset+=direction*paneWidth;
          titleOffset-=(order(next)-order(previous)-direction)/count*titlePeriod;
        }
        gesture.origin = offset;
        gesture.heading = titleOffset;
        gesture.slop=gesture.room?Math.sign(dx)*62:0;
        cancelAnimationFrame(frame); frame = undefined; gesture.active = true;
        hub.setPointerCapture(event.pointerId);
      }
      event.preventDefault(); event.stopPropagation();
      const now = event.timeStamp, ratio = scale();
      if (now > gesture.lastTime) gesture.velocity = (event.clientX - gesture.lastX) / ratio / (now - gesture.lastTime);
      gesture.lastX = event.clientX; gesture.lastTime = now;
      const drag=gesture;
      function present(x){
        offset=Math.max(-paneWidth,Math.min(paneWidth,drag.origin+x/ratio-drag.slop));
        titleOffset=drag.heading+(offset-drag.origin)*headingDragRatio;paint();
      }
      if(drag.room){
        drag.lagFrames.push([event.timeStamp+32,dx]);
        if(frame===undefined){
          const update=now=>{
            while(drag.lagFrames.length&&drag.lagFrames[0][0]<=now)present(drag.lagFrames.shift()[1]);
            frame=drag.lagFrames.length?requestAnimationFrame(update):undefined;
          };
          frame=requestAnimationFrame(update);
        }
      }else present(dx);
    }
    function up(event) {
      if (gesture?.id !== event.pointerId) return;
      const drag = gesture; gesture = null;
      if (!drag.active) return;
      event.preventDefault(); event.stopPropagation();
      if (hub.hasPointerCapture(event.pointerId)) hub.releasePointerCapture(event.pointerId);
      suppressUntil = performance.now() + 400;
      const velocity = event.timeStamp - drag.lastTime < 90 ? drag.velocity : 0;
      const advance = Math.abs(offset) > (drag.room?paneWidth/2:108) || Math.abs(velocity) > .35;
      const direction = Math.sign(offset || velocity);
      moveTo(advance ? (page() + (direction < 0 ? 1 : count-1)) % count : page());
    }
    function cancel(event) {
      // A finger starts out captured by the button under it; the hub taking over is not a cancel.
      if (event.type === 'lostpointercapture' && event.target !== hub) return;
      if (!gesture || event.pointerId !== undefined && gesture.id !== event.pointerId) return;
      const drag = gesture;
      gesture = null;
      if (drag.active) moveTo(page());
    }
    function click(event) {
      if (performance.now() >= suppressUntil) return;
      event.preventDefault(); event.stopImmediatePropagation();
    }
    hub.addEventListener('pointerdown', down);
    hub.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', cancel);
    hub.addEventListener('lostpointercapture', cancel);
    hub.addEventListener('click', click, true);
    const resize=new ResizeObserver(()=>{if(hub.clientWidth>0)paint()});
    resize.observe(hub);
    return () => {
      contact();props.registerBack?.(null);if(!room)props.registerLaunch?.(null);
      cancelAnimationFrame(frame);clearTimeout(barTimer);resize.disconnect();detach.forEach(fn => fn());
      hub.removeEventListener('pointerdown', down); hub.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', cancel); hub.removeEventListener('lostpointercapture', cancel);
      hub.removeEventListener('click', click, true);
    };
  });

  const command = (name, label, action) => <button class="app-command" aria-label={label} onClick={action}>
    <span><Icon name={name}/></span><small>{label}</small>
  </button>;

  return <section class={['people-hub',{'family-room-view':room}]} aria-label={room?hubTitle:'People'} ref={el => { hub = el; }}>
    <div class="people-title-motion">
      <h1 ref={el => { title = el; }}>{hubTitle}</h1>
      <div class="people-title-copies" ref={el => { copies = el; }} aria-hidden="true">
        {[-1, 1].map(direction => <span hidden style={{ left: `${direction * titlePeriod / 4.8}cqw` }}>{hubTitle}</span>)}
      </div>
    </div>
    <div class="people-body-motion">
      <div class="people-panel-track" ref={el => { panels = el; }}>
        {sections.map((label, index) => <section class="people-pane" style={{ '--people-slot': relative(index, page()) }} aria-label={label} aria-hidden={page() !== index ? 'true' : 'false'} ref={el => { panes[index] = el; }}>
          <button class="people-section-tab" aria-current={page() === index ? 'page' : undefined} onClick={() => moveTo(index)}>{label}</button>
          <div class="people-pane-scroll" ref={el => { scrollers[index] = el; }}>
            <div class="scroll-surface">
              <Show when={room}><div class="room-intro"><p>{roomPages[index][1]}</p><button class="room-invite" onClick={()=>props.onNotice(microsoftAccountPrompt(open))}>invite someone</button></div></Show>
              <Show when={!room && index === 0}>
                <Show when={sorted().length} fallback={<div class="people-empty"><button onClick={()=>open('addcontacts')}>set up account</button><button disabled>import contacts from SIM</button></div>}>
                  <p class="people-filter-note">showing <button onClick={()=>open('filtercontacts')}>{peopleFilter().number?'contacts with phone numbers':'all contacts'}</button></p>
                  <ContactList items={sorted()} label={contactName} onSelect={person => props.onPerson?.(person.id)} onLetter={() => props.onSearch?.()}/>
                </Show>
              </Show>
              <Show when={!room && index === 1}><div class="people-empty"><button onClick={()=>open('addcontacts')}>set up account</button></div></Show>
              <Show when={!room && index === 2 && props.hasRoom}><div class="people-room-list"><button class="people-family-room" data-fixed-contact onClick={()=>open('familyroom')}>
                <img src="/native/family-room.webp" alt="" draggable="false"/><span>Family Room</span>
              </button></div></Show>
            </div>
          </div>
        </section>)}
      </div>
    </div>
    <div class="people-intro-room people-family-room" aria-hidden="true">
      <img src="/native/family-room.webp" alt="" draggable="false"/><span>Family Room</span>
    </div>
    <div class="people-intro-room-label" aria-hidden="true">ROOMS</div>
    <Show when={adding()}><section class="people-add-new" aria-label="Add new"><p>ADD NEW</p>
      <div><b>Room</b><small>Chat and share with family and friends.</small></div><div><b>Group</b><small>Stay current with folks you want to follow.</small></div>
    </section></Show>
    <Show when={!room || roomBar()}><footer class={['people-bottom-bar', 'app-bar', { expanded: menu() }]}>
      <Show when={!room}><div class="people-commands app-bar-commands">{command('plus', 'new', ()=>page()===2?setAdding(true):open('newcontact'))}<Show when={page()!==2}>{command('search', 'search', () => open('contact-search'))}</Show></div></Show>
      <button class="people-more ellipsis" aria-label="More options" onClick={() => setMenu(!menu())}>•••</button>
      <Show when={menu()}><div class="more-options"><Show when={room} fallback={<><button onClick={()=>open('peoplesettings')}>settings</button><button onClick={()=>open('addcontacts')}>add an account</button></>}>
        <button onClick={()=>{setMenu(false);props.onPin?.()}}>pin to start</button><button onClick={()=>{setMenu(false);props.onNotice({title:"Delete room?",body:"Delete Family Room?",confirm:"delete",onConfirm:props.onDelete})}}>delete room</button><button onClick={()=>open('browser')}>learn about rooms</button></Show></div></Show>
    </footer></Show>
  </section>;
}
