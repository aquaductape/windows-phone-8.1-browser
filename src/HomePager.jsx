import { createEffect, onSettled, untrack } from 'solid-js';
import { attachSpring } from './spring.js';
import { homePanAxis,homePanSlop } from './home-gesture.js';
import { attachWheelSwipe } from './trackpad.js';
import { flicked,releaseVelocity,trackMovement } from './release-velocity.js';
import './home-pager.css';

// Remaining distance sampled from the supplied 30 fps recording after release.
// Both observed directions follow the same tail; the native pose is at rest by 800 ms.
const remaining = [1,.795107,.632688,.502735,.377957,.282792,.224171,.189060,
  .141051,.105512,.088238,.069460,.054323,.039920,.029239,.022922,.017299,
  .013050,.010020,.006329,.004421,.003146,.001395,.000327,0];
const tail = milliseconds => {
  const frame = Math.min(24, Math.max(0, milliseconds * .03));
  const index = Math.floor(frame);
  return remaining[index] + ((remaining[index + 1] ?? 0) - remaining[index]) * (frame - index);
};

export default function HomePager(props) {
  let viewport, track, startPane, appsPane, frame, observer, reduced, gesture, wheelSwipe;
  let width = 0, offset = 0, desired = 'start', settled = 'start', notifyOnFinish = false, suppressUntil = 0;

  function paint(value) {
    offset = value;
    if (track) track.style.transform = `translate3d(${-value}px,0,0)`;
  }
  function accessibility(page) {
    if (!startPane || !appsPane) return;
    startPane.inert = page !== 'start';
    appsPane.inert = page !== 'apps';
    startPane.setAttribute('aria-hidden', page === 'start' ? 'false' : 'true');
    appsPane.setAttribute('aria-hidden', page === 'apps' ? 'false' : 'true');
  }
  function stop() { cancelAnimationFrame(frame); frame = undefined; }
  function clearGesture() {
    wheelSwipe?.cancel();
    const current = gesture;
    gesture = null;
    if (current && viewport.hasPointerCapture(current.id)) viewport.releasePointerCapture(current.id);
    viewport.classList.remove('home-dragging');
    return current;
  }
  function finish(page, notify = notifyOnFinish) {
    stop();
    settled = desired = page;
    notifyOnFinish = false;
    paint(page === 'apps' ? width : 0);
    accessibility(page);
    if (notify) untrack(() => { props.onPageChange?.(page); });
  }
  function snap(page, notify = true) {
    stop();
    desired = page;
    notifyOnFinish = notify && settled !== page;
    if (!viewport) return;
    const measuredWidth = viewport.clientWidth;
    if (!measuredWidth) { finish(page, false); return; }
    width = measuredWidth;
    const target = page === 'apps' ? width : 0;
    const from = offset;
    const tolerance = .5 * width / 480;
    if (Math.abs(target - from) < tolerance || reduced?.matches) {
      finish(page);
      return;
    }
    accessibility(null);
    startPane.inert = page !== 'start';
    appsPane.inert = page !== 'apps';
    const started = performance.now();
    function tick(now) {
      const elapsed = now - started;
      const next = target + (from - target) * tail(elapsed);
      // Native54 starts its next vertical contact644ms after release. Commit
      // input ownership at subpixel rest instead of keeping both panes inert.
      if (elapsed >= 800 || reduced?.matches || Math.abs(target-next) < tolerance) return finish(page);
      paint(next);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  createEffect(() => [props.page, props.disabled], ([page, disabled]) => {
    const next = page === 'apps' ? 'apps' : 'start';
    desired = next;
    if (!viewport) return;
    clearGesture();
    // The parent already knows a controlled page change. Only gestures notify it back.
    if (disabled) finish(next, false);
    else snap(next, false);
  });

  onSettled(() => {
    width = viewport.clientWidth;
    reduced = matchMedia('(prefers-reduced-motion: reduce)');
    finish(desired, false);
    props.onReady?.({reset() {
      clearGesture();
      finish(props.page === 'apps' ? 'apps' : 'start', false);
    }});
    let wheelOrigin = 0;
    wheelSwipe = attachWheelSwipe(viewport, {
      capture: true,
      width: () => width,
      disabled: () => props.disabled || !width || !!viewport.closest('[inert]') || !!appsPane.querySelector('.native-apps[inert]'),
      onStart() { wheelOrigin = offset; stop(); accessibility(null); },
      onMove(total) {
        let next = wheelOrigin - total;
        if (next < 0) next *= .18;
        else if (next > width) next = width + (next - width) * .18;
        paint(next);
      },
      onEnd(total, velocity, direction) {
        snap(direction > 0 ? 'apps' : direction < 0 ? 'start' : offset > width / 2 ? 'apps' : 'start');
      },
      onCancel() { snap(desired, notifyOnFinish); }
    });
    const detach = [attachSpring(startPane, {nativeStart: true}), wheelSwipe];
    function down(event) {
      if(props.disabled)return;
      if (event.button !== 0 || event.isPrimary === false || event.target.closest('input,textarea,select,[data-native-scroll]')) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, appList: appsPane.contains(event.target), active: false,
        samples: [{x: event.clientX, time: event.timeStamp}] };
    }
    function move(event) {
      if (gesture?.id !== event.pointerId) return;
      if (props.disabled || event.pointerType === 'mouse' && !(event.buttons & 1)) {cancel(event); return;}
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      trackMovement(gesture.samples, event.clientX, event.timeStamp);
      // Native Start still recognizes a held tile after 24 px of slow drift.
      // Consume the claim distance so crossing it never jumps the two panes.
      const slop = homePanSlop(width,gesture.appList);
      if (!gesture.active) {
        const axis=homePanAxis(dx,dy,width,gesture.appList);
        if(axis==='vertical'){gesture=null;return;}
        if(axis!=='horizontal')return;
        // Start from the displayed pose, including when interrupting a settle.
        gesture.origin = offset;
        stop();
        gesture.active = true;
        viewport.setPointerCapture(event.pointerId);
        viewport.classList.add('home-dragging');
        accessibility(null);
      }
      event.preventDefault();
      event.stopPropagation();
      let next = gesture.origin - Math.sign(dx) * Math.max(0, Math.abs(dx) - slop);
      if (next < 0) next *= .18;
      else if (next > width) next = width + (next - width) * .18;
      paint(next);
    }
    function up(event) {
      if (gesture?.id !== event.pointerId) return;
      const drag = clearGesture(), dx = event.clientX - drag.x, ratio = width / 480;
      const flick = event.type === 'pointerup' && Math.abs(dx) > Math.abs(event.clientY - drag.y) * 1.4
        && flicked(event, dx / ratio, releaseVelocity(drag.samples, event.timeStamp) / ratio) ? dx < 0 ? 'apps' : 'start' : null;
      // A flick can lift before it travels far enough to claim the pager.
      if (!drag.active && (!flick || flick === desired)) return;
      event.preventDefault();
      event.stopPropagation();
      suppressUntil = performance.now() + 400;
      // All seven native mouse paths agree with a halfway decision. In particular,
      // the 172 px canceled return ends with a fast 2 px pointer packet: that
      // packet must not be treated as an independent flick of the whole page.
      const page = flick || drag.origin - dx > width / 2 ? flick || 'apps' : 'start';
      snap(page);
    }
    function cancel(event) {
      // Claiming touch capture from a child dispatches a bubbling lost-capture event.
      if (event.type === 'lostpointercapture' && event.target !== viewport) return;
      if (gesture?.id !== event.pointerId) return;
      if (clearGesture().active) snap(desired, notifyOnFinish);
    }
    function click(event) {
      if (performance.now() >= suppressUntil) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    const blur = () => {if (gesture) cancel({pointerId: gesture.id});};
    function resize() {
      const nextWidth = viewport.clientWidth;
      if (!nextWidth || nextWidth === width) return;
      width = nextWidth;
      clearGesture();
      finish(desired);
    }
    const mediaChange = () => { if (reduced.matches) { clearGesture(); finish(desired); } };
    viewport.addEventListener('pointerdown', down);
    viewport.addEventListener('pointermove', move, { passive: false });
    // A held app can open a Portal outside the pager. Observe release before
    // retargeting/inert ancestors so the next hover cannot revive its old drag.
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', blur);
    viewport.addEventListener('lostpointercapture', cancel);
    viewport.addEventListener('click', click, true);
    reduced.addEventListener('change', mediaChange);
    observer = new ResizeObserver(resize);
    observer.observe(viewport);
    return () => {
      clearGesture(); stop(); observer.disconnect(); detach.forEach(fn => fn());
      props.onReady?.(null);
      viewport.removeEventListener('pointerdown', down);
      viewport.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', blur);
      viewport.removeEventListener('lostpointercapture', cancel);
      viewport.removeEventListener('click', click, true);
      reduced.removeEventListener('change', mediaChange);
    };
  });

  return <div class="home-pager" ref={el => { viewport = el; }}>
    <div class="home-track" ref={el => { track = el; }}>
      <div class="home-pane home-pane-start" data-home-page="start" inert aria-hidden="true" ref={el => { startPane = el; }}>
        <div class="scroll-surface">{props.renderStart()}</div>
      </div>
      <div class="home-pane home-pane-apps" data-home-page="apps" inert aria-hidden="true" ref={el => { appsPane = el; }}>
        <div class="scroll-surface">{props.renderApps()}</div>
      </div>
    </div>
  </div>;
}
