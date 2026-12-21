// Cached sessions have display:none while suspended. Keep the last real width
// so their bounded settling animations never divide by zero or emit NaN poses.
export function createNativeScale(element){
 let width=480;
 return()=>{
  const measured=element()?.clientWidth;
  if(measured>0)width=measured;
  return width/480;
 };
}
