import { createMemo, createSignal, For, onSettled, Show, untrack } from 'solid-js';
import Icon from './Icon.jsx';
import { attachSpring } from './spring.js';
import { prefersReducedMotion, sample, wrap } from './motion-math.js';
import { attachNativeScroll } from './native-scroll.js';
import { contactTiltPose, contains } from './contact-tilt.js';
import { attachSettingsSwitches } from './settings-switch-gesture.js';
import { trackMovement, releaseVelocity } from './release-velocity.js';
import { attachWheelSwipe } from './trackpad.js';
import { createNativeScale } from './native-scale.js';
import {usePhoneTime} from './demo-date.js';
import {inspection,inspectedFrame} from './dev-inspection.js';
import './music.css';

const sections = ['artists', 'albums', 'songs', 'genres', 'playlists', 'radio'];
const [streaming, setStreaming] = createSignal(true);
const panels = [-1, 0, 1, 2, 3];
const titleCopies = [-1, 0, 1];
const panelWidth = 432;
const titleTravel = 331;
const ease = t => (1 - Math.exp(-6 * t)) / (1 - Math.exp(-6));
const loopPage = page => wrap(page, 2);
const headingAt = page => -(Math.floor(page / 2) * 864 + (loopPage(page) ? titleTravel : 0));
const identity = [1, 0, 1, 0, 0];
// Source frames61–84: body displacement, then the projected surface coefficients.
const entrance = [[128.424,1.0191565,.07547464,.99208968,3.17140099,.00018887],[102.6615,1.01820761,.05870962,.99386796,2.42689844,.00014689],[82.6253,1.01632649,.04577799,.99547358,1.80692184,.00011456],[59.2025,1.01283104,.03087738,.99727176,1.08595377,.00007724],[47.4727,1.01053151,.02345804,.99816725,.72979328,.00005863],[38.1603,1.00854751,.0176325,.99886037,.45309668,.00004413],[30.4785,1.00661478,.0127983,.99936211,.24072949,.00003198],[21.6617,1.00441364,.00744703,1.00006659,-.03370348,.00001858],[17.2055,1.00322868,.00471945,1.00034371,-.15126794,.00001179],[13.6274,1.00220957,.00254517,1.00058842,-.24965673,.00000633],[10.76,1.00137353,.0008153,1.00079237,-.33032112,.00000198],...[8.7059,6.1199,4.8035,3.7511,2.9094,2.2252,1.4438,1.0663,.6623,.418,.175,.0418,.0244,0].map(x=>[x,...identity])];
// Native Artists turnstile, source frames295–304 and310–319.
const hubExit = [[1,0,1,0,0],[1.00021052,-.00152185,1.00108659,-.42607829,-.00000377],[.99779463,-.00535844,1.00103033,-.41889423,-.00001341],[.99472582,-.01015375,1.00113094,-.43667367,-.00002537],[.98916942,-.01822405,1.00108135,-.43128428,-.00004559],[.97905862,-.03162269,1.00103712,-.42706573,-.00007909],[.95968503,-.0539977,1.00117123,-.45277581,-.00013509],[.88645762,-.11743612,1.00089777,-.47446492,-.00029423],[.76236981,-.19221926,1.00115693,-.53388041,-.00048138],[.48586571,-.29941497,1,0,-.00074854]];
const detailEntrance = [[.76240993,.33033666,1.0048902,-.53287154,.00082641],[1.00610721,.17279054,1.00046122,-.29327852,.0004327],[1.02880085,.10494666,1.00081468,-.35194543,.00026291],[1.02620852,.06239768,1.0010258,-.38520408,.00015638],[1.01523173,.02780773,1.0009203,-.39027256,.00006974],[1.01223564,.02102908,1.00098193,-.3960948,.00005278],[1.00591254,.00856252,1.00098097,-.39995036,.00002155],[1.00352216,.00424254,1.00100803,-.40056017,.00001073],[1.0020138,.00163957,1.00104845,-.40176517,.00000416],identity,identity];

