// Projection fitted to the held tile outlines in native recording 0696c7dd.
// The camera is centered on the display. A center press recedes in depth,
// while an edge press rotates the tile towards the contact.
// Whether the event's point lies inside a rect-like box (left/top inclusive, right/bottom exclusive).
export const contains=(box,event)=>event.clientX>=box.left&&event.clientX<box.right&&event.clientY>=box.top&&event.clientY<box.bottom;
export function contactTiltPose(slot, display, x, y, strength = 1) {
  const cx = slot.left + slot.width / 2, cy = slot.top + slot.height / 2;
  const clamp = v => Math.max(-1, Math.min(1, v));
  const u = clamp((x - cx) * 2 / slot.width), v = clamp((y - cy) * 2 / slot.height);
  const reach = Math.abs(u) + Math.abs(v);
  const angle = strength * .15 * Math.hypot(u, v) * Math.pow(Math.max(1, reach), .43);
  const scale = display.width / 480;
  const depth = -(3.5 + 32 * Math.max(0, 1 - reach)) * scale * strength;
  const dx = display.left + display.width / 2 - cx, dy = display.top + display.height / 2 - cy;
  return `translate(${dx}px,${dy}px) perspective(${1520 * scale}px) translate(${-dx}px,${-dy}px) translateZ(${depth}px) rotate3d(${-v},${u},0,${angle}rad)`;
}
