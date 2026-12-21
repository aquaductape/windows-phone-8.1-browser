// Keep the last moving interval so duplicated pointer positions and the quiet
// hold before pointerup have distinct effects on a flick.
export function trackMovement(samples,x,time){
  if(samples.at(-1)?.x===x)return;
  samples.push({x,time});
  while(samples.length>2&&samples[1].time<time-72)samples.shift();
}

export function releaseVelocity(samples,time){
  const first=samples[0],last=samples.at(-1);
  if(!last||time-last.time>100||last.time===first.time)return 0;
  return (last.x-first.x)/(last.time-first.time);
}
