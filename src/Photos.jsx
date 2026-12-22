import {createSignal,onSettled,Show} from 'solid-js';
import {attachControlContact} from './control-contact.js';
import {attachWheelSwipe} from './trackpad.js';
import {flicked,releaseVelocity,trackMovement} from './release-velocity.js';
import {interpolateSample,prefersReducedMotion} from './motion-math.js';
import {photoUrl,emptyPictures as empty} from './data.js';
import {photos as library,chooserPhotos,backgroundPhotos} from './photo-library.js';
import './photos.css';

const tabs=['all','albums','favorites'];
const titleWidths=[65,220,261],titleWidth=i=>titleWidths[i];
const wrap=i=>(i+3)%3;
const roll='Camera Roll';
// bdea7162 and 8125c9be: normalized entrance of the neighboring body after release.
// Until the native switch takes effect the outgoing content still follows delayed contact.
const entrance=[[0,0],[50,0],[70,.19],[91,.31],[119,.50],[147,.64],[181,.742],[216,.842],[251,.867],[286,.904],[327,.944],[355,.96],[390,.973],[430,.985],[485,.996],[520,1]];
/**
 * The Photos hub. Library photos (photo-library.js) are listed as 99 px thumbnails.
 *  - route use: `album` opens one album page (named by `albumName`, default Camera Roll), `pivot`/`select`
 *    hold the selected pivot, `open(route,detail)` navigates, `openPhoto(photo)` shows a photo.
 *  - `choose`: the CHOOSE PICTURE page (see ChoosePicture.jsx). Lists chooserPhotos(), tapping a photo calls
 *    onPick(photo), and an album tile drills into the album inside the page (hub-local pivot and album state;
 *    registerBack(fn) receives fn() -> true when Back left an album).
 *  - `start` (with `choose`): the Start background picker. It opens on the albums pivot, lists the Backgrounds album
 *    (backgroundPhotos, only in its own album page, as framed thumbnails) right after Camera Roll and shows the
 *    online section, where OneDrive reports a notice through onNotice.
 */
