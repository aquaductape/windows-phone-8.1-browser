import {batteryPercent} from './battery.js';
import {navigationBar,navigationBars} from './phone-preferences.js';
import {attachWheelSwipe} from './trackpad.js';
import {flicked,releaseVelocity,trackMovement} from './release-velocity.js';

// The WVGA Settings index, recording 2764cc2d. Entries with a route share
// the corresponding live page. Each pivot remembers its own scroll position.
// A function summary reads live state (the recording showed 100% battery left).
export const systemRows = [
  ['cellular+SIM','Fake GSM Network'],['NFC','turned on'],['internet sharing','turned off'],
  ['VPN','set up'],['workplace','add a workplace account'],["kid's corner",'turned off','kidcorner'],
  ['battery saver',()=>`turned off, ${batteryPercent()}% battery left`,'battery'],['data sense','Cellular:  Wi-Fi: 0 MB','datasense'],
  ['storage sense','5.11 GB free','storage'],['brightness','automatic'],
  ['screen rotation',null,'rotation-settings'],['project my screen','not connected'],
  ['find my phone','setup needed'],['backup','save stuff to the cloud'],['sync my settings','use settings across devices'],
  ['driving mode','set up'],['quiet hours','turned off'],['location','turned on'],['advertising id','turned off'],
  ['USB','not connected'],['date+time','(UTC-08:00) Pacific Time (US & Canada)'],['keyboard','English'],
  ['language','English (United States)'],['region','United States, English (United States)'],
  ['feedback','disabled'],['speech','English (United States)'],['ease of access','text size, high contrast, and more'],
  ['phone update','get software updates'],['about','Windows Phone','settings-about'],['navigation bar',()=>navigationBars[navigationBar()],'navigation-settings'],
  // Not a phone setting: the page this recreation runs in.
  ['browser','settings for browser recreation','browser-settings']
];

export const applicationRows = ['Cortana','Internet Explorer','maps','messaging','Office','people','phone','photos+camera','search','store','wallet'];
export const applicationRoutes={messaging:'message-settings',people:'peoplesettings',phone:'phonesettings','photos+camera':'photo-settings',search:'search-settings'};

export function attachSettingsPivot(root, scroller, applications, setApplications) {
  const heading = root.querySelector('.settings-native-pivots'), list = scroller.firstElementChild;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const positions = [0,0];
  let drag, shift = 0, blockClickUntil = 0, animations = [];
  const scale = () => root.clientWidth / 480;
  function paint(x) {
    shift = x;
    list.style.translate = x ? `${x}px` : '';
    heading.style.translate = x ? `${x * .44}px` : '';
  }
  function stop() {
    for (const animation of animations) animation.cancel();
    animations = [];
  }
  function animate(el, x, duration) {
    if (!reduced.matches && x) animations.push(el.animate([{translate:`${x}px`},{translate:'0px'}],{duration,easing:'cubic-bezier(.17,.64,.23,1)'}));
  }
  function turn(direction) {
    stop();
    const current = Number(applications());
    positions[current] = scroller.scrollTop;
    setApplications(!current);
    scroller.scrollTop = positions[1-current];
    paint(0);
    animate(list, direction * root.clientWidth * .83, 470);
    animate(heading, direction * root.clientWidth * .22, 430);
  }
  function down(event) {
    if (event.button || !event.isPrimary) return;
    stop();
    drag = {id:event.pointerId,x:event.clientX,y:event.clientY,claimed:false,samples:[{x:event.clientX,time:event.timeStamp}]};
  }
  function move(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    trackMovement(drag.samples, event.clientX, event.timeStamp);
    if (!drag.claimed) {
      if (Math.abs(dy) > 20 * scale() && Math.abs(dy) >= Math.abs(dx)) {drag = null; return;}
      if (Math.abs(dx) < 40 * scale() || Math.abs(dx) <= Math.abs(dy)) return;
      drag.claimed = true;
      root.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    paint(Math.sign(dx) * Math.min(root.clientWidth, Math.max(0,Math.abs(dx)-40 * scale())));
  }
  function finish(event) {
    if (!drag || event.type !== 'blur' && drag.id !== event.pointerId) return;
    const {claimed,id,x,y,samples} = drag, dx = event.clientX - x;
    drag = null;
    const flick = event.type === 'pointerup' && Math.abs(dx) > Math.abs(event.clientY - y) * 1.4
      && flicked(event, dx / scale(), releaseVelocity(samples, event.timeStamp) / scale());
    if (!claimed && !flick) return;
    if (root.hasPointerCapture(id)) root.releasePointerCapture(id);
    blockClickUntil = performance.now() + 350;
    if (flick) turn(-Math.sign(dx));
    else if (event.type === 'pointerup' && Math.abs(shift) > 45 * scale()) turn(-Math.sign(shift));
    else {const x = shift; paint(0); animate(list,x,160); animate(heading,x*.44,160);}
  }
  function click(event) {
    if (event.detail && performance.now() < blockClickUntil) {event.preventDefault();event.stopImmediatePropagation();}
  }
  const wheelSwipe = attachWheelSwipe(root, {
    capture: true,
    onStart() { stop(); },
    onMove(total) { paint(Math.sign(total) * Math.min(root.clientWidth, Math.abs(total))); },
    onEnd(total, velocity, direction) {
      if (direction) turn(direction);
      else { const x = shift; paint(0); animate(list, x, 160); animate(heading, x * .44, 160); }
    },
    onCancel() { const x = shift; paint(0); animate(list, x, 160); animate(heading, x * .44, 160); }
  });
  root.addEventListener('pointerdown',down);
  root.addEventListener('pointermove',move,{passive:false});
  root.addEventListener('click',click,true);
  window.addEventListener('pointerup',finish,true);
  window.addEventListener('pointercancel',finish,true);
  window.addEventListener('blur',finish);
  return {turn, dispose() {
    stop();
    wheelSwipe();
    root.removeEventListener('pointerdown',down);
    root.removeEventListener('pointermove',move);
    root.removeEventListener('click',click,true);
    window.removeEventListener('pointerup',finish,true);
    window.removeEventListener('pointercancel',finish,true);
    window.removeEventListener('blur',finish);
  }};
}
