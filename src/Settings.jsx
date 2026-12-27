import {createSignal,For,lazy,Loading,onSettled,Show,untrack} from 'solid-js';
import Icon from './Icon.jsx';
import {MessageSettings} from './Messaging.jsx';
import PeopleSettings,{PhoneSettings,radioGroup} from './PeopleSettings.jsx';
import {attachSpring} from './spring.js';
import {attachNativeScroll} from './native-scroll.js';
import {moreTiles,setMoreTiles} from './start-density.js';
import {startBackground,setStartBackground} from './start-background.js';
import {background,setBackground,quickActions,quickSlots,assignQuickSlot,lockTimeout,navigationBar,navigationBars,setNavigationBar} from './phone-preferences.js';
import {createTransitionScope} from './transition-scope.js';
import {playSettingsPalette} from './settings-palette-motion.js';
import {attachSettingsSwitches} from './settings-switch-gesture.js';
import {applicationRows,applicationRoutes,systemRows,attachSettingsPivot} from './settings-index.js';
import {attachControlContact} from './control-contact.js';
import {prefersReducedMotion} from './motion-math.js';
import {browserUi,toggleBrowserUi} from './favicon.js';
import './settings.css';

const TonePicker=lazy(()=>import('./TonePicker.jsx')), ApplicationSettings=lazy(()=>import('./ApplicationSettings.jsx')), LockSettings=lazy(()=>import('./LockSettings.jsx')), ChoosePicture=lazy(()=>import('./ChoosePicture.jsx'));
export const settingTitles={settings:'system','photo-settings':'photos+camera','search-settings':'search',peoplesettings:'people',phonesettings:'phone','message-settings':'messaging',theme:'start+theme',ringtones:'ringtones+sounds',accounts:'email+accounts',lock:'lock screen',notifications:'notifications+actions',notifyMessages:'Messaging',notifyPhone:'Phone','wifi-settings':'Wi-Fi','airplane-settings':'airplane mode','bluetooth-settings':'Bluetooth','rotation-settings':'screen rotation','settings-about':'about','browser-settings':'browser','navigation-settings':'navigation bar'};
export const settingViews=Object.keys(settingTitles);
const colors=[['lime','#a4c400'],['green','#60a917'],['emerald','#008a00'],['teal','#00aba9'],['cyan','#1ba1e2'],['cobalt','#3e65ff'],['indigo','#6a00ff'],['violet','#aa00ff'],['pink','#f472d0'],['magenta','#d80073'],['crimson','#a20025'],['red','#e51400'],['orange','#fa6800'],['amber','#f0a30a'],['yellow','#e3c800'],['brown','#825a2c'],['olive','#6d8764'],['steel','#647687'],['mauve','#76608a'],['taupe','#87794e']];
const [vibrate,setVibrate]=createSignal(true),[locked,setLocked]=createSignal(true),[ringtone,setRingtone]=createSignal('Pure'),[reminder,setReminder]=createSignal('Windows reminder'),[sound,setSound]=createSignal({keys:true,lock:true,camera:true,alerts:true});

