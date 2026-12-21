// Interpolate the projective plane itself. CSS matrix3d interpolation decomposes
// matrices, which changes the path between two measured native poses.
export function interpolateSample(rows, frame) {
  if (frame <= rows[0][0]) return rows[0];
  const last = rows.length - 1;
  if (frame >= rows[last][0]) return rows[last];
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rows[mid][0] <= frame) lo = mid; else hi = mid;
  }
  const a = rows[lo], b = rows[hi], t = (frame-a[0])/(b[0]-a[0]);
  return a.map((value,i) => value + (b[i]-value)*t);
}

// Conjugate a global native-pixel homography into a stable local CSS box.
// box is captured before any transforms are written, never during playback.
export function localMatrix(sample, box, screen, scale, fromLocal = false) {
  const [,,a,b,c,d,e,f,g,h] = sample;
  const x = box.left - screen.left, y = box.top - screen.top;
  const G = g / scale, H = h / scale;
  const X = fromLocal ? 0 : x, Y = fromLocal ? 0 : y, k = G*X + H*Y + 1;
  const m = [(a-x*G)/k,(d-y*G)/k,0,G/k,
    (b-x*H)/k,(e-y*H)/k,0,H/k,0,0,1,0,
    (a*X+b*Y+c*scale-x*k)/k,(d*X+e*Y+f*scale-y*k)/k,0,1];
  return `matrix3d(${m.map(n => Math.abs(n)<1e-10?0:n).join(',')})`;
}

// Linear interpolation at a fractional index of a table of numbers or of number rows.
export const sample=(rows,t)=>{const p=Math.max(0,Math.min(rows.length-1,t)),i=Math.floor(p),a=rows[i],b=rows[Math.min(i+1,rows.length-1)];return Array.isArray(a)?a.map((v,j)=>v+(b[j]-v)*(p-i)):a+(b-a)*(p-i)};

// Evaluated on every call: tests toggle emulated media, so never cache the result.
export const prefersReducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;

// Positive modulo, shared by the looping Alarms and Music pages.
export const wrap=(value,period)=>(value%period+period)%period;
