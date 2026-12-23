import {createSignal,onSettled,Show} from 'solid-js';
import PhotoLayer from './PhotoLayer.jsx';
import {addPhoto} from './photo-library.js';
import './camera.css';

/**
 * Webcam viewfinder and review page (getUserMedia).
 *
 *   <Camera onCapture={url=>…} onCancel={()=>…} />
 *
 * Props
 *   onCapture(url)    "accept" was pressed: the still is already in the Camera Roll (photo-library.js);
 *                     url is its blob: URL. The caller normally leaves the camera (e.g. goes Back, or crops it).
 *   onCancel()        optional. The Back button at the viewfinder calls it (through registerBack's function, which then
 *                     returns true), so a host that passes it can close the camera there. Hosts that navigate with their own
 *                     history (the Camera route) omit it and leave when registerBack's function returns false.
 *   active            default true. Set false to stop the camera and reset to the viewfinder while the
 *                     component stays mounted (routes keep hidden sessions alive).
 *   overlay           render above the host page in .display instead of filling the parent page.
 *   onNotice(notice)  shell notice setter ({title,body}); used for "camera unavailable" (no camera,
 *                     permission denied, insecure context). Without it the message is shown inside the black viewfinder.
 *   onSettings()      the ••• menu's "settings" row.
 *   registerBack(fn)  receives fn() -> true when it used a Back press (closed the ••• menu, left the review for the
 *                     viewfinder, or called onCancel); null on unmount. When fn returns false, leave the camera.
 *
 * The viewfinder is the raw webcam feed (x24..456, y82..658 in 480x800 space); the still is cropped to the
 * same 3:4 window and mirrored horizontally, like the native review. Every media track is stopped when the
 * camera is left (unmount, active=false) and the stream is released as soon as the page is hidden.
 */
export default function Camera(props){
 return <Show when={props.active!==false}><CameraView {...props}/></Show>;
}

const messages={
 insecure:'The camera needs a secure connection. Open this page over https or from localhost.',
 NotAllowedError:'Camera access is blocked. Allow this page to use the camera in your browser, then try again.',
 SecurityError:'Camera access is blocked. Allow this page to use the camera in your browser, then try again.',
 NotFoundError:'No camera was found on this device.',
 OverconstrainedError:'No camera was found on this device.',
 NotReadableError:'The camera is being used by another app.',
 AbortError:'The camera is being used by another app.',
};

