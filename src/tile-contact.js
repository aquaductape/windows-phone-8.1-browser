import {contactTiltPose} from './contact-tilt.js';
import './tile-contact.css';

export function tileContact(display) {
  let contact, pending, outside, recovery;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');

  function clearPose(face) {
    face.style.removeProperty('--tile-contact-pose');
    delete face.dataset.tileContact;
  }
  function reset() {
    clearTimeout(pending);
    clearTimeout(outside);
    recovery?.cancel();
    recovery = undefined;
    if (contact) clearPose(contact.face);
    contact = undefined;
  }
  function recover() {
    if (!contact) return;
    const {face} = contact, from = face.style.getPropertyValue('--tile-contact-pose');
    reset();
    if (!from || motion.matches || !face.isConnected) return;
    const animation = face.animate([
      {transform: from, transformOrigin: 'center'},
      {transform: 'none', transformOrigin: 'center'}
    ], {duration: 105, easing: 'ease-out'});
    recovery = animation;
    animation.onfinish = () => { if (recovery === animation) recovery = undefined; };
  }
  function paint() {
    if (!contact) return;
    const {bounds, face, x, y} = contact;
    face.dataset.tileContact = '';
    face.style.setProperty('--tile-contact-pose', contactTiltPose(bounds(), display.getBoundingClientRect(), x, y));
  }
  function move(event) {
    if (contact?.id !== event.pointerId) return;
    if (event.pointerType === 'mouse' && !(event.buttons & 1)) { recover(); return; }
    contact.x = event.clientX;
    contact.y = event.clientY;
    const box = contact.bounds();
    if (contact.x < box.left || contact.x >= box.right || contact.y < box.top || contact.y >= box.bottom) {
      if (outside === undefined) outside = setTimeout(recover, 350);
    } else {
      clearTimeout(outside);
      outside = undefined;
    }
    if (contact.visible) paint();
  }
  function end(event) { if (contact?.id === event.pointerId) recover(); }
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  window.addEventListener('blur', reset);
  motion.addEventListener('change', reset);
  return {
    begin(event, face, slot) {
      if (event.button || event.isPrimary === false || motion.matches) return;
      reset();
      outside = undefined;
      const initial = face.getBoundingClientRect();
      contact = {id: event.pointerId, x: event.clientX, y: event.clientY, face,
        bounds: slot ? () => slot.getBoundingClientRect() : () => initial};
      pending = setTimeout(() => {
        contact.visible = true;
        paint();
      }, Math.max(0, 120 - (performance.now() - event.timeStamp)));
    },
    reset,
    dispose() {
      reset();
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('blur', reset);
      motion.removeEventListener('change', reset);
    }
  };
}