/** Native Xbox Music hub, measured from the supplied 30 fps recording. */
export default function Music(props) {
  const time=usePhoneTime(()=>props.time||'4:05');
  // Launch-only configuration stays fixed while this app's DOM is suspended.
  const registerBack=untrack(()=>props.registerBack);
  const inspectFrame=import.meta.env.DEV?inspectedFrame(view=>['music-entry','music-artists'].includes(view)):undefined,
    inspectCategory=import.meta.env.DEV&&inspection.get('inspect')==='music-artists'?0:undefined;
  const [page, setPage] = createSignal(0);
  const [category, setCategory] = createSignal(null);
  const [selection, setSelection] = createSignal(null);
  const [expanded, setExpanded] = createSignal(false);
  const [leaving, setLeaving] = createSignal(false);
  const [storeTab, setStoreTab] = createSignal(0);
  const scrollers = new Map();
  const scrollPositions = new Map();
  let pressed, barDrag;
  let surface, hub, body, heading, nativeBar, entryTray, entryBattery, entrySignal;
  let detailTabs, retiringBar, detailBattery, detailTime, gesture, raf, pending, motionRaf, detachSpring;
  let entering = false;
  let offset = 0, titleOffset = 0, currentPage = 0, suppressUntil = 0;

  const catalog = createMemo(() => props.songs || []);
  const entries = createMemo(() => {
    const songs = catalog();
    const selected = selection();
    if (selected) return songs.map((song, index) => ({ song, index }))
      .filter(({ song }) => selected.kind === 'artists' ? song.artist === selected.label :
        selected.kind === 'albums' ? song.album === selected.label : true);
    if (category() === 0) return [...new Set(songs.map(song => song.artist))].map(label => ({ label, kind: 'artists' }));
    if (category() === 1) return [...new Set(songs.map(song => song.album))].map(label => ({ label, kind: 'albums', cover: songs.find(song => song.album === label)?.cover }));
    if (category() === 3) return [...new Set(songs.map(song => song.genre || 'pop'))].map(label => ({ label, kind: 'genres' }));
    if (category() === 4) return [{ label: 'favorites', kind: 'playlists' }];
    return songs.map((song, index) => ({ song, index }));
  });
  const searchResults = createMemo(() => {
    const query=props.searchQuery?.trim().toLowerCase();
    return category()==='search'&&query?catalog().map((song,index)=>({song,index})).filter(({song})=>
      `${song.title} ${song.artist} ${song.album}`.toLowerCase().includes(query)):[];
  });

  const scale=createNativeScale(()=>surface);
  function paint(cyclic = !entering && !(import.meta.env.DEV && surface.dataset.entryMode === 'inspect')) {
    const ratio = scale();
    const x = cyclic ? wrap(offset, 2 * panelWidth) : offset;
    const headingX = cyclic ? -wrap(-titleOffset, 2 * panelWidth) : titleOffset;
    if (body) body.style.transform = `translate3d(${-x * ratio}px,0,0)`;
    if (heading) heading.style.transform = `translate3d(${headingX * ratio}px,0,0)`;
  }
  function stop() { cancelAnimationFrame(raf); raf = undefined; }
  function project(element, values) {
    if (!element) return;
    const [a, b, c, d, e] = values, ratio = scale();
    element.style.transform = `matrix3d(${a},${b},0,${e / ratio},0,${c},0,0,0,0,1,0,0,${d * ratio},0,1)`;
  }
  function translate(element, y) { if (element) element.style.transform = `translateY(${y * scale()}px)`; }
  function runFrames(length, callback, done) {
    const started = performance.now();
    const frame = now => {
      const position = Math.max(0, Math.min(length, (now - started) * .03));
      callback(position);
      if (position < length) motionRaf = requestAnimationFrame(frame);
      else { motionRaf = undefined; done?.(); }
    };
    callback(0); motionRaf = requestAnimationFrame(frame);
  }
  function finishEntrance() {
    if (!entering) return;
    entering = false; cancelAnimationFrame(motionRaf);
    offset = titleOffset = 0; paint();
    hub.style.transform = ''; nativeBar.style.transform = '';
    heading.children[0].style.visibility = '';
    entryTray.style.display = 'none';
  }
  function enterHub() {
    const applyFrame = position => {
      // The launch starts with one heading; a preceding cyclic copy would leak in.
      heading.children[0].style.visibility = position < 24 ? 'hidden' : '';
      const [displacement, ...matrix] = sample(entrance, position);
      offset = -displacement; titleOffset = displacement * 2.5; paint(false); project(hub, matrix);
      translate(nativeBar, sample([[72],[34],[16],[5],[2],[1],[0]], position)[0]);
      translate(entryBattery, sample([[-9],[-17],[-32]], position)[0]);
      translate(entrySignal, position < 16 ? 0 : sample([[0],[-9],[-32]], position - 16)[0]);
    };
    if (import.meta.env.DEV && Number.isFinite(inspectFrame)) {
      applyFrame(Math.max(0, Math.min(24, inspectFrame - 61)));
      surface.dataset.entryMode = 'inspect';
      return;
    }
    if ((import.meta.env.DEV&&inspection.get('inspect')==='music') || prefersReducedMotion()) {
      entryTray.style.display = 'none'; return;
    }
    entering = true;
    runFrames(24, applyFrame, finishEntrance);
  }
  function enterDetail(element) {
    project(element, detailEntrance[0]);
    queueMicrotask(() => {
      const selected = detailTabs?.children[category()];
      if (selected) detailTabs.style.transform = `translateX(${-selected.offsetLeft}px)`;
      if (import.meta.env.DEV && Number.isInteger(inspectCategory)) {
        const position = Number.isFinite(inspectFrame) ? Math.max(0, Math.min(10, inspectFrame - 310)) : 10;
        project(element, sample(detailEntrance, position));
        translate(retiringBar, sample([[15],[48],[66],[72]], position)[0]);
        translate(detailBattery, sample([[-40],[-40],[-40],[-40],[-40],[-20],[0],[8],[2],[0],[0]], position)[0]);
        translate(detailTime, sample([[-40],[-40],[-40],[-40],[-40],[-40],[-13],[0],[8],[1],[0]], position)[0]);
        surface.dataset.entryMode = 'inspect-detail';
        return;
      }
      if (prefersReducedMotion()) {
        element.style.transform = ''; retiringBar.style.display = 'none'; return;
      }
      runFrames(10, position => {
        project(element, sample(detailEntrance, position));
        translate(retiringBar, sample([[15],[48],[66],[72]], position)[0]);
        translate(detailBattery, sample([[-40],[-40],[-40],[-40],[-40],[-20],[0],[8],[2],[0],[0]], position)[0]);
        translate(detailTime, sample([[-40],[-40],[-40],[-40],[-40],[-40],[-13],[0],[8],[1],[0]], position)[0]);
      }, () => { element.style.transform = ''; retiringBar.style.display = 'none'; });
    });
  }
  function settle(target) {
    stop();
    const initial = offset, initialTitle = titleOffset;
    const destination = target * panelWidth, destinationTitle = headingAt(target);
    currentPage = loopPage(target);
    setPage(currentPage);
    const started = performance.now();
    const duration = prefersReducedMotion() ? 0 : 600;
    function commit() {
      offset = currentPage * panelWidth;
      titleOffset = headingAt(currentPage);
      paint();
      raf = undefined;
    }
    if (!duration) { commit(); return; }
    const frame = now => {
      const elapsed = Math.max(0, Math.min(1, (now - started) / duration));
      const progress = ease(elapsed);
      offset = initial + (destination - initial) * progress;
      titleOffset = initialTitle + (destinationTitle - initialTitle) * progress;
      paint();
      if (elapsed < 1) raf = requestAnimationFrame(frame);
      else commit();
    };
    raf = requestAnimationFrame(frame);
  }
  function selectPage(slot) {
    const period = 2 * panelWidth;
    const target = slot + 2 * Math.round((offset - wrap(offset, period)) / period);
    if (Math.abs(offset - target * panelWidth) > .5) settle(target);
  }
  function pointerDown(event) {
    if (!event.isPrimary || event.button) return;
    suppressUntil = 0;
    if (category() !== null || leaving()) return;
    if (event.target.closest('.music-native-bar')) {
      barDrag = {id:event.pointerId, x:event.clientX, y:event.clientY, expanded:expanded(), handle:!!event.target.closest('.music-overflow')};
      const button=event.target.closest('.music-command:enabled,.music-native-more button');
      if(button)beginTilt(button,event,true);
      return;
    }
    if(expanded()){setExpanded(false);suppressUntil=Infinity;return}
    const tile=event.target.closest('.music-menu button,.music-howto,.music-store-grid button');
    if(tile)beginTilt(tile,event);
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY,
      samples:[{x:event.clientX,time:event.timeStamp}], poses:[], active: false,
      // The emulator's collection rows acquire later than the panorama heading.
      // Chromium presents the RAF result on a subsequent compositor frame.
      lag:event.target.closest('.music-menu button')?56:36 };
  }
  function beginTilt(tile,event,appBar=false){
    clearTilt();
    pressed={tile,rect:tile.getBoundingClientRect(),display:surface.getBoundingClientRect(),fill:!appBar,project:!appBar};
    tilt(event);
    // The native command fills first. Its icon and caption tilt together later.
    if(appBar){
      const state=pressed;
      state.fillTimer=setTimeout(()=>{state.fill=true;tilt(state.point)},22);
      state.tiltTimer=setTimeout(()=>{state.project=true;tilt(state.point)},64);
    }
  }
  function tilt(event){
    if(!pressed)return;
    const {tile,rect,display}=pressed;
    const inside=contains(rect,event);
    pressed.point=event;
    tile.toggleAttribute('data-music-press',inside&&pressed.fill);
    tile.style.transform=inside&&pressed.project?contactTiltPose(rect,display,event.clientX,event.clientY):'';
  }
  function clearTilt(){
    if(!pressed)return;
    clearTimeout(pressed.fillTimer);clearTimeout(pressed.tiltTimer);
    pressed.tile.style.transform='';pressed.tile.removeAttribute('data-music-press');pressed=undefined;
  }
  function presentDrag(state,now){
    if(gesture!==state)return;
    let x;
    while(state.poses.length&&state.poses[0].time<=now)x=state.poses.shift().x;
    if(x!==undefined){
      const distance=Math.max(-panelWidth,Math.min(panelWidth,(state.origin-x)/scale()));
      offset=state.offset+distance;
      titleOffset=state.title-distance*(titleTravel/panelWidth);
      paint();
    }
    raf=state.poses.length?requestAnimationFrame(t=>presentDrag(state,t)):undefined;
  }
  function pointerMove(event) {
    tilt(event);
    if(barDrag?.id===event.pointerId){
      const dy=(event.clientY-barDrag.y)/scale();
      if(barDrag.handle&&(barDrag.moved||Math.abs(dy)>20)){
        if(!barDrag.moved)barDrag.deadZone=Math.sign(dy)*20;
        barDrag.moved=true;
        barDrag.extra=Math.max(0,Math.min(120,(barDrag.expanded?120:0)-dy+barDrag.deadZone));
        nativeBar.dataset.pulling='';nativeBar.style.height=(72+barDrag.extra)*scale()+'px';
      }
      return;
    }
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!gesture.active) {
      const slop=(pressed?.tile.closest('.music-get-scroll')?32:20)*scale();
      if (Math.abs(dy) > slop && Math.abs(dy) > Math.abs(dx)) { clearTilt(); gesture = undefined; suppressUntil=Infinity; return; }
      if (Math.abs(dx) <= slop || Math.abs(dx) < Math.abs(dy)) return;
      clearTilt();
      finishEntrance();
      stop();
      gesture.active = true;
      gesture.offset = offset;
      gesture.origin=gesture.x+Math.sign(dx)*20*scale();
      gesture.title = titleOffset;
      gesture.page = Math.round(offset / panelWidth);
      surface.setPointerCapture(event.pointerId);
    }
    event.preventDefault(); event.stopPropagation();
    trackMovement(gesture.samples,event.clientX,event.timeStamp);
    for(const point of event.getCoalescedEvents?.()||[])gesture.poses.push({x:point.clientX,time:point.timeStamp+gesture.lag});
    gesture.poses.push({x:event.clientX,time:event.timeStamp+gesture.lag});
    if(raf===undefined)presentDrag(gesture,performance.now());
  }
  function pointerUp(event) {
    clearTilt();
    if(barDrag?.id===event.pointerId){
      if(barDrag.moved){setExpanded(barDrag.extra>60);delete nativeBar.dataset.pulling;nativeBar.style.height=''}
      if(barDrag.moved||Math.hypot(event.clientX-barDrag.x,event.clientY-barDrag.y)>30*scale()&&!event.target.closest('.music-command'))suppressUntil=performance.now()+350;
      barDrag=undefined;return;
    }
    if(suppressUntil===Infinity)suppressUntil=performance.now()+350;
    if (!gesture || gesture.id !== event.pointerId) return;
    const state = gesture; gesture = undefined;
    if (!state.active) return;
    event.preventDefault(); event.stopPropagation();
    if (surface.hasPointerCapture(event.pointerId)) surface.releasePointerCapture(event.pointerId);
    suppressUntil = performance.now() + 350;
    const distance = (state.origin-event.clientX)/scale();
    const velocity = releaseVelocity(state.samples,event.timeStamp) / scale();
    const direction = Math.abs(velocity)>.12?-Math.sign(velocity):Math.abs(distance)>64?Math.sign(distance):0;
    settle(state.page+direction);
  }
  function pointerCancel(event) {
    // A finger starts out captured by the button under it; the hub taking over is not a cancel.
    if(event.type==='lostpointercapture'&&event.target!==surface)return;
    clearTilt();
    if(barDrag?.moved){delete nativeBar.dataset.pulling;nativeBar.style.height=''}
    barDrag=undefined;
    if (!gesture || event.pointerId !== undefined && gesture.id !== event.pointerId) return;
    const state = gesture;
    gesture = undefined;
    if (state.active) settle(state.page);
  }
  function categoryView(index) {
    if (performance.now() < suppressUntil || leaving()) return;
    if (index === 5) return props.onNotice?.({ title: 'Microsoft account', body: 'To listen to radio, sign in with your Microsoft account.' });
    finishEntrance();
    setExpanded(false); setSelection(null); setStoreTab(0);
    for(const [slot,entry] of scrollers)scrollPositions.set(slot,entry.el.scrollTop);
    if(index==='search')props.resetSearch?.();
    setLeaving(true);
    cancelAnimationFrame(motionRaf);
    if (prefersReducedMotion()) { setCategory(index); setLeaving(false); return; }
    runFrames(10, position => {
      if (position >= 10) hub.style.visibility = 'hidden';
      else project(hub, sample(hubExit, position));
    });
    pending = setTimeout(() => { setCategory(index); setLeaving(false); }, 500);
  }
  function switchCategory(index) {
    setCategory(index); setSelection(null);
    requestAnimationFrame(() => {
      const item = detailTabs?.children[index];
      if (item) detailTabs.style.transform = `translateX(${-item.offsetLeft}px)`;
    });
  }
  function back() {
    if (expanded()) { setExpanded(false); return true; }
    if (leaving()) { clearTimeout(pending); cancelAnimationFrame(motionRaf); hub.style.transform = ''; hub.style.visibility = ''; setLeaving(false); return true; }
    if (selection()) { setSelection(null); return true; }
    if (category() !== null) {
      cancelAnimationFrame(motionRaf); detachSpring?.(); setCategory(null);
      queueMicrotask(() => {
        paint();entryTray.style.display='none';
        if(!prefersReducedMotion())runFrames(10,p=>project(hub,sample(detailEntrance,p)),()=>{hub.style.transform=''});
      }); return true;
    }
    return false;
  }
  function playFirst() { if (catalog().length) props.onPlay?.(0); }
  function chooseEntry(entry) {
    if (entry.song) props.onPlay?.(entry.index);
    else setSelection({ kind: entry.kind, label: entry.label });
  }
  function notice(title) { props.onNotice?.({ title, body: 'A network connection is required. Try again later.' }); }
  function MusicSettings(){
    let settings;
    onSettled(()=>attachSettingsSwitches(settings));
    return <div class="music-preferences" ref={el=>{settings=el}}>
      <header class="music-detail-header"><p>SETTINGS</p><h1>music</h1></header>
      <div class="setting-field setting-switch-field"><label>Show streaming music in my collection</label><span>{streaming()?'On':'Off'}</span>
        <button class={['setting-switch',{'is-on':streaming()}]} role="switch" aria-label="Show streaming music in my collection" aria-checked={String(streaming())} onClick={()=>setStreaming(!streaming())}><i/></button>
      </div>
      {['Xbox Music account settings','Terms of Service','Xbox Privacy Statement'].map(label=><button class="setting-link" onClick={()=>notice(label)}>{label}</button>)}
      <p class="setting-caption">Version 2.5.1330.0</p>
    </div>;
  }
  function StoreContent({slot}){
    let el;
    // Each repeated panorama panel owns its scroll manipulation while mounted.
    onSettled(()=>{
      el.scrollTop=scrollPositions.get(slot)||0;
      const detach=attachNativeScroll(el,{panorama:true,compression:1779,onDrag:active=>{
        if(active){gesture=undefined;clearTilt()}
      }});
      scrollers.set(slot,{el});
      return ()=>{detach();scrollers.delete(slot)};
    });
    return <div class="music-get-scroll" ref={node=>{el=node}}><div class="music-get-body">
      <button class="music-howto" onClick={() => notice('How to add music')}><img src="/native/music/how-to-add.svg" alt=""/><span>How to add music</span></button>
      <h3>xbox music store</h3>
      <div class="music-store-grid"><button onClick={() => categoryView('store')}>Top music</button><button onClick={() => notice('Browse by genre')}>Browse by<br/>genre</button></div>
      <h3>recently found songs</h3>
    </div></div>;
  }
  onSettled(() => {
    registerBack?.(back);
    if (import.meta.env.DEV) {
      if (inspectFrame !== undefined) surface.dataset.inspectFrame = inspectFrame;
      if (inspectCategory !== undefined) surface.dataset.inspectCategory = inspectCategory;
    }
    paint();
    if (import.meta.env.DEV && Number.isInteger(inspectCategory)) {
      setCategory(Math.max(0, Math.min(4, inspectCategory)));
    } else enterHub();
    const cancelClick = event => {
      if (performance.now() < suppressUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    let wOffset = 0, wTitle = 0, wPage = 0, wMode = 'hub';
    const wheelSwipe = attachWheelSwipe(surface, {
      capture: true,
      allowNested: true,
      disabled: e => leaving() || expanded() || !!e.target.closest('.music-native-bar,input,textarea,select')
        || (category() !== null && (category() === 'settings' || category() === 'search' || (typeof category() === 'number' && !!selection()))),
      onStart() {
        wMode = category() === null ? 'hub' : category() === 'store' ? 'store' : 'detail';
        if (wMode !== 'hub') return;
        clearTilt(); finishEntrance(); stop();
        wOffset = offset; wTitle = titleOffset; wPage = Math.round(offset / panelWidth);
      },
      onMove(total) {
        if (wMode !== 'hub') return;
        const distance = Math.max(-panelWidth, Math.min(panelWidth, -total / scale()));
        offset = wOffset + distance;
        titleOffset = wTitle - distance * (titleTravel / panelWidth);
        paint();
      },
      onEnd(total, velocity, direction) {
        if (wMode === 'hub') settle(wPage + direction);
        else if (direction && wMode === 'store') setStoreTab(t => (t + 1) % 2);
        else if (direction && typeof category() === 'number') switchCategory((category() + direction + 5) % 5);
      },
      onCancel() { if (wMode === 'hub') settle(wPage); }
    });
    surface.addEventListener('click', cancelClick, true);
    surface.addEventListener('lostpointercapture', pointerCancel);
    window.addEventListener('pointerup', pointerUp, true);
    window.addEventListener('pointercancel', pointerCancel, true);
    window.addEventListener('blur', pointerCancel);
    const resize = new ResizeObserver(()=>{if(surface.clientWidth>0)paint()}); resize.observe(surface);
    return () => {
      stop(); wheelSwipe(); clearTilt(); cancelAnimationFrame(motionRaf); clearTimeout(pending); detachSpring?.(); resize.disconnect();
      surface.removeEventListener('click', cancelClick, true);
      surface.removeEventListener('lostpointercapture', pointerCancel);
      window.removeEventListener('pointerup', pointerUp, true);
      window.removeEventListener('pointercancel', pointerCancel, true);
      window.removeEventListener('blur', pointerCancel);
      registerBack?.(null);
    };
  });

  const command = (name, label, action, extra = '') => <button class={['music-command', extra]} aria-label={label} disabled={name==='shuffle'&&!catalog().length} onClick={action}>
    <span><Icon name={name}/></span><small>{label}</small>
  </button>;
  return <section class="native-music" aria-label="Xbox Music" ref={el => { surface = el; }}
    onPointerDown={pointerDown} onPointerMove={pointerMove}>
    <Show when={category() === null} fallback={<div class="music-detail">
      <div class="music-detail-tray status-bar flex items-center justify-between"><span class="status-left"><Icon name="signal"/></span><span class="status-right"><span ref={el => { detailBattery = el; }}><Icon name="battery"/></span><time ref={el => { detailTime = el; }}>{time()}</time></span></div>
      <div class="music-detail-projection" ref={enterDetail}><div class="music-detail-content" ref={el => { detachSpring?.(); detachSpring = attachSpring(el); }}><div class="music-detail-scroll-body">
        <Show when={category()!=='settings'} fallback={<MusicSettings/>}>
        <Show when={category()==='search'} fallback={<Show when={category()==='store'} fallback={<>
        <header class="music-detail-header"><p>MUSIC</p><div class="music-detail-tab-window"><div class="music-detail-tabs" ref={el => { detailTabs = el; }}>
          {sections.slice(0,5).map((label,index) => <button class={{ selected: category() === index }} onClick={() => switchCategory(index)}>{label}</button>)}
        </div></div></header>
        <p class="music-filter">{selection()?.label || 'all music'}</p>
        <div class={['music-detail-list', { 'music-album-list': category() === 1 && !selection() }]}>
          <For each={entries()} fallback={<p class="music-empty">It’s lonely in here. Connect to your computer or go to the Xbox Music Store to add music.</p>}>
            {entry => <button class="music-entry" onClick={() => chooseEntry(entry)}>
              <Show when={entry.cover}><img src={props.photoUrl?.(entry.cover)} alt=""/></Show>
              <span>{entry.label || entry.song.title}<Show when={entry.song}><small>{entry.song.artist}</small></Show></span>
            </button>}
          </For>
        </div>
        </>}>
          <header class="music-detail-header"><p>ALL</p><div class="music-detail-tabs">{['top songs','top albums'].map((label,i)=><button class={{selected:storeTab()===i}} onClick={()=>setStoreTab(i)}>{label}</button>)}</div></header>
        </Show>}>
          <header class="music-detail-header music-find" ref={el=>queueMicrotask(()=>el.querySelector('input')?.focus())}><p>SEARCH COLLECTION</p>{props.searchInput?.()}<h3>{props.searchQuery?'search results':'search history'}</h3></header>
          <For each={searchResults()}>{entry=><button class="music-entry" onClick={()=>chooseEntry(entry)}>{entry.song.title}<small>{entry.song.artist}</small></button>}</For>
        </Show>
        </Show>
      </div></div></div><div class="music-retiring-bar" ref={el => { retiringBar = el; }}/>
    </div>}>
      <div class="music-entry-tray status-bar flex items-center justify-between" ref={el => { entryTray = el; }} aria-hidden="true"><span class="status-left" ref={el => { entrySignal = el; }}><Icon name="signal"/></span><span class="status-right"><span ref={el => { entryBattery = el; }}><Icon name="battery"/></span><time style={{ visibility: 'hidden' }}>{time()}</time></span></div>
      <div class="music-hub" data-native-scroll="" ref={el => { hub = el; }}>
        <div class="music-title-viewport" aria-hidden="true"><div class="music-title-track" ref={el => { heading = el; }}>
          {titleCopies.map(index => <h1 style={{ left: `${index * 180 + 5}cqw` }}>xbox music</h1>)}
        </div></div>
        <div class="music-panels" ref={el => { body = el; }}>
          {panels.map(index => <section class="music-panel" style={{ left: `${index * 90}cqw` }} aria-hidden={index !== page() ? 'true' : 'false'}>
            <Show when={loopPage(index) === 0} fallback={<>
              <h2><button onClick={() => selectPage(index)}>get music</button></h2>
              <StoreContent slot={index}/>
            </>}>
              <h2><button onClick={() => selectPage(index)}>collection</button></h2>
              <div class="music-menu">{sections.map((label,i) => <button onClick={() => categoryView(i)}>{label}</button>)}</div>
            </Show>
          </section>)}
        </div>
      </div>
      <div data-native-scroll="" class={['music-native-bar', { 'music-get-bar': page() === 1, expanded: expanded() }]} ref={el => { nativeBar = el; }}>
        <div class="music-native-commands">{command('shuffle','shuffle',playFirst,'music-shuffle-command')}{command('search','search',()=>categoryView('search'),'music-search-command')}</div>
        <button class="music-overflow" aria-label="More music options" onClick={() => setExpanded(!expanded())}>•••</button>
        <div class="music-native-more" inert={!expanded()}><button onClick={() => categoryView('settings')}>settings</button></div>
      </div>
    </Show>
  </section>;
}
