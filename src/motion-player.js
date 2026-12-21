import {interpolateSample,localMatrix} from './motion-math.js';

/** One display-clock timeline for all independently measured DOM planes. */
export function playNativeSequence(sequence, selectors, options = {}) {
  const [originFrame,,tracks] = sequence, rate = sequence[3] || 30;
  const root = options.root || document;
  const phone = root.matches?.('.phone') ? root : root.querySelector('.phone') || document.querySelector('.phone');
  const display = phone?.querySelector('.display') || phone;
  if (!phone || !display) return Object.assign(() => {}, {animations:[],finished:Promise.resolve()});
  const screen = display.getBoundingClientRect(), scale = phone.getBoundingClientRect().width / 480;
  const planes = [], restore = [], settled = [];
  // Disable press feedback before measuring: its transient scale is not layout.
  // All layout reads precede playback, so no track samples another track's pose.
  for (const [name,rows] of Object.entries(tracks)) {
    const selector = selectors(name);
    if (!selector) continue;
    for (const element of root.querySelectorAll(selector)) {
      const fromLocal = name==='room'||name==='roomLabel';
      const saved = {};
      for (const property of ['display','transition','transform','opacity','transformOrigin','willChange']) saved[property]=element.style[property];
      if (fromLocal) element.style.display='block';
      element.style.transition='none';
      element.style.transform='none';
      element.style.transformOrigin='0 0';
      element.style.willChange='transform,opacity';
      planes.push({element,rows,fromLocal});
      restore.push(()=>{for(const [property,value] of Object.entries(saved))element.style[property]=value;});
    }
  }
  for (const plane of planes) plane.box=plane.element.getBoundingClientRect();
  options.prepare?.(planes,{screen,scale});
  const last=sequence[1];
  // An entry epoch captured before Solid's DOM flush must not restart when its
  // measured elements become available one display frame later.
  const elapsed=Number.isFinite(options.startedAt)?Math.max(0,performance.now()-options.startedAt):0;
  const first=Math.min(last,originFrame+elapsed*rate/1000);
  if (tracks.room) for (const pane of root.querySelectorAll('.people-pane[aria-label="ROOMS"]')) {
    const visibility=pane.style.visibility;
    pane.style.visibility='hidden';
    const reset=()=>{pane.style.visibility=visibility;};
    restore.push(reset);settled.push(reset);
  }
  const duration=(last-first)*1000/rate;
  let raf, media, canceled=false, complete=false, resolve;
  const finished=new Promise(done=>{resolve=done;});
  function paint(frame) {
    for (const plane of planes) {
      const {element,rows,box,fromLocal}=plane;
      if (!box.width) continue;
      const row=typeof rows==='function'?rows(frame,plane,{screen,scale}):interpolateSample(rows,frame);
      element.style.transform=localMatrix(row,box,screen,scale,fromLocal);
      element.style.opacity=String(row[1]);
    }
  }
  function finish() {
    if(complete)return;
    complete=true;media?.removeEventListener?.('change',reduce);settled.forEach(fn=>fn());resolve();
  }
  function reduce(){if(media.matches&&!canceled&&!complete){cancelAnimationFrame(raf);paint(last);finish()}}
  const cancel=()=>{if(canceled)return;canceled=true;cancelAnimationFrame(raf);media?.removeEventListener?.('change',reduce);restore.forEach(fn=>fn());resolve();};
  cancel.animations=[];cancel.finished=finished;
  cancel.firstFrame=first;cancel.lastFrame=last;cancel.duration=duration;
  if(options.frame!==undefined){paint(Math.max(first,Math.min(last,options.frame)));return cancel;}
  media=matchMedia('(prefers-reduced-motion: reduce)');
  if(media.matches){paint(last);finish();return cancel;}
  media.addEventListener?.('change',reduce);
  paint(first);
  const started=performance.now();
  function tick(now) {
    if(canceled)return;
    const elapsed=Math.max(0,now-started);
    paint(first+Math.min(duration,elapsed)*rate/1000);
    if(elapsed<duration)raf=requestAnimationFrame(tick);else finish();
  }
  raf=requestAnimationFrame(tick);
  return cancel;
}