const [fullscreen,setFullscreen]=createSignal(false);
document.addEventListener('fullscreenchange',()=>setFullscreen(!!document.fullscreenElement));
const [notificationPrefs,setNotificationPrefs]=createSignal({});
const defaultNotifications={enabled:true,banners:true,sound:'default',vibrate:true};
export default function Settings(props){
 const [picker,setPicker]=createSignal(null),[applications,setApplications]=createSignal(false),[picking,setPicking]=createSignal(false);
 const choices=createTransitionScope();
 let root,scroller,palette,pivot,backFromDetail,pickerBack,stopPalette=()=>{},detach=()=>{};
 const title=()=>settingTitles[props.view]||props.view;
 const notificationPage=()=>props.view==='notifyMessages'||props.view==='notifyPhone';
 const notices=(route=props.view)=>notificationPrefs()[route]||defaultNotifications;
 const changeNotice=(key,value)=>setNotificationPrefs(previous=>({...previous,[props.view]:{...notices(),[key]:value}}));
 const accentName=()=>colors.find(([,hex])=>hex===props.accent)?.[0]||'custom';
 function selectBackground(value){
  if(picker()?.closing)return;
  const transaction=choices.begin();
  const commit=()=>{setBackground(value);setPicker(null)};
  if(prefersReducedMotion()){commit();return}
  setPicker(previous=>({...previous,closing:true,value}));transaction.delay(commit,300);
 }
 function finishPalette(value){
  const state=untrack(picker);
  if(!state||state.kind!=='accents'||state.closing)return;
  const transaction=choices.begin();stopPalette();
  if(value!==undefined)state.commit(value);
  if(prefersReducedMotion()){setPicker(null);return}
  setPicker({...state,closing:true,phase:'closing'});
  onSettled(()=>{
   if(!transaction.active()||!palette)return;
   stopPalette=playSettingsPalette(palette,{closing:true});
   transaction.delay(()=>{stopPalette();setPicker(null)},stopPalette.duration);
  });
 }
 const close=()=>{const state=untrack(picker);if(!state){if(untrack(picking)){if(!pickerBack?.())setPicking(false);return true}return backFromDetail?.()||false}if(state.kind==='background')selectBackground(background());else if(state.kind==='accents')finishPalette();else{choices.cancel();setPicker(null)}return true};
 onSettled(()=>{
  props.registerBack?.(close);
  const view=untrack(()=>props.view);
  // c150ec90: 21 px of slop and ~70 ms of presentation delay, followed by
  // a nearly linear coast to the bottom on the 337 px / 450 ms swipe.
  if(view!=='photo-settings'&&view!=='search-settings')detach=view==='settings'?attachNativeScroll(scroller,{compression:1779,appList:true}):(view==='message-settings'||view==='ringtones')?attachNativeScroll(scroller,{appList:true,inputDelay:view==='ringtones'?50:70,linearCoast:400}):attachSpring(scroller,{momentum:view==='theme'||view==='lock',touchPan:view==='lock'});
  if(view==='settings')pivot=attachSettingsPivot(root,scroller,applications,setApplications);
  const detachSwitches=attachSettingsSwitches(root);
  // The full-width list rows project more deeply than individual fields (1094f659).
  const detachContact=attachControlContact(root,'.settings-native-list>button,.setting-choice,.setting-color-picker>button,.setting-sounds-manager,.setting-start-photo .outline-button,.setting-check,.setting-quick-status>button,.setting-app-notification,.people-radio button',view==='settings'?1.2:1,view==='settings');
  const session=root.closest('.route-session'),content=root.closest('.content');
  const observer=new MutationObserver(()=>{
   if(session?.hidden||session?.dataset.active==='false')setPicking(false);
   if(!session?.hidden&&session?.dataset.active!=='false'&&!content?.inert)return;
   const state=untrack(picker);if(state?.kind!=='accents')return;
   choices.cancel();stopPalette();setPicker(state.closing?null:{...state,phase:'open'});
  });
  if(session)observer.observe(session,{attributes:true,attributeFilter:['hidden','data-active']});
  if(content)observer.observe(content,{attributes:true,attributeFilter:['inert']});
  return()=>{observer.disconnect();choices.dispose();stopPalette();pivot?.dispose();detachSwitches();detachContact();detach();props.registerBack?.(null)};
 });
 const choice=(label,value,action)=><div class={['setting-field',{'setting-background-open':label==='Background'&&picker()?.kind==='background','setting-background-closing':label==='Background'&&picker()?.closing}]} data-list-item><label>{label}</label><button class="setting-choice" onClick={action}>{value}</button><Show when={label==='Background'&&picker()?.kind==='background'}>{p=><div class="setting-background-options" data-selected={picker()?.closing?picker().value:background()} role="dialog" aria-label="BACKGROUND">{['light','dark'].map(value=><button class={{selected:background()===value}} onClick={()=>selectBackground(value)}>{value}</button>)}</div>}</Show></div>;
 const toggle=(label,value,action)=><div class="setting-field setting-switch-field" data-list-item><label>{label}</label><span>{value?'On':'Off'}</span><button role="switch" aria-label={label} aria-checked={String(!!value)} class={['setting-switch',{'is-on':value}]} onClick={action}><i/></button></div>;
 const check=(label,value,action)=><button role="checkbox" aria-label={label} aria-checked={String(!!value)} class="setting-check" data-list-item onClick={action}><i>{value&&<Icon name="check"/>}</i><span>{label}</span></button>;
 const choose=(heading,values,commit,kind,selected)=>{
  stopPalette();const transaction=choices.begin();
  const moving=kind==='accents'&&!prefersReducedMotion();
  setPicker({heading,values,commit,kind,selected,phase:moving?'entry':'open'});
  if(kind==='quick')transaction.frame(()=>palette?.querySelector('.selected')?.scrollIntoView({block:'nearest'}));
  if(moving)onSettled(()=>{
   if(!transaction.active()||!palette)return;
   stopPalette=playSettingsPalette(palette);
   transaction.delay(()=>{stopPalette();setPicker(previous=>previous?{...previous,phase:'open'}:null)},stopPalette.duration);
  });
 };
 const rows=()=>applications()?applicationRows.map(label=>[applicationRoutes[label],label]):[
 ['theme','start+theme',accentName()],['ringtones','ringtones+sounds',ringtone()],['accounts','email+accounts','set up email, contacts, and others'],['lock','lock screen','screen time-out: '+lockTimeout()],['notifications','notifications+actions','manage action center'],['wifi-settings','Wi-Fi',props.toggles.wifi?'on':'turned off, Wi-Fi Sense Off'],['airplane-settings','airplane mode',props.toggles.airplane?'turned on':'turned off'],['bluetooth-settings','Bluetooth',props.toggles.bluetooth?'on':'turned off'],...systemRows.map(([label,summary,route])=>[route,label,typeof summary==='function'?summary():summary??(props.toggles.rotation?'locked':'unlocked')])
 ];
 const network=()=>props.view==='wifi-settings'?'wifi':props.view==='bluetooth-settings'?'bluetooth':props.view==='airplane-settings'?'airplane':'rotation';
 return <section class={['native-settings',`native-setting-${props.view}`]} data-theme={background()} data-picker={picker()?.kind||''} aria-label={title()} ref={el=>{root=el}}>
  <header class="native-settings-heading" data-compact={notificationPage()||undefined} data-list-header><p>{notificationPage()?title().toUpperCase():'SETTINGS'}</p><Show when={props.view==='settings'} fallback={!notificationPage()&&<h1>{title()}</h1>}><div class="settings-native-pivots"><h1><span class="settings-previous-pivot" aria-hidden="true" inert>{applications()?'system':'applications'}</span>{applications()?'applications':'system'}</h1><button onClick={()=>pivot?.turn(1)}>{applications()?'system':'applications'}</button></div></Show></header>
  <div class="native-settings-scroll" data-route-scroll ref={el=>{scroller=el}}><div class="native-settings-body scroll-surface">
   <Show when={props.view==='settings'}><div class="settings-native-list" data-applications={applications()||undefined}><For each={rows()} keyed={row=>row[1]}>{row=><button data-list-item onClick={()=>row()[0]&&props.onOpen(row()[0])}><b>{row()[1]}</b><Show when={row()[2]}><small>{row()[2]}</small></Show></button>}</For></div></Show>
   <Show when={props.view==='theme'}><p class="setting-intro" data-list-item>Change your phone's background and <span>accent color</span> to match your mood today, this week, or all month.</p>{choice('Background',background(),()=>choose('BACKGROUND',['light','dark'],setBackground,'background'))}{choice('Accent color',<><i class="setting-accent-sample" style={{background:props.accent}}/>{accentName()}</>,()=>choose('ACCENTS',colors.map(([name])=>name),name=>props.onAccent(colors.find(c=>c[0]===name)[1]),'accents'))}<div class="setting-start-photo" data-list-item><div/><span>Start background<button class="outline-button" onClick={()=>setPicking(true)}>choose photo</button><Show when={startBackground()}><button class="setting-link" onClick={()=>setStartBackground()}>remove</button></Show></span></div><p class="setting-intro setting-more-intro">You can change the size and number of tiles available on your start screen.</p><div class="setting-more-tiles">{toggle('Show more Tiles',moreTiles(),()=>setMoreTiles(!moreTiles()))}</div><div class="setting-more-phone" aria-hidden="true"><i style={{'--preview-mask':`url('/native/settings/preview-${moreTiles()?6:4}-mask.svg')`}}/><img src={`/native/settings/preview-${moreTiles()?6:4}${background()==='light'?'-light':''}.svg`} alt=""/></div></Show>
   <Show when={props.view==='photo-settings'||props.view==='search-settings'}><ApplicationSettings search={props.view==='search-settings'} check={check} toggle={toggle} onOpen={props.onOpen} onNotice={props.onNotice} registerBack={fn=>{backFromDetail=fn}}/></Show>
   <Show when={props.view==='peoplesettings'}><PeopleSettings onOpen={props.onOpen} onNotice={props.onNotice} toggle={toggle} check={check}/></Show>
   <Show when={props.view==='message-settings'}><MessageSettings toggle={toggle} choose={choose}/></Show>
   <Show when={props.view==='phonesettings'}><PhoneSettings toggle={toggle} choice={choice} choose={choose} registerBack={fn=>{backFromDetail=fn}}/></Show>
   <Show when={props.view==='ringtones'}>{toggle('Vibrate',vibrate(),()=>setVibrate(!vibrate()))}{choice('Ringtone',ringtone(),()=>choose('Ringtone',null,setRingtone,'tone',ringtone()))}<button class="setting-link" data-list-item onClick={()=>props.onNotice({title:'Can’t connect',body:'We’re having trouble connecting right now. Try again in a little while.'})}>Learn how to add more</button>{choice('Reminders',reminder(),()=>choose('Reminders',null,setReminder,'tone',reminder()))}<p class="setting-caption">Play a sound for</p>{check('Key press',sound().keys,()=>setSound(v=>({...v,keys:!v.keys})))}{check('Lock and unlock',sound().lock,()=>setSound(v=>({...v,lock:!v.lock})))}{check('Camera shutter',sound().camera,()=>setSound(v=>({...v,camera:!v.camera})))}{check('System alerts',sound().alerts,()=>setSound(v=>({...v,alerts:!v.alerts})))}<button class="outline-button setting-sounds-manager" data-list-item onClick={()=>props.onOpen('notifications')}>manage app sounds</button></Show>
   <Show when={props.view==='accounts'}><button class="setting-add-account" data-list-item onClick={()=>props.onOpen('add-account')}><span><Icon name="plus"/></span><div>add an account<small>set up email, contacts, and others</small></div></button></Show>
   <Show when={props.view==='lock'}><LockSettings choice={choice} toggle={toggle} choose={choose} registerBack={fn=>{backFromDetail=fn}}/></Show>
   <Show when={props.view==='notifications'}><div class="setting-field" data-list-item><label>Choose your quick actions</label><div class="setting-quick-status">{quickSlots().map((key,i)=><button aria-label={`Quick action ${quickActions[key]}`} onClick={()=>choose('CHOOSE A QUICK ACTION',Object.keys(quickActions),name=>assignQuickSlot(i,name),'quick',key)}><Icon name={key}/></button>)}</div></div>{check('Show notifications in action center when my phone is locked',locked(),()=>setLocked(!locked()))}<p class="setting-intro setting-notification-intro" data-list-item>Turn notifications on or off for apps and settings, and choose whether to see banners at the top of the screen.</p>{['notifyMessages','notifyPhone'].map((route,i)=><button class="setting-app-notification" data-list-item onClick={()=>props.onOpen(route)}><span><Icon name={i?'phone':'messages'}/></span><div>{settingTitles[route]}<small>{notices(route).enabled?'On: '+[notices(route).banners&&'Banners',notices(route).sound!=='none'&&'Sounds',notices(route).vibrate&&'Vibrations'].filter(Boolean).join(', '):'Off'}</small></div></button>)}</Show>
   <Show when={['wifi-settings','bluetooth-settings','airplane-settings','rotation-settings'].includes(props.view)}>{toggle(props.view==='wifi-settings'?'Wi-Fi networking':title(),props.toggles[network()],()=>props.onToggle(network()))}<Show when={props.view==='wifi-settings'}><p class="setting-caption setting-wifi-help" data-list-item>Keeping Wi-Fi on can help save cellular data and battery. You can choose when you want it to turn back on.</p>{choice('Turn Wi-Fi back on',"in 1 hour",()=>choose('TURN WI-FI BACK ON',['in 1 hour','in 4 hours','in 1 day','manually'],()=>{}))}<button class="outline-button setting-wifi-button" data-list-item onClick={()=>props.onNotice({title:'Wi-Fi Sense',body:'A Microsoft account is required to use Wi-Fi Sense.'})}>Wi-Fi Sense</button><button class="outline-button setting-wifi-button" data-list-item onClick={()=>props.onNotice({title:'manage',body:'No known Wi-Fi networks.'})}>manage</button></Show></Show>
   <Show when={notificationPage()}>{toggle('Show in action center',notices().enabled,()=>changeNotice('enabled',!notices().enabled))}<fieldset disabled={!notices().enabled}>{check('Show notification banners',notices().banners,()=>changeNotice('banners',!notices().banners))}{choice('Notification sound',notices().sound,()=>choose('NOTIFICATION SOUND',['default','none',ringtone()],value=>changeNotice('sound',value)))}{check('Vibrate',notices().vibrate,()=>changeNotice('vibrate',!notices().vibrate))}<p class="setting-caption">When the Vibrate check box is selected, your phone will vibrate if your ringtones+sounds settings allow it</p></fieldset></Show>
   {/* The emulator has no on-screen buttons to colour, and its dot returns to the first choice whenever the page reopens (92610721); phones apply the choice. */}
   <Show when={props.view==='navigation-settings'}>{radioGroup('Navigation bar',navigationBars,navigationBar,setNavigationBar)}</Show>
   <Show when={props.view==='browser-settings'}>{toggle('Fullscreen',fullscreen(),()=>{if(fullscreen())document.exitFullscreen();else if(document.fullscreenEnabled)document.documentElement.requestFullscreen().catch(()=>{});else props.onNotice({title:'Can’t go fullscreen',body:'This browser doesn’t let web pages fill the screen.'})})}{toggle('Favicon using accent color',browserUi().icon,()=>toggleBrowserUi('icon'))}{toggle('Browser UI using accent color',browserUi().bars,()=>toggleBrowserUi('bars'))}{toggle('Old navigation bar buttons',!!browserUi().oldKeys,()=>toggleBrowserUi('oldKeys'))}</Show>
   <Show when={props.view==='settings-about'}><div class="setting-intro"><p>Phone information</p><p>Windows Phone 8.1</p><p>OS version: 8.10.14219.341</p></div></Show>
  </div></div>
  <Show when={props.view==='theme'&&picking()}><Loading><ChoosePicture start overlay onPick={url=>{setStartBackground(url);setPicking(false)}} onCancel={()=>setPicking(false)} registerBack={fn=>{pickerBack=fn}} onNotice={props.onNotice}/></Loading></Show>
  <Show when={picker()?.kind==='tone'?picker():null}>{p=><TonePicker reminders={p().heading==='Reminders'} selected={p().selected} commit={value=>{p().commit(value);setPicker(null)}}/>}</Show>
  <Show when={!['background','tone'].includes(picker()?.kind)?picker():null}>{p=> <section class={['setting-picker',{'setting-accents':p().kind==='accents'}]} role="dialog" aria-modal="true" data-index-picker={['status','quick'].includes(p().kind)?p().kind:undefined} aria-label={p().heading} data-palette-phase={p().phase} ref={el=>{palette=el}}><header>{p().heading}</header><div class={p().kind==='accents'?'setting-color-picker':''}><For each={p().values}>{value=><button class={{selected:p().selected===value}} aria-label={p().kind==='quick'?quickActions[value]:value} disabled={p().kind==='accents'&&p().phase!=='open'} style={p().kind==='accents'?{background:colors.find(c=>c[0]===value)[1]}:{}} onClick={()=>{if(p().kind==='accents')finishPalette(value);else{p().commit(value);setPicker(null)}}}><Show when={p().kind==='quick'}><Icon name={value}/></Show><Show when={p().kind!=='accents'}>{p().kind==='quick'?quickActions[value]:value}</Show></button>}</For></div></section>}</Show>
 </section>;
}
