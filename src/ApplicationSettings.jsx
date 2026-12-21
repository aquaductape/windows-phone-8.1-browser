import {createSignal,onSettled,Show} from 'solid-js';
import {Portal} from '@solidjs/web';
import InlineSetting from './InlineSetting.jsx';
import {PictureChooser} from './Messaging.jsx';
import {attachControlContact} from './control-contact.js';
import {attachSpring} from './spring.js';
import {photoMode,setPhotoMode,shuffleStartPhotos} from './photo-tile-preferences.js';
import './application-settings.css';

const [prefs,setPrefs]=createSignal({wake:false,pocket:false,geo:false,group:true,location:false,safe:'moderate',suggest:true,images:true});
const update=(key,value)=>setPrefs(old=>({...old,[key]:value}));
const cameraChecks=[['wake','Press and hold camera button to wake up the phone'],['pocket','Prevent accidental camera launch when phone is locked'],['geo','Use location info']];
const tileModes=['all photos','favorite photos','single photo'];
// b788b8ac: a slow 168 px / 781 ms pull settles at 236 px. 292bd0bd:
// a 370 px / 421 ms flick travels to the end. Both decay after the finger lifts.
function coast(el,v,start,track){
 const from=el.scrollTop,limit=el.scrollHeight-el.clientHeight;
 const duration=650*Math.log(Math.abs(v)/(.08*el.clientWidth/480));
 if(!(duration>0))return;
 const tick=now=>{const t=Math.min(duration,Math.max(0,now-start)),pos=from-v*650*(1-Math.exp(-t/650));el.scrollTop=pos;
  track(t<duration&&pos>0&&pos<limit?requestAnimationFrame(tick):undefined)};
 track(requestAnimationFrame(tick));
}
export default function ApplicationSettings(props){
 let root;
 const [expanded,expand]=createSignal(''),[pane,setPane]=createSignal('');
 function scrollTop(){const scroller=root?.closest('.native-settings-scroll');if(scroller)scroller.scrollTop=0}
 function back(){
  if(expanded()){expand('');return true}
  if(!pane())return false;
  setPane('');scrollTop();return true;
 }
 onSettled(()=>{
  props.registerBack(back);
  const detach=attachControlContact(root.closest('.native-settings'),'.app-settings-button,.app-settings-row:not(:disabled)');
  const scroll=attachSpring(root.closest('.native-settings-scroll'),{momentum:true,touchPan:true,coast});
  return ()=>{scroll();detach();props.registerBack(null)};
 });
 const choice=(label,value,options,select)=><InlineSetting label={label} value={value} options={options} expanded={expanded()===label} onExpand={()=>expand(label)} onCollapse={()=>expand('')} onSelect={select}/>;
 const check=(key,label)=>props.check(label,prefs()[key],()=>update(key,!prefs()[key]));
 const action=(label,click)=><button class="outline-button app-settings-button" onClick={click}>{label}</button>;
 const row=(label,caption,click)=><button class="app-settings-row" disabled={!click} onClick={click}><b>{label}</b><small>{caption}</small></button>;
 const browserLink=label=><button class="setting-link" onClick={()=>props.onOpen('browser')}>{label}</button>;
 return <div class="application-settings" ref={el=>{root=el}}>
  <Show when={props.search} fallback={<>
   {choice('Start Tile shows',photoMode(),tileModes,setPhotoMode)}
   {action(photoMode()==='single photo'?'choose photo':'shuffle now',()=>photoMode()==='single photo'?setPane('photo'):shuffleStartPhotos())}
   <p class="setting-caption app-camera-caption">Camera settings</p>
   {cameraChecks.map(([key,label])=>check(key,label))}
   <p class="setting-caption app-geo-help">Add location info to the pictures you take and display that info in the Photos app</p>
   {choice('Default camera app','Microsoft Camera',['Microsoft Camera'],()=>{})}
   <p class="setting-caption app-photo-caption">Photo settings</p>{check('group','Group my photos by time and location')}
   <h2 class="setting-subheading">Auto upload</h2>{row('OneDrive','turned off')}{row('apps','0 installed',()=>setPane('apps'))}
   {/* The emulator stays here after Reset; it does not reset these shell checkboxes. */}
   {action('reset camera',()=>{})}
   {browserLink('Privacy Statement')}
  </>}>
   {props.toggle('Use my location',prefs().location,()=>update('location',!prefs().location))}
   <p class="setting-caption">Use my location to provide me with better local search results.</p>
   {choice('SafeSearch',prefs().safe,['off','moderate','strict'],v=>update('safe',v))}
   {check('suggest','Get suggestions from Bing as I type')}{check('images','Allow Microsoft to store and use images from vision searches')}
   <p class="setting-caption">When you allow us to store and use images from vision searches, it helps us provide better local search results.</p>
   {action('delete history',()=>props.onNotice({title:'Are you sure?',body:"We're about to delete all previously-typed search terms, vision searches, and music searches from your phone.",confirm:'delete'}))}
   <p class="setting-caption">Delete previously-typed search terms, vision searches, and music searches from your phone.</p>
   {browserLink('View my Bing Rewards info')}{browserLink('Privacy Statement')}
  </Show>
  <Show when={pane()}><Portal mount={root.closest('.native-settings')}><section class="app-settings-subpage">
   <Show when={pane()==='photo'} fallback={<><p>AUTO UPLOAD</p><h1>apps</h1><div>Find and install apps that can automatically upload your content.</div>{action('get apps',()=>props.onOpen('store'))}</>}><PictureChooser open={props.onOpen}/></Show>
  </section></Portal></Show>
 </div>;
}
