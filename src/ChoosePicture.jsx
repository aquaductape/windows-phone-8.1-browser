import {createSignal,lazy,Loading,Match,onSettled,Show,Switch} from 'solid-js';
import Icon from './Icon.jsx';
import PhotoLayer from './PhotoLayer.jsx';
import Photos from './Photos.jsx';
import './choose-picture.css';

const Camera=lazy(()=>import('./Camera.jsx')),PhotoCrop=lazy(()=>import('./PhotoCrop.jsx'));

/**
 * CHOOSE PICTURE: the all / albums / favorites picker, with the camera command.
 *
 *   <ChoosePicture overlay crop onPick={url=>…} onCancel={()=>…} registerBack={fn=>…} />
 *
 * Props
 *   onPick(url)       a picture was chosen (or taken with the camera, which also adds it to the Camera Roll).
 *                     url is an image URL: /media/mock/… for the generated mock photos, blob: for Camera Roll photos.
 *                     With `crop`, url is instead the square JPEG data: URL returned by the crop page.
 *   crop              after choosing or taking a picture, show the crop page (PhotoCrop) and report its result.
 *                     Back on the crop page returns to the picker.
 *   start             the Start background picker (Settings > start+theme > choose photo): opens on the albums pivot with an extra
 *                     Backgrounds album, and always crops, to a 1:2 portrait (url is then a 480x960 JPEG data: URL; see PhotoCrop).
 *                     The picker stays where it was (for example in the Backgrounds album) behind the crop page and the camera.
 *   onCancel()        Back was pressed at the picker's top level (the page has no cancel button; native Back cancels).
 *                     Only called through registerBack's function, so wire registerBack to your Back handling.
 *   overlay           render above the host page (recommended inside forms/lists); see PhotoLayer.jsx.
 *   active            default true; false unmounts the whole flow and resets it.
 *   onNotice(notice)  shell notice setter, passed to the camera for "camera unavailable".
 *   registerBack(fn)  fn() -> true when a Back press was used: inside the flow (camera/crop -> picker, album -> album
 *                     list) or, at the top level, by calling onCancel (when given). It returns false only at the top
 *                     level without onCancel, so the caller closes the overlay itself. null on unmount.
 *
 * Mount it lazily, in its own boundary, so the picker stays out of the startup bundle:
 *   const ChoosePicture=lazy(()=>import('./ChoosePicture.jsx'));
 *   <Loading><ChoosePicture active={picking()} overlay crop onPick={…} onCancel={()=>setPicking(false)} registerBack={fn=>{pickerBack=fn}} onNotice={setNotice}/></Loading>
 * and in your Back handling: `if(pickerBack?.())return;`.
 *
 * The list is the user's library (photo-library.js: camera shots in Camera Roll and dropped images in Uploads, newest first)
 * followed by the 12 generated mock photos (People and Scenery albums). Native layout: header at y32, pivots 'all albums favorites',
 * thumbnails 99x99 at x24 from y203, 72 px bar with the camera command.
 */
export default function ChoosePicture(props){
 return <Show when={props.active!==false}><Flow {...props}/></Show>;
}

function Flow(props){
 let childBack,hubBack;
 const [mode,setMode]=createSignal('pick'),[source,setSource]=createSignal('');
 const picked=url=>{if(props.crop||props.start){setSource(url);setMode('crop')}else props.onPick?.(url)};
 onSettled(()=>{
  props.registerBack?.(()=>{
   if(mode()!=='pick'){if(!childBack?.())setMode('pick');return true}
   if(hubBack?.())return true;
   if(!props.onCancel)return false;
   props.onCancel();return true;
  });
  return ()=>props.registerBack?.(null);
 });
 return <PhotoLayer class="choose" overlay={props.overlay} nested={props.nested} full={mode()!=='pick'} label="Choose picture">
  <Show when={mode()==='pick'||props.start}>
   <div class="choose-hub" style={{display:mode()==='pick'?undefined:'none'}}><Photos choose start={props.start} onNotice={props.onNotice} onPick={p=>picked(p.url)} registerBack={fn=>{hubBack=fn}}/></div>
   <div class="pf-bar" style={{display:mode()==='pick'?undefined:'none'}}><button class="picture-camera" aria-label="camera" onClick={()=>setMode('camera')}><Icon name="camera"/></button><span class="pf-more" aria-hidden="true"/></div>
  </Show>
  <Switch>
   <Match when={mode()==='camera'}><Loading><Camera nested onCapture={picked} onNotice={props.onNotice} registerBack={fn=>{childBack=fn}}/></Loading></Match>
   <Match when={mode()==='crop'}><Loading><PhotoCrop nested portrait={props.start} src={source()} onDone={url=>props.onPick?.(url)} onCancel={()=>setMode('pick')} registerBack={fn=>{childBack=fn}}/></Loading></Match>
  </Switch>
 </PhotoLayer>;
}