export default function Photos(props){
 let hub,pan,frame,release,queue=[],blockClick=false,leftForRoll=false;
 const [pose,setPose]=createSignal(null),[tab,setTab]=createSignal(props.start?1:0),[drill,setDrill]=createSignal(null);
 const inAlbum=()=>props.album||drill()!==null;
 const albumName=()=>drill()??props.albumName??roll;
 const pool=()=>props.choose?chooserPhotos():library();
 const extra=()=>props.start?backgroundPhotos:[];
 const listed=i=>{const all=inAlbum()?[...pool(),...extra()].filter(p=>p.album===albumName()):pool();return i===2?all.filter(p=>p.favorite):all};
 const albums=()=>[...new Set([...extra(),...pool()].map(p=>p.album))].filter(name=>name!==roll);
 const cover=name=>[...pool(),...extra()].find(p=>p.album===name)?.url;
 const index=()=>inAlbum()?0:props.choose?tab():props.pivot;
 const choosePivot=i=>props.choose?setTab(i):props.select(i);
 const origin=()=>pose()?.from??index();
 const scale=()=>hub.clientWidth/480;
 function stop(){cancelAnimationFrame(frame);frame=undefined;release=null;queue=[];setPose(null)}
 function select(i){stop();choosePivot(wrap(i))}
 function tick(now){
  frame=undefined;
  const state=release||pan;if(!state?.active)return;
  // Original presentation lags the input journal by about four 28ms moves.
  // Retain the journal's last painted pose while the fingers can still change direction.
  while(queue.length&&queue[0].at<=now)state.painted=queue.shift().dx;
  const dx=state.painted,heading=dx*titleWidth(dx>0?wrap(state.from-1):state.from)/480;
  if(release){
   const ms=now-release.at;
   if(ms>=release.duration){stop();return}
   if(ms>=50)queue.length=0;
   const k=release.dir?interpolateSample(entrance,ms)[1]:1-(1-Math.min(1,ms/165))**3;
   const dir=release.dir, gap=24,travel=dir>0?titleWidth(state.from)+gap:titleWidth(wrap(state.from-1))+gap;
   setPose({from:state.from,to:dir&&k>0?wrap(state.from+dir):null,head:heading+(-dir*travel-heading)*(1-(1-k)**1.4),
    body:dx+(-dir*480-dx)*k,inX:dir*480*(1-k),opacity:k});
  }else setPose({from:state.from,head:heading,body:dx});
  if(queue.length||release)frame=requestAnimationFrame(tick);
 }
 function schedule(){if(frame===undefined)frame=requestAnimationFrame(tick)}
 function down(e){
  if(inAlbum()||e.button||e.isPrimary===false)return;
  blockClick=false;pan={id:e.pointerId,x:e.clientX,y:e.clientY,samples:[{x:e.clientX,time:e.timeStamp}],button:e.pointerType==='touch'?e.target.closest('.photo-album,.photo-learn'):null};
 }
 function move(e){
  if(e.pointerId!==pan?.id)return;
  trackMovement(pan.samples,e.clientX,e.timeStamp);
  const dx=(e.clientX-pan.x)/scale(),dy=(e.clientY-pan.y)/scale();
  if(!pan.active){
   if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){pan=null;return}
   if(Math.abs(dx)<12)return;
   // The previous release already committed its destination, even if its
   // incoming pane is still moving. A second swipe starts from that destination.
   stop();pan.active=true;pan.from=index();pan.painted=0;hub.setPointerCapture(e.pointerId);
  }
  pan.dx=Math.max(-480,Math.min(480,dx));queue.push({at:e.timeStamp+115,dx:pan.dx});schedule();e.preventDefault();
 }
 function end(e){
  if(e.pointerId!==pan?.id)return;
  const state=pan;pan=null;
  if(!state.active){
   // Chromium can omit its compatibility click after the held edge moves.
   if(e.type==='pointerup'&&state.button){blockClick=true;state.button.click()}
   return;
  }
  blockClick=true;
  const dir=e.type==='pointercancel'||Math.abs(state.dx)<67&&!flicked(e,state.dx,releaseVelocity(state.samples,e.timeStamp)/scale())?0:-Math.sign(state.dx);
  release={...state,dir,at:e.timeStamp,duration:dir?520:165};
  setPose({from:state.from,head:pose()?.head||0,body:state.painted});
  if(dir)choosePivot(wrap(state.from+dir));
  if(prefersReducedMotion())stop();else schedule();
 }
 function paneStyle(i){
  const p=pose(),current=i===origin(),incoming=i===p?.to;
  return {visibility:current||incoming?'visible':'hidden',translate:(current?p?.body||0:incoming?p.inX:0)/4.8+'cqw 0',opacity:current?1-(p?.opacity||0):incoming?p.opacity:0};
 }
 onSettled(()=>{
  const detach=attachControlContact(hub,'.photo-album,.photo-learn');
  let wFrom=0,wDx=0;
  const wheelSwipe=attachWheelSwipe(hub,{
   disabled:()=>inAlbum(),
   onStart(){stop();wFrom=index();wDx=0},
   onMove(total){
    wDx=Math.max(-480,Math.min(480,total/scale()));
    setPose({from:wFrom,head:wDx*titleWidth(wDx>0?wrap(wFrom-1):wFrom)/480,body:wDx});
   },
   onEnd(total,velocity,direction){
    release={active:true,from:wFrom,painted:wDx,dir:direction,at:performance.now(),duration:direction?520:165};
    setPose({from:wFrom,head:pose()?.head||0,body:wDx});
    if(direction)choosePivot(wrap(wFrom+direction));
    if(prefersReducedMotion())stop();else schedule();
   },
   onCancel(){stop()}
  });
  const session=hub.closest('.route-session'),observer=new MutationObserver(()=>{
   if(!session.hidden&&leftForRoll){leftForRoll=false;hub.querySelector('.photo-scroll-hint')?.animate([{opacity:1,offset:0},{opacity:1,offset:.57},{opacity:0}],{duration:1020,easing:'linear'})}
  });if(session)observer.observe(session,{attributes:true,attributeFilter:['hidden']});
  props.registerBack?.(()=>{if(drill()===null)return false;setDrill(null);return true});
  function click(e){if(blockClick&&e.detail){e.preventDefault();e.stopImmediatePropagation();blockClick=false}}
  hub.addEventListener('click',click,true);
  return ()=>{detach();wheelSwipe();observer.disconnect();stop();hub.removeEventListener('click',click,true);props.registerBack?.(null)};
 });
 const showSamples=i=>props.samples?.some((_,j)=>i===0||props.favorite(j));
 const rollCover=()=>cover(roll)??(props.samples?.length>0?photoUrl(props.samples[0].file):undefined);
 const use=p=>props.choose?props.onPick?.(p):props.openPhoto?.(p);
 function openAlbum(name){
  leftForRoll=true;
  if(props.choose){stop();setDrill(name)}else props.open('photoalbum',name===roll?undefined:name);
 }
 const oneDrive=()=>props.choose?props.onNotice?.({title:'Microsoft account required',body:'Sign in with a Microsoft account to continue.'}):props.open('onedrive',undefined,true);
 return <div class="photo-hub" ref={el=>{hub=el}} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
  <header><p style={{visibility:inAlbum()&&!props.start?'hidden':undefined}}>{props.choose?'CHOOSE PICTURE':'PHOTOS'}</p><div class="photo-tabs" style={{translate:(pose()?.head||0)/4.8+'cqw 0'}}>
   <Show when={!inAlbum()} fallback={<h1>{albumName().toLowerCase()}</h1>}>
    <span class={['photo-prev-title',{selected:pose()?.to===wrap(origin()-1)}]} aria-hidden="true">{tabs[wrap(origin()-1)]}</span>
    {[0,1,2].map(delta=><button class={{selected:(pose()?.to??origin())===wrap(origin()+delta)}} style={{width:titleWidth(wrap(origin()+delta))/4.8+'cqw'}} aria-current={index()===wrap(origin()+delta)?'page':undefined} onClick={()=>select(origin()+delta)}>{tabs[wrap(origin()+delta)]}</button>)}
   </Show>
  </div></header>
  {(inAlbum()?[0]:[0,1,2]).map(i=><div class="photo-pane" data-tab={tabs[i]} aria-hidden={i===index()?'false':'true'} inert={i!==index()} style={paneStyle(i)}>
   {i===1?<><i class="photo-scroll-hint" aria-hidden="true"/><div class="photo-albums"><button class="photo-album" onClick={()=>openAlbum(roll)}><Show when={rollCover()}>{url=><img class="sample-roll-cover" src={url()} alt=""/>}</Show><span>Camera Roll</span></button>
     {albums().map(name=><button class="photo-album" onClick={()=>openAlbum(name)}><img class="sample-roll-cover" src={cover(name)} alt=""/><span>{name}</span></button>)}</div>
     <Show when={!props.choose||props.start}><h2>online</h2>
     <button class="photo-album online" onClick={oneDrive}><svg viewBox="14 7 129 79" aria-hidden="true"><path d="M39 77H31a17 17 0 0 1 0-34c-2-19 13-31 30-20C74-3 107 4 113 33q-5-1-9 2C88 15 60 23 55 47 40 50 35 61 39 77Z M60 86C40 85 36 56 62 51c4-24 30-27 40-10 13-6 29 2 28 17 19 3 16 27 2 28Z"/></svg><span>OneDrive</span></button></Show></>:
    <Show when={showSamples(i)||listed(i).length>0} fallback={<><p>{i===0?empty:'Have some special pictures? Tap the heart icon to add a photo to Favorites.'}</p>{i===2&&!props.choose&&<button class="photo-learn" onClick={()=>props.open('browser')}>learn more</button>}</>}>
     <Show when={listed(i).length>0}><div class="photo-thumbs" data-framed={albumName()==='Backgrounds'?'':undefined}>{listed(i).map(p=><button onClick={()=>use(p)}><img src={p.url} alt={p.alt??''} draggable="false"/></button>)}</div></Show>
     <Show when={showSamples(i)}><div class="photo-grid">{props.samples?.map((p,j)=><Show when={i===0||props.favorite(j)}><button onClick={()=>props.showPhoto(j)}><img src={photoUrl(p.file)} alt={p.alt}/></button></Show>)}</div></Show>
    </Show>}
  </div>)}
 </div>;
}