function CameraView(props){
 let video,stream,gone=false,accepted=false,facing='user',pending=0;
 const [state,setState]=createSignal('start'),[problem,setProblem]=createSignal(''),[still,setStill]=createSignal(null),[menu,setMenu]=createSignal(false),[saving,setSaving]=createSignal(false);
 const release=()=>{stream?.getTracks().forEach(track=>track.stop());stream=null;if(video)video.srcObject=null};
 const fail=name=>{
  const body=messages[name]||"The camera isn't available right now.";
  setState('error');setProblem(body);
  props.onNotice?.({title:'Camera unavailable',body});
 };
 async function start(){
  release();setState('start');
  const media=navigator.mediaDevices;
  if(!media?.getUserMedia)return fail('insecure');
  const token=++pending;
  try{
   const next=await media.getUserMedia({video:{facingMode:{ideal:facing},width:{ideal:1280},height:{ideal:960}},audio:false});
   // A newer start, or leaving the camera, while the permission prompt was open.
   if(gone||token!==pending){next.getTracks().forEach(track=>track.stop());return}
   stream=next;video.srcObject=next;await video.play().catch(()=>{});setState('live');
  }catch(error){if(!gone&&token===pending)fail(error?.name)}
 }
 function snap(){
  const w=video.videoWidth,h=video.videoHeight;if(!w||!h||state()!=='live')return;
  // The window the viewfinder shows (object-fit:cover in a 3:4 frame), mirrored like the native review.
  const sw=w/h>3/4?Math.round(h*3/4):w,sh=w/h>3/4?h:Math.round(w*4/3);
  const canvas=document.createElement('canvas');canvas.width=sw;canvas.height=sh;
  const context=canvas.getContext('2d');context.translate(sw,0);context.scale(-1,1);
  context.drawImage(video,(w-sw)/2,(h-sh)/2,sw,sh,0,0,sw,sh);
  canvas.toBlob(blob=>{
   if(!blob||gone)return;
   // The camera is released while the still is reviewed; Retake opens it again.
   release();setStill({blob,url:URL.createObjectURL(blob)});setState('review');
  },'image/jpeg',.92);
 }
 function retake(){
  const shot=still();setStill(null);if(shot)URL.revokeObjectURL(shot.url);
  setSaving(false);start();
 }
 async function accept(){
  const shot=still();if(!shot||saving())return;
  setSaving(true);
  try{
   const photo=await addPhoto(shot.blob,{kind:'camera'});
   // With a caller the page is about to be left by Back, which must no longer mean Retake.
   // Without one, return to the viewfinder.
   if(gone)return;if(props.onCapture){accepted=true;props.onCapture(photo.url)}else retake();
  }catch{if(!gone){setSaving(false);props.onNotice?.({title:'Camera unavailable',body:"The photo couldn't be saved."})}}
 }
 function flip(){facing=facing==='user'?'environment':'user';start()}
 const visibility=()=>{
  if(document.hidden&&state()==='live'){release();setState('start')}
  else if(!document.hidden&&state()==='start'&&!stream&&!gone)start();
 };
 onSettled(()=>{
  props.registerBack?.(()=>{
   if(menu()){setMenu(false);return true}
   if(state()==='review'&&!accepted){retake();return true}
   if(props.onCancel&&!accepted){props.onCancel();return true}
   return false;
  });
  start();
  document.addEventListener('visibilitychange',visibility);
  return ()=>{
   gone=true;release();document.removeEventListener('visibilitychange',visibility);
   const shot=still();if(shot)URL.revokeObjectURL(shot.url);
   props.registerBack?.(null);
  };
 });
 const dismiss=e=>{if(menu()&&!e.target.closest('.cam-menu,.cam-more'))setMenu(false)};
 return <PhotoLayer class="cam" overlay={props.overlay} nested={props.nested} full label="Camera">
  <div class="cam-body" data-state={state()} onPointerDown={dismiss}>
   <svg class="cam-signal" viewBox="0 0 480 30" aria-hidden="true"><path d="M24 21.2h5v4h-5zM30 17.2h5v8h-5zM36 13.2h5v12h-5zM42 10.2h5v15h-5zM48 6.2h5v19h-5z"/></svg>
   <button class="cam-ring cam-flash" aria-label="flash: auto"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M20 12h9l-4.5 9.5h4L16 34.5l3.5-9h-4z"/><path fill-rule="evenodd" d="M25 32.6l3.1-8.6h2.3l3.1 8.6h-2.1l-.7-2.2h-2.9l-.7 2.2zm3.4-3.6h1.7l-.85-2.7z"/></svg></button>
   <button class="cam-ring cam-front" aria-label="front camera" onClick={flip}><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 17.7h17v13.8H8zM12 16h5v1.7h-5z"/><circle cx="19.6" cy="25" r="5" fill="#000"/><circle cx="19.6" cy="25" r="3.5" fill="none" stroke="#fff" stroke-width="1.6"/><g stroke="#000" stroke-width="2.4" paint-order="stroke"><circle cx="29" cy="16.5" r="3.7"/><path d="M20.5 28q0-6.2 8.5-6.2t8.5 6.2l-.7 6.5q-.3 2.1-2.8 2.1H24q-2.5 0-2.8-2.1z"/></g><path d="M24.6 28.5v8M33.4 28.5v8" stroke="#000" stroke-width="1"/></svg></button>
   <video class="cam-feed" ref={el=>{video=el}} muted playsinline autoplay aria-label="Camera viewfinder"/>
   <svg class="cam-reticle" viewBox="0 0 252 115" aria-hidden="true"><path d="M1.5 11.5v-10h10M240.5 1.5h10v10M1.5 103.5v10h10M240.5 113.5h10v-10"/></svg>
   <Show when={state()==='error'&&!props.onNotice}><p class="cam-problem" role="alert">{problem()}</p></Show>
   <Show when={still()}>{shot=><img class="cam-feed cam-still" src={shot().url} alt="Photo just taken"/>}</Show>
   <button class="cam-shutter" aria-label="take photo" disabled={state()!=='live'} onClick={snap}><svg viewBox="0 0 93 93" aria-hidden="true"><circle cx="46.5" cy="46.5" r="44.5" fill="none" stroke="#fff" stroke-width="4"/><rect x="18" y="28" width="54.5" height="33.5" rx="2.5"/><path d="M24.5 28.5l2-3.5h6l3 3.5z"/><circle cx="40.5" cy="46.5" r="10.8" fill="#000"/><circle cx="40.5" cy="46.5" r="9.5"/><circle cx="40.5" cy="46.5" r="6" fill="#000"/><rect x="57" y="30" width="9" height="4.5" fill="#000"/></svg></button>
   <button class="pf-more cam-more" aria-label="More options" aria-expanded={menu()} onClick={()=>setMenu(!menu())}/>
   <Show when={menu()}><div class="cam-menu"><button onClick={()=>{setMenu(false);props.onSettings?.()}}>settings</button></div></Show>
   <div class="cam-actions">
    <button class="outline-button" disabled={saving()} onClick={accept}>accept</button>
    <button class="outline-button" disabled={saving()} onClick={retake}>retake</button>
   </div>
  </div>
 </PhotoLayer>;
}
