import {createSignal,onSettled,Show} from 'solid-js';
import Icon from './Icon.jsx';
import PhotoLayer from './PhotoLayer.jsx';
import {cropGeometry,cropOutput,portraitRatio} from './photo-crop-math.js';
import {wheelPixels} from './trackpad.js';
import './photo-crop.css';

/**
 * Crop page for a contact photo (square) or a Start background (1:2 portrait).
 *
 *   <PhotoCrop src={url} onDone={croppedUrl=>…} onCancel={()=>…} />
 *
 * Props
 *   src               any same-origin image URL (blob:, data:, /media/…). A cross-origin URL without CORS
 *                     headers cannot be exported and ends in onCancel.
 *   portrait          Start background: the frame is 292x582 (x94, y73) and the page shows only the signal bars above it (until saved);
 *                     onDone gets a 480x960 JPEG data: URL. Dimming outside the frame is x0.39, x0.064 once saved.
 *   onDone(url)       ✓ was pressed: url is a square JPEG data: URL (at most 640 px, 384 px for typical photos).
 *   onCancel()        the Back button was pressed (through registerBack's function) or the picture could not be loaded or
 *                     exported. The page has no cancel button: native Back leaves it.
 *   active, overlay   as for Camera (see Camera.jsx).
 *   registerBack(fn)  fn() -> true when Back was used: ignored while the crop is saved, otherwise onCancel is called (when given);
 *                     false without onCancel. null on unmount.
 *
 * Geometry (native, 480x800): the photo covers the 384x384 frame at x48..432 (portrait photos are scaled to
 * width 384, landscape ones to height 384) and starts centred; drag to move it. The frame is a 1px white
 * square, everything outside it is dimmed, and the dimming deepens while the crop is saved. With `portrait` the
 * photo covers the 292x582 frame (a portrait photo is scaled to height 582, x66..415 for 480x800 sources).
 */
export default function PhotoCrop(props){
 return <Show when={props.active!==false}><CropView {...props}/></Show>;
}

const clamp=(v,limit)=>Math.max(-limit,Math.min(limit,v));
function CropView(props){
 let stage,frame,photo,drag,timer;
 const [size,setSize]=createSignal(null),[offset,setOffset]=createSignal([0,0]),[saving,setSaving]=createSignal(false);
 // Photo size and travel limits in frame units (1 = the frame width: 384 px square, 292 px portrait).
 const ratio=props.portrait?portraitRatio:1,geometry=()=>cropGeometry(size(),ratio,offset());
 const scale=()=>geometry().size,limits=()=>geometry().limits;
 onSettled(()=>{props.registerBack?.(()=>{if(saving())return true;if(!props.onCancel)return false;props.onCancel();return true});return ()=>{clearTimeout(timer);props.registerBack?.(null)}});
 const down=e=>{
  if(saving()||e.button||e.isPrimary===false)return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,from:offset()};stage.setPointerCapture(e.pointerId);
 };
 const move=e=>{
  if(e.pointerId!==drag?.id)return;
  const side=frame.getBoundingClientRect().width,[mx,my]=limits();
  setOffset([clamp(drag.from[0]+(e.clientX-drag.x)/side,mx),clamp(drag.from[1]+(e.clientY-drag.y)/side,my)]);
 };
 const up=e=>{if(e.pointerId===drag?.id)drag=null};
 const wheel=e=>{
  if(saving()||!size()||e.ctrlKey||e.metaKey)return;
  e.preventDefault();
  const side=frame.getBoundingClientRect().width,[mx,my]=limits();
  const dx=wheelPixels(e,'x',side),dy=wheelPixels(e,'y',side);
  setOffset(([x,y])=>[clamp(x-dx/side,mx),clamp(y-dy/side,my)]);
 };
 function done(){
  const s=size();if(!s||saving())return;
  const rect=geometry().rect,[sx,sy,sw,sh]=rect,out=cropOutput(rect,props.portrait),canvas=document.createElement('canvas');
  [canvas.width,canvas.height]=out;
  try{
   canvas.getContext('2d').drawImage(photo,sx,sy,sw,sh,0,0,...out);
   const url=canvas.toDataURL('image/jpeg',.9);
   setSaving(true);
   // Let the dimming finish before the page is left.
   timer=setTimeout(()=>props.onDone?.(url),220);
  }catch{props.onCancel?.()}
 }
 return <PhotoLayer class={['crop',{'crop-portrait':props.portrait}]} overlay={props.overlay} nested={props.nested} full label="Crop picture">
  <div class="crop-stage" ref={el=>{stage=el}} data-saving={saving()?'':undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel}>
   <div class="crop-frame" ref={el=>{frame=el}}>
    <img ref={el=>{photo=el}} src={props.src} alt="" draggable="false" style={{width:scale()[0]*100+'%',height:scale()[1]/ratio*100+'%',left:50+offset()[0]*100+'%',top:50+offset()[1]/ratio*100+'%',visibility:size()?'visible':'hidden'}}
     onLoad={e=>setSize({w:e.currentTarget.naturalWidth,h:e.currentTarget.naturalHeight})} onError={()=>props.onCancel?.()}/>
   </div>
  </div>
  <Show when={props.portrait}><span class="crop-signal" aria-hidden="true"><Icon name="signal"/></span></Show>
  <div class="pf-bar"><button class="picture-camera" aria-label="accept" disabled={!size()||saving()} onClick={done}><Icon name="check"/></button><span class="pf-more" aria-hidden="true"/></div>
 </PhotoLayer>;
}
