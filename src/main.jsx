import {attachControlContact} from './control-contact.js';
import {createEffect,createMemo,createSignal,For,lazy,Loading,Match,onSettled,Show,Switch} from 'solid-js';
import {render} from '@solidjs/web';
import Icon,{appCommand as command} from './Icon.jsx';
import {MessageBar,AttachMenu,PictureChooser} from './Messaging.jsx';
import Keyboard from './Keyboard.jsx';
import Start from './Start.jsx';
import AppList from './AppList.jsx';
import HomePager from './HomePager.jsx';
import People from './People.jsx';
import {PeopleForm,peopleForms} from './PeopleForms.jsx';
import Music from './Music.jsx';
import Alarms,{localAlarms,playAlarmsEntry,playAlarmsExit,alarmsExitBlack} from './Alarms.jsx';
import ActionCenter from './ActionCenter.jsx';
import Settings,{settingViews,settingTitles} from './Settings.jsx';
import RouteHost from './RouteHost.jsx';
import {retainRoute,createSuspendedApps,routeKey,taskAppName} from './route-memory.js';
import Utilities from './Utilities.jsx';
import BrowserSetup,{browserConfigured} from './BrowserSetup.jsx';
import {microsoftAccountPrompt} from './account-prompt.js';
import {inspection} from './dev-inspection.js';
import {AddAccount,KidsCorner} from './AccountPages.jsx';
import Phone,{Dialer,playPhoneEntry} from './Phone.jsx';
import Games from './Games.jsx';
import TaskSwitcher,{captureTask} from './TaskSwitcher.jsx';
import {playStart,playPeople,playMusicSplash} from './native-motion.js';
import {attachSpring} from './spring.js';
import {attachWheelSwipe} from './trackpad.js';
import {prefersReducedMotion} from './motion-math.js';
import {createTransitionScope} from './transition-scope.js';
import {usePhoneTime} from './demo-date.js';
import {browserUi,tintBrowser} from './favicon.js';
import {recoverLostTaps} from './lost-tap.js';
import {background,navigationBar} from './phone-preferences.js';
import {startBackground} from './start-background.js';
import './phone-preferences.css';
import {attachBarDrag} from './app-bar-drag.js';
import {playColumnExit,playColumnEntry,playSettingsEntry,playSettingsExit,playSettingsRootEntry} from './column-motion.js';
import {playThemeResume} from './theme-resume-motion.js';
import {playSuspendExit,suspendExitTiming} from './suspend-motion.js';
import {playStartBackdrop} from './start-backdrop.js';
import {playPhoneSuspendExit,phoneSuspendTiming} from './phone-suspend-motion.js';
import {playGamesExit,gamesBackTiming} from './games-exit-motion.js';
import {playAppListLaunch,playAppListEntry,playCalculatorEntry,appLaunchBlack} from './app-launch-motion.js';
import {apps as appTitles,nativeApps,blocked as baseBlocked,people,photos,photoUrl,seedThreads,songs} from './data.js';
import {contacts,contactById,addContact,updateContact,hasNumber} from './contacts.js';
import {attachPhotoDrop} from './photo-drop.js';
import {photoCount} from './photo-count.js';
import './style.css';
import './native.css';
import './motion.css';

// Start downloads only the shell. Begin fetching the chosen app while the
// outgoing native animation still owns the screen.
const Office=lazy(()=>import('./Office.jsx')),Calendar=lazy(()=>import('./Calendar.jsx')),Photos=lazy(()=>import('./Photos.jsx')),OneDrive=lazy(()=>import('./OneDrive.jsx')),OneNote=lazy(()=>import('./OneNote.jsx')),Camera=lazy(()=>import('./Camera.jsx')),CallScreen=lazy(()=>import('./CallScreen.jsx')),PhonePick=lazy(()=>import('./PhonePick.jsx')),ContactProfile=lazy(()=>import('./ContactProfile.jsx')),ContactForm=lazy(()=>import('./ContactForm.jsx'));
const deferredPages={office:Office,calendar:Calendar,photos:Photos,photoalbum:Photos,onedrive:OneDrive,onenote:OneNote,camera:Camera,call:CallScreen,'pick-contact':PhonePick,person:ContactProfile,newcontact:ContactForm,editcontact:ContactForm};
const home={name:'start'};
// Development-only host for the photo chooser (?inspect=photo-flow); folded out of production builds.
const PhotoFlowDev=import.meta.env.DEV?lazy(()=>import('./photo-flow-dev.jsx')):null;
const isHome=name=>name==='start'||name==='apps',activeSession=()=>document.querySelector('.route-session[data-active="true"]');
const sampleLibrary=new URLSearchParams(location.search).get('demo')==='sample';
const duration=s=>`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;

const apps={...settingTitles,...appTitles};
const blocked={...baseBlocked,...Object.fromEntries(['cortana','maps','help','feedback','podcasts','wallet','finance','food','health','news','skype','sports','travel'].map(name=>[name,{title:name==='cortana'||name==='wallet'?'Microsoft account required':"Can't connect",body:name==='cortana'||name==='wallet'?'Sign in with a Microsoft account to continue.':'We’re having trouble connecting right now. Try again in a little while.'}]))};
const pivotCounts={photos:3,settings:2};
const columnRoutes=new Set(['apps',...settingViews,'messages','pick-contact','contact-search','message-search']);
// Office and Calendar enter their own way, then leave like a list: header first, rows in turn, bar dropping away.
const columnExits=new Set([...columnRoutes,'office','calendar']);
function Avatar(props){return <span class="avatar" style={{background:props.person.color}}>{props.person.photo?<img src={props.person.photo} alt=""/>:props.person.initials}</span>}
const OldKey=props=><svg class="navigation-bar-glyph" viewBox="0 0 53 53" fill="#fff"><path d={props.d}/></svg>;
function Progress(){return <div class="progress-dots" role="status" aria-label="Loading"><i/><i/><i/><i/><i/></div>}
function App(){
  const peopleBacks=new Map();
  const [driveLaunch,setDriveLaunch]=createSignal(0);
  const [hasFamilyRoom,setHasFamilyRoom]=createSignal(true);
  const phoneContacts=createMemo(()=>contacts().filter(hasNumber));
  const byId=id=>contactById(id)||people[0];
  function saveContact(fields,id){
    if(id){updateContact(id,fields);return id}
    const created=addContact(fields,accent());
    setThreads(current=>({...current,[created]:[]}));
    return created;
  }
  const [route,commitRoute]=createSignal(home),[sessions,setSessions]=createSignal([]),[homePage,setHomePage]=createSignal('start'),[motion,setMotion]=createSignal(''),
    [splash,setSplash]=createSignal(false),[notice,setNotice]=createSignal(null),
    [keyboard,setKeyboard]=createSignal(false),[keyboardLeaving,setKeyboardLeaving]=createSignal(false),
    [keyboardMode,setKeyboardMode]=createSignal('text'),[recipient,setRecipient]=createSignal(''),[draft,setDraft]=createSignal(''),[caret,setCaret]=createSignal(0),
    [threads,setThreads]=createSignal(sampleLibrary?seedThreads:Object.fromEntries(people.map(p=>[p.id,[]]))),[pivot,setPivot]=createSignal(0),
    [photo,setPhoto]=createSignal(0),[favorites,setFavorites]=createSignal([]),
    [track,setTrack]=createSignal(0),[position,setPosition]=createSignal(0),[playing,setPlaying]=createSignal(false),
    [shuffle,setShuffle]=createSignal(false),[repeat,setRepeat]=createSignal(false),[startEditing,setStartEditing]=createSignal(false),
    [accent,setAccent]=createSignal('#3e65ff'),[quick,setQuick]=createSignal(false),
    [recents,setRecents]=createSignal(false),[recentTasks,setRecentTasks]=createSignal([]),[menu,setMenu]=createSignal(false),
    [dial,setDial]=createSignal(''),[toggles,setToggles]=createSignal({wifi:false,bluetooth:false,airplane:false,rotation:false}),
    [alarms,setAlarms]=localAlarms(),[navigating,setNavigating]=createSignal(false);
  let history=[],field,scrollbox,lastSpace=-Infinity,longPress,keyboardExit,held=false,gesture,ignoreClickUntil=0;
  const messageContacts=phoneContacts;
  const threadContacts=()=>contacts().filter(p=>threads()[p.id]?.length);
  const fields={};
  let phoneBack,alarmBack;
  let browserBack,cameraBack,contactBack;
  let appListApi,musicBack,calendarBack,calendarLaunch,officeBack,oneNoteBack,startApi,actionCenterApi,homePagerApi;
  const settingsBacks=new Map(),suspendedApps=createSuspendedApps(),taskSnapshots=new Map();
  // Hubs that re-base their panorama when reopened from a Start tile or the App list (not on Back or Recents).
  const panoramaLaunch={},registerPanorama=name=>fn=>{panoramaLaunch[name]=fn};
  let cancelMotion=()=>{},pendingSettings;
  const time=usePhoneTime(()=>appName()==='calendar'?'5:03':appName()==='apps'?'5:06':'4:04');
  const transitions=createTransitionScope();
  function setRoute(next){if(isHome(next.name))setHomePage(next.name);else setSessions(items=>retainRoute(items,next));commitRoute(next)}
  const activeScroller=()=>document.querySelector('.home-pane[data-home-page="'+route().name+'"]')||document.querySelector('.route-session[data-active="true"] [data-route-scroll]')||activeSession()||scrollbox;
  const snapshot=()=>({...route(),pivot:pivot(),scroll:activeScroller()?.scrollTop||0,draft:draft(),recipient:recipient(),
    keyboard:keyboard()?keyboardMode():false,caret:caret()});
  const taskOwner=name=>settingViews.includes(name)?'settings':taskAppName(name);
  function rememberTask(){
    const name=isHome(route().name)?'start':taskOwner(route().name);
    const task={key:name,label:apps[name]||'Start',route:snapshot(),history:history.map(item=>({...item})),image:captureTask(scrollbox.closest('.display'))};
    taskSnapshots.delete(name);taskSnapshots.set(name,task);
    if(taskSnapshots.size>9)taskSnapshots.delete([...taskSnapshots.keys()].find(key=>key!=='start'));
  }
  function showRecents(){
    rememberTask();closeKeyboard(true);
    const includeStart=isHome(appName());
    setRecentTasks([...taskSnapshots.values()].filter(task=>includeStart||task.key!=='start'));setRecents(true);
  }
  function resumeTask(task){
    if(routeKey(route())!==routeKey(task.route)&&!isHome(appName()))suspendedApps.suspend(snapshot(),history);
    suspendedApps.discard(task.route);history=task.history;go(task.route,'backward',false,{instant:true,suspend:true});
  }
  function closeTask(task){
    if(recentTasks().length===1)setRecents(false);
    taskSnapshots.delete(task.key);suspendedApps.discardApp(task.key,taskOwner);setSessions(items=>items.filter(entry=>taskOwner(entry.route.name)!==task.key));setRecentTasks(items=>items.filter(item=>item!==task));
    if(taskOwner(appName())===task.key){history=[];setRoute(home)}
  }
  const appName=createMemo(()=>route().name);
  const storeStatus=()=>appName()==='store'&&!splash()&&!recents();
  const hideStatus=createMemo(()=>(appName()==='browser'?browserConfigured():['search','photo','music','nowplaying','office','games','camera'].includes(appName()))&&!splash());
  function closeKeyboard(immediate=false){
    field?.blur();
    if(immediate){
      clearTimeout(keyboardExit);setKeyboardLeaving(false);
    }else if(keyboard()&&!prefersReducedMotion()){
      clearTimeout(keyboardExit);setKeyboardLeaving(true);
      keyboardExit=setTimeout(()=>setKeyboardLeaving(false),250);
    }
    setKeyboard(false)
  }
  function cancelPendingSettings(){
    if(!pendingSettings)return false;
    const owner=pendingSettings;pendingSettings=null;
    transitions.cancel();cancelMotion();cancelMotion=()=>{};actionCenterApi?.close(true);
    history=history.filter(item=>item!==owner.historyItem);
    setNavigating(false);setMotion('');setSplash(false);return true;
  }
  function go(next,direction='forward',launching=false,options={}){
    deferredPages[next.name]?.preload();
    cancelPendingSettings();
    clearTimeout(longPress);
    const transaction=transitions.begin();
    const actionSettings=next.name==='settings'&&actionCenterApi?.isOpen();
    if(!actionSettings)actionCenterApi?.close(true);
    if(next.name!=='start')startApi?.dismiss();
    cancelMotion();cancelMotion=()=>{};setNavigating(false);closeKeyboard(true);setDraft(next.draft||'');setRecipient(next.recipient||'');setCaret(0);setNotice(null);
    const from=route().name;
    const freshLaunch=launching&&!sessions().some(entry=>entry.key===routeKey(next));
    const closing=direction==='backward'&&(isHome(next.name)||options.closeCurrent||peopleForms.includes(from))&&!isHome(from)&&!options.suspend&&routeKey(next)!==routeKey(route())?route():null;
    const commit=()=>{setRoute(next);if(closing){taskSnapshots.delete(closing.name);setSessions(items=>items.filter(entry=>entry.key!==routeKey(closing)));suspendedApps.discard(closing)}};
    if(from==='apps'&&next.name!=='apps')appListApi?.dismiss();
    const slide=from==='start'&&next.name==='apps'?'slide-left':from==='apps'&&next.name==='start'&&!options.homeReturn?'slide-right':null;
    if(slide||from==='start'&&next.name==='start'){
      if(!slide)homePagerApi?.reset();
      setMotion('');setSplash(false);setMenu(false);setQuick(false);setRecents(false);commit();return
    }
    setMenu(false);setQuick(false);setRecents(false);setMotion(direction);
    const reduced=prefersReducedMotion();
    // Every App list launch departs as the measured bottom-first feather; Calculator and Alarms also enter with their own planes.
    const nativeList=!options.instant&&!reduced&&launching&&from==='apps'&&next.name!=='apps';
    const nativeCalculator=nativeList&&next.name==='calculator',nativeAlarms=nativeList&&next.name==='alarm';
    const nativePhone=!options.instant&&!reduced&&launching&&from==='start'&&next.name==='phone';
    const nativeSettingsForward=!options.instant&&!reduced&&direction==='forward'&&from==='settings'&&settingViews.includes(next.name);
    const later=transaction.delay,paint=transaction.frame;
    const resetScroll=()=>{if(scrollbox){scrollbox.scrollTop=0;scrollbox.firstElementChild.style.translate=''}};
    const now=performance.now(),requestAt=Number.isFinite(options.startedAt)&&options.startedAt>=0&&options.startedAt<=now?options.startedAt:now;
    if(actionSettings){
      setMotion('captured');setSplash(false);
      if(options.instant||reduced){actionCenterApi.close(true);commit();resetScroll();setMotion('');return}
      setNavigating(true);
      const owner=pendingSettings={historyItem:history.at(-1)};
      const overlay=actionCenterApi.settingsExit({startedAt:requestAt});
      const underlay=from==='start'?playStart('settings',{startedAt:requestAt}):columnRoutes.has(from)?playColumnExit(document.querySelector(`.page-${from}`)):()=>{};
      cancelMotion=()=>{overlay();underlay()};
      later(()=>{
        if(pendingSettings!==owner)return;
        pendingSettings=null;cancelMotion();commit();resetScroll();
        onSettled(()=>{
          if(!transaction.active())return;
          const root=activeSession();
          const scroller=root?.querySelector('.native-settings-scroll');if(scroller)scroller.scrollTop=next.scroll||0;
          cancelMotion=playSettingsRootEntry(root,{startedAt:requestAt+overlay.entryEpoch});
          later(()=>{cancelMotion();setNavigating(false);setMotion('')},cancelMotion.duration);
        });
      },Math.max(0,requestAt+overlay.entryEpoch-performance.now()));
      return;
    }
    if(from==='start'&&next.name==='theme'&&direction==='backward'){
      const scrolled=next.scroll>0;
      if(scrolled)next={...next,scroll:0};
      setMotion('captured');setNavigating(!options.instant&&!reduced);
      const resume=()=>{
        const startedAt=performance.now();cancelMotion();commit();setSplash(false);
        onSettled(()=>{
          if(!transaction.active())return;
          activeScroller().scrollTop=next.scroll||0;
          if(options.instant||reduced||scrolled){setNavigating(false);return}
          cancelMotion=playThemeResume('entry',activeSession(),{startedAt});
          later(()=>{cancelMotion();setNavigating(false)},cancelMotion.duration);
        });
      };
      if(options.instant||reduced)resume();
      else{cancelMotion=playThemeResume('exit',document,{scrolled});later(resume,cancelMotion.duration)}
      return;
    }
    if(!options.instant&&!reduced&&launching&&from==='start'&&['calendar','office'].includes(next.name)){
      setMotion('captured');setNavigating(true);cancelMotion=playStart(next.name);
      later(()=>{
        cancelMotion();setSplash(next.name==='calendar'&&freshLaunch);commit();resetScroll();
        const enter=()=>{setSplash(false);later(()=>setNavigating(false),(next.name==='office'?31:13)/30*1000)};
        // DA's cold launch still shows the packaged logo at +745ms; the first
        // Calendar body appears at +1002ms. Warm launches enter directly.
        if(next.name==='calendar'&&freshLaunch)later(enter,407);else enter();
      },cancelMotion.duration+cancelMotion.blackDuration);
      return;
    }
    if(!options.instant&&!reduced&&(freshLaunch||launching&&next.name==='people')&&from==='start'&&['people','music'].includes(next.name)){
      setMotion('captured');setNavigating(true);
      cancelMotion=playStart(next.name);
      const showApp=()=>{
        cancelMotion();setSplash(next.name==='music');commit();setPivot(0);resetScroll();
        if(next.name==='people'){
          setSplash(false);paint(()=>{cancelMotion=playPeople('entry');later(()=>{cancelMotion();setNavigating(false)},29/30*1000)});
        }else{
          setSplash(true);paint(()=>{cancelMotion=playMusicSplash();later(()=>{cancelMotion();setSplash(false);setNavigating(false)},10/30*1000)});
        }
      };
      later(showApp,cancelMotion.duration+(freshLaunch?cancelMotion.blackDuration:0));
      return;
    }
    if(!options.instant&&!reduced&&next.name==='start'&&from!=='start'&&(from!=='apps'||options.homeReturn)){
      setMotion('captured');setNavigating(true);
      const returnHome=(startedAt=performance.now(),mode)=>{
        cancelMotion();commit();setSplash(false);resetScroll();
        paint(()=>{
          const backdrop=options.suspend||mode?playStartBackdrop(document,{startedAt,mode}):()=>{};
          const incoming=playStart(options.suspend?'home':'back',{startedAt});
          cancelMotion=()=>{incoming();backdrop()};
          later(()=>{cancelMotion();setNavigating(false)},incoming.duration);
        });
      };
      if(options.suspend&&from==='theme'){
        cancelMotion=playSuspendExit(activeSession(),{startedAt:requestAt});
        later(()=>returnHome(requestAt+suspendExitTiming.themeEntry),cancelMotion.duration);
      }
      else if(options.suspend&&from==='phone'){
        cancelMotion=playPhoneSuspendExit(activeSession(),{startedAt:requestAt});
        later(()=>returnHome(requestAt+phoneSuspendTiming.entry),cancelMotion.duration);
      }
      else if(from==='games'&&!options.suspend&&direction==='backward'){
        cancelMotion=playGamesExit(activeSession(),{startedAt:requestAt});
        later(()=>returnHome(requestAt+gamesBackTiming.entry,'games-back'),cancelMotion.duration);
      }
      else if(columnExits.has(from)){cancelMotion=playColumnExit(document.querySelector(`.page-${from}`));later(()=>returnHome(),cancelMotion.duration)}
      else if(from==='people'){cancelMotion=playPeople('exit');later(returnHome,8/30*1000)}
      else{setMotion('backward-out');later(()=>{setMotion('captured');returnHome()},250)}
      return;
    }
    const enter=()=>{
      const startedAt=performance.now();
      cancelMotion();cancelMotion=()=>{};
      const nativeHub=['calendar','office'].includes(next.name);
      const returningColumn=!options.instant&&direction==='backward'&&columnRoutes.has(next.name);
      const enteringSettings=!options.instant&&!reduced&&settingViews.includes(next.name);
      const enteringRoot=enteringSettings&&next.name==='settings'&&direction==='forward';
      const coldDrive=next.name==='onedrive'&&launching&&driveLaunch()===0;
      if(next.name==='onedrive'&&launching)setDriveLaunch(n=>n+1);
      const usesSplash=(next.name!=='onedrive'||coldDrive)&&freshLaunch&&!nativeHub&&!['people','phone','messages','calculator','alarm','camera','battery','onenote',...settingViews].includes(next.name);
      setSplash(usesSplash);commit();setPivot(next.pivot||0);setMotion(nativeCalculator?'calculator-entry':options.instant?'':returningColumn||enteringSettings||nativePhone||nativeAlarms?'captured':direction);setNavigating(nativeCalculator||nativeAlarms||nativeSettingsForward||nativePhone||enteringRoot);lastSpace=-Infinity;
      if(nativeCalculator)onSettled(()=>{
        if(!transaction.active())return;
        cancelMotion=playCalculatorEntry();
        later(()=>{cancelMotion();setMotion('');setNavigating(false)},cancelMotion.duration);
      });
      if(nativeAlarms)onSettled(()=>{
        if(!transaction.active())return;
        cancelMotion=playAlarmsEntry(activeSession(),{startedAt});
        later(()=>{cancelMotion();setNavigating(false)},cancelMotion.duration);
      });
      if(nativePhone)onSettled(()=>{
        if(!transaction.active())return;
        cancelMotion=playPhoneEntry(activeSession(),{startedAt});
        later(()=>{cancelMotion();setNavigating(false)},cancelMotion.duration);
      });
      if(nativeSettingsForward)onSettled(()=>{
        if(!transaction.active())return;
        cancelMotion=playSettingsEntry(activeSession());
        later(()=>{cancelMotion();setNavigating(false)},cancelMotion.duration);
      });
      else if(enteringRoot)paint(()=>{cancelMotion=playSettingsRootEntry(activeSession(),{startedAt});later(()=>{cancelMotion();setNavigating(false);setMotion('')},cancelMotion.duration)});
      else if(returningColumn||enteringSettings)paint(()=>{const page=document.querySelector(`.route-session[data-active="true"] .page-${next.name}`);cancelMotion=next.name==='apps'?playAppListEntry({root:page}):playColumnEntry(page);if(next.name==='apps')appListApi?.resume(cancelMotion.duration)});
      if(scrollbox){scrollbox.scrollTop=0;scrollbox.firstElementChild.style.translate=''}
      if(next.scroll!==undefined)paint(()=>{activeScroller().scrollTop=next.scroll});
      if(next.name==='message-search'&&next.keyboard!==false)paint(()=>fields['message-search']?.focus({preventScroll:true}));
      if(['compose','thread'].includes(next.name)&&next.keyboard!==false&&(next.name==='compose'||next.keyboard))paint(()=>{
        const target=fields[next.keyboard||(next.recipient?'text':'recipient')];
        target?.focus({preventScroll:true});
        if(next.caret!==undefined&&target){target.setSelectionRange(next.caret,next.caret);setCaret(target.selectionStart)}
      });
      if(usesSplash)later(()=>{
        setSplash(false);
        if(blocked[next.name]&&!['games','onedrive'].includes(next.name))later(()=>{actionCenterApi?.close(true);closeKeyboard();setNotice(blocked[next.name])},1050);
      },next.name==='onedrive'?820:next.name==='games'?20:480);
      else if(launching&&blocked[next.name]&&!['games','onedrive'].includes(next.name))later(()=>setNotice(blocked[next.name]),1050);
    };
    if(route().name!==next.name&&!reduced&&!options.instant){
      setNavigating(true);
      let exitTime=250;
      if(from==='start'){
        setMotion('captured');cancelMotion=playStart(next.name);exitTime=cancelMotion.duration+cancelMotion.blackDuration;
      }else if(from==='people'&&next.name==='familyroom'){
        // 5e5a6009 presents the first black frame at 321 ms and the
        // first Room pixels at 502 ms. Allow for the compositor and entry turn.
        setMotion('captured');later(()=>setMotion('room-exit'),300);exitTime=450;
      }else if(nativeSettingsForward){
        setMotion('captured');
        const root=document.querySelector(`.route-session[data-active="true"] .page-${from}`),display=root.closest('.display').getBoundingClientRect();
        const rows=[...root.querySelectorAll('.settings-native-list>button')].filter(el=>{const box=el.getBoundingClientRect();return box.bottom>display.top+32*display.width/480&&box.top<display.bottom});
        cancelMotion=playSettingsExit(root,{selectedIndex:Math.max(0,rows.findIndex(el=>el.querySelector('b')?.textContent===apps[next.name])),press:next.name==='ringtones'?'delayed':'immediate'});exitTime=cancelMotion.duration;
      }else if(nativeList){
        setMotion('captured');cancelMotion=playAppListLaunch(apps[next.name],{black:appLaunchBlack(next.name)});exitTime=cancelMotion.duration+cancelMotion.blackDuration;
      }else if(direction==='backward'&&from==='alarm'&&next.name==='apps'){
        setMotion('captured');cancelMotion=playAlarmsExit(activeSession());exitTime=alarmsExitBlack;
      }else if(direction==='backward'&&columnExits.has(from)){
        setMotion('captured');cancelMotion=playColumnExit(document.querySelector(`.page-${from}`));exitTime=cancelMotion.duration;
      }else setMotion(direction==='forward'?'forward-out':'backward-out');
      later(enter,exitTime);
    }else enter();
  }
  function open(name,detail,launching=false,options){
    if(performance.now()<ignoreClickUntil)return;
    rememberTask();
    if(name==='calendar'&&appName()==='start'&&launching)calendarLaunch?.();
    if(launching&&isHome(appName())){panoramaLaunch[name]?.();suspendedApps.discardApp(name,taskOwner)}
    history.push(snapshot());
    go({name,detail},'forward',launching,options);
  }
  function start(event){if(appName()==='start'){if(startApi?.back())return;startApi?.scrollToTop?.()}rememberTask();if(!isHome(appName()))suspendedApps.suspend(snapshot(),history);history=[];go(home,'backward',false,{suspend:true,startedAt:event?.timeStamp})}
  // A finished call or a speed dial choice leaves the Phone choosers (phone book, number chooser, keypad) behind and
  // returns to the screen that opened them: Phone itself, or a contact profile that placed the call.
  function toPhone(){while(history.at(-1)&&(history.at(-1).name==='dialer'||history.at(-1).name==='pick-contact'))history.pop();back()}
  function pinToStart(id){startApi?.pin(id);history=[];go(home,'backward',false,{homeReturn:true})}
  function back(event){
    const options={startedAt:event?.timeStamp};
    if(notice())return setNotice(null);
    if(cancelPendingSettings())return;
    if(actionCenterApi?.back())return;
    if(recents())return setRecents(false);
    if(menu())return setMenu(false);
    if(keyboard())return closeKeyboard();
    if(appName()==='start'&&startApi?.back())return;
    if(appName()==='apps'&&appListApi?.back())return;
    if(['people','familyroom'].includes(appName())&&peopleBacks.get(appName())?.())return;
    if(['newcontact','editcontact'].includes(appName())&&contactBack?.())return;
    if(appName()==='music'&&musicBack?.())return;
    if(appName()==='phone'&&phoneBack?.())return;
    if(appName()==='calendar'&&calendarBack?.())return;
    if((appName()==='camera'||appName()==='photo-flow')&&cameraBack?.())return;
    if(appName()==='alarm'&&alarmBack?.())return;
    if(appName()==='office'&&officeBack?.())return;
    if(appName()==='onenote'&&oneNoteBack?.())return;
    if(appName()==='browser'&&browserBack?.())return;
    if(settingViews.includes(appName())&&settingsBacks.get(appName())?.())return;
    if(isHome(appName())){
      const resume=suspendedApps.resume();
      if(resume){history=resume.history;go(resume.route,'backward',false,options);return}
    }
    
    if(history.length){
      const previous=history.pop();
      const resume=previous.name==='start'&&suspendedApps.resume();
      if(resume){history=resume.history;go(resume.route,'backward',false,{...options,closeCurrent:true})}
      else go(previous,'backward',false,options);
    }
    else if(appName()!=='start'){suspendedApps.discard(route());go(home,'backward',false,options)}
  }
  function toggle(key){setToggles(v=>({...v,[key]:!v[key]}))}
  function sendMessage(){
    const text=draft().trim();if(!text)return;
    const target=recipient().trim(), digits=/^[+\d()\s.-]+$/.test(target)&&target.replace(/\D/g,'');
    const id=route().detail||phoneContacts().find(p=>p.name.toLowerCase()===target.toLowerCase()||digits&&[p.phone,p.otherPhone].some(n=>n?.replace(/\D/g,'')===digits))?.id;
    if(!id)return setNotice({title:'Check recipient',body:'Choose a contact or enter the full name or phone number.'});
    setThreads(v=>({...v,[id]:[...v[id],{mine:true,text,time:'3:24 PM'}]}));
    if(appName()==='compose'){open('thread',id);return}
    setDraft('');setCaret(0);
    requestAnimationFrame(()=>{scrollbox.scrollTop=scrollbox.scrollHeight});
  }
  function commit(from,to,text){
    field.setRangeText(text,from,to,'end');
    if(field.dataset.mode==='recipient')setRecipient(field.value);else setDraft(field.value);
    setCaret(field.selectionStart);
    resizeMessage(field);
  }
  function edit(key){
    if(!keyboard()||!field?.isConnected)return;
    if(key==='Enter'){
      if(keyboardMode()==='recipient'){fields.text?.focus();return}
      return appName()==='thread'||appName()==='compose'?commit(field.selectionStart,field.selectionEnd,'\n'):closeKeyboard();
    }
    const {value,selectionStart:a,selectionEnd:b}=field,now=performance.now();
    if(key==='Space'&&['thread','compose'].includes(appName())&&keyboardMode()!=='recipient'&&a===b&&/[\p{L}\p{N}] $/u.test(value.slice(0,a))&&now-lastSpace<530){
      lastSpace=-Infinity;return commit(a-1,b,'. ');
    }
    lastSpace=key==='Space'?now:-Infinity;
    const from=key==='Backspace'&&a===b?Math.max(0,a-(Array.from(value.slice(0,a)).at(-1)?.length||0)):a;
    commit(from,b,key==='Backspace'?'':key==='Space'?' ':key);
  }
  function complete(word){
    if(!keyboard()||!field?.isConnected)return;
    lastSpace=-Infinity;
    const {value,selectionStart:a,selectionEnd:b}=field;
    const prefix=value.slice(0,a).match(/[\p{L}\p{M}'’]+$/u)?.[0]||'';
    const suffix=value.slice(b).match(/^[\p{L}\p{M}'’]+/u)?.[0]||'',end=b+suffix.length;
    commit(a-prefix.length,end,word+(value[end]===' '?'':' '));
  }
  async function paste(){
    if(!field?.isConnected)return;
    try{const text=await navigator.clipboard.readText();commit(field.selectionStart,field.selectionEnd,text)}catch{}
  }
  const input=(placeholder,kind='text',label=placeholder||'Recipient')=><input class="text-input" data-mode={kind} ref={el=>{fields[kind]=el;field=el}}
    type="text" inputmode="none" autocomplete="off" spellcheck="false" aria-label={label} placeholder={placeholder} value={kind==='recipient'?recipient():draft()}
    onFocus={e=>{field=e.currentTarget;setKeyboardMode(kind);setKeyboard(true);setCaret(e.currentTarget.selectionStart)}}
    onClick={e=>{field=e.currentTarget;setKeyboardMode(kind);setKeyboard(true);setCaret(e.currentTarget.selectionStart)}}
    onSelect={e=>{if(e.currentTarget.selectionStart!==caret())lastSpace=-Infinity;setCaret(e.currentTarget.selectionStart)}}
    onInput={e=>{lastSpace=-Infinity;if(kind==='recipient')setRecipient(e.currentTarget.value);else setDraft(e.currentTarget.value);setCaret(e.currentTarget.selectionStart)}}
    onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();edit('Enter')}}}/>;
  function resizeMessage(el){
    if(el?.tagName!=='TEXTAREA')return;
    const scale=el.closest('.phone').clientWidth/480;
    el.style.height='0px';el.style.height=Math.max(48*scale,Math.min(144*scale,el.scrollHeight))+'px';
  }
  function MessageField(){
    return <textarea class="text-input" rows="1" data-mode="text" ref={el=>{fields.text=el;field=el}}
      inputmode="none" autocomplete="off" spellcheck="false" aria-label="type a text message" placeholder="type a text message" value={draft()}
      onFocus={e=>{field=e.currentTarget;setKeyboardMode('text');setKeyboard(true);setCaret(e.currentTarget.selectionStart)}}
      onClick={e=>{field=e.currentTarget;setKeyboardMode('text');setKeyboard(true);setCaret(e.currentTarget.selectionStart)}}
      onSelect={e=>{if(e.currentTarget.selectionStart!==caret())lastSpace=-Infinity;setCaret(e.currentTarget.selectionStart)}}
      onInput={e=>{lastSpace=-Infinity;setDraft(e.currentTarget.value);setCaret(e.currentTarget.selectionStart);resizeMessage(e.currentTarget)}}
      onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();edit('Enter')}}}/>;
  }
  function selectTrack(i){setTrack((i+songs.length)%songs.length);setPosition(0);setPlaying(true)}
  function nextTrack(){selectTrack(shuffle()?Math.floor(Math.random()*songs.length):track()+1)}
  createEffect(()=>[accent(),browserUi()],tintBrowser);
  createEffect(playing,active=>{
    if(!active)return;
    const interval=setInterval(()=>{
      if(position()>=songs[track()].length){if(repeat())setPosition(0);else nextTrack()}
      else setPosition(v=>v+1);
    },1000);
    return ()=>clearInterval(interval);
  });
  onSettled(()=>{
    const detach=attachSpring(scrollbox),detachDrop=attachPhotoDrop(scrollbox.closest('.phone'));
    attachBarDrag(scrollbox.closest('.phone'));
    const photoSwipe=attachWheelSwipe(scrollbox,{disabled:()=>appName()!=='photo'||!!route().detail,onEnd(t,v,d){if(d)setPhoto(i=>(i+(d>0?1:photos.length-1))%photos.length)}});
    const dialogContact=attachControlContact(scrollbox.closest('.display'),'.scrim[data-prompt=room-invite] .outline-button');
    // Development-only reference poses; removed from production by Vite.
    if(import.meta.env.DEV&&inspection?.has('inspect')){
      const view=inspection.get('inspect'),frame=Number(inspection.get('frame'));
      setMotion('captured');setSplash(view==='music-splash');
      setRoute({name:view==='photo-flow'?'photo-flow':view==='settings'?(settingViews.includes(inspection.get('view'))?inspection.get('view'):'settings'):view==='calendar-launch'||view==='office-launch'?'start':view.startsWith('calculator')?'calculator':view.startsWith('calendar')?'calendar':view.startsWith('office')?'office':view.startsWith('people')?'people':view.startsWith('music')?'music':view.startsWith('apps')?'apps':'start'});
      document.fonts.ready.then(()=>requestAnimationFrame(()=>{
        if(view.startsWith('apps'))homePagerApi?.reset();
        if(view==='settings'&&inspection.get('phase')==='forward-entry')cancelMotion=playSettingsEntry(activeSession(),{frame:Number(inspection.get('time'))||0});
        else if(view==='apps-launch')cancelMotion=playAppListLaunch('Calculator',{frame:Number(inspection.get('time'))||0});
        else if(view==='calculator-entry')cancelMotion=playCalculatorEntry({frame:Number(inspection.get('time'))||0});
        else if(view==='people-entry'||view==='people-exit')cancelMotion=playPeople(view.slice(7),{frame});
        else if(view==='music-splash')cancelMotion=playMusicSplash({frame});
        else if(view==='start-native')cancelMotion=playStart(inspection.get('kind')||'music',{time:Number(inspection.get('time'))||0});
        else if(view==='start-exit'||view==='start-music'||view==='start-back')cancelMotion=playStart(view==='start-back'?'back':view==='start-music'?'music':'people',{frame});
        else if(view==='calendar-launch'||view==='office-launch'){
          const scroller=document.querySelector('.home-pane-start');if(scroller)scroller.scrollTop=216;
          cancelMotion=playStart(view.split('-')[0],{frame});
        }
      }));
    }
    const suppressSwipeClick=e=>{if(performance.now()<ignoreClickUntil){e.preventDefault();e.stopImmediatePropagation()}};
    scrollbox.addEventListener('click',suppressSwipeClick,true);
    const keydown=e=>{
      if(e.key==='Escape'||(e.altKey&&e.key==='ArrowLeft')){e.preventDefault();back(e)}
      if(e.altKey&&e.key.toLowerCase()==='h'){e.preventDefault();start()}
      if(e.altKey&&e.key.toLowerCase()==='s'){e.preventDefault();open('search',undefined,true)}
    };
    window.addEventListener('keydown',keydown);
    return ()=>{dialogContact();detach();photoSwipe();detachDrop();cancelMotion();transitions.dispose();clearTimeout(longPress);clearTimeout(keyboardExit);scrollbox.removeEventListener('click',suppressSwipeClick,true);window.removeEventListener('keydown',keydown)};
  });
  function beginSwipe(e){
    if(e.target.closest('.home-pager,.photo-hub'))return;
    if(e.target.closest('input')||(!isHome(appName())&&!pivotCounts[appName()]))return;
    gesture={x:e.clientX,y:e.clientY};
  }
  function endSwipe(e){
    if(!gesture)return;
    const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;gesture=null;
    if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.4){
      if(dx<0&&appName()==='start')open('apps');
      else if(dx>0&&appName()==='apps')start();
      else if(pivotCounts[appName()]){
        closeKeyboard();setDraft('');setPivot(i=>(Math.min(i,pivotCounts[appName()]-1)+(dx<0?1:pivotCounts[appName()]-1))%pivotCounts[appName()]);
      }
      ignoreClickUntil=performance.now()+350;
    }
  }
  const launch=name=>open(name,undefined,true);
  function Header(props){return <header class="app-header" data-list-header><p>{props.label}</p><h1>{props.title}</h1></header>}
  function Page(props){
    const person=()=>byId(props.current.detail);
    return <section class={['page',`page-${props.current.name}`,motion()]} aria-label={apps[props.current.name]||'Phone screen'}>
    <Switch>
      <Match when={props.current.name==='start'}><Start onOpen={launch} onApps={()=>open('apps')} onReady={api=>{startApi=api}} onEditingChange={setStartEditing}/></Match>
      <Match when={props.current.name==='apps'}><AppList onOpen={launch} onPin={pinToStart} isPinned={id=>!!startApi?.isPinned(id)} query={draft()} input={()=>input('search apps')} onReady={api=>{appListApi=api}} onSearchClose={()=>{setDraft('');closeKeyboard()}}/></Match>
      <Match when={props.current.name==='messages'}>
        <Header label="MESSAGING" title="threads"/>
        <Show when={!threadContacts().length}><p class="no-messages">No messages</p></Show>
        <div class="message-threads">{threadContacts().map(p=><button class="thread-row" data-list-item onClick={()=>open('thread',p.id)}>
          <div><h2>{p.name}</h2><span>{threads()[p.id].at(-1).time}</span></div>
          <p>{threads()[p.id].at(-1).mine?'Me: ':''}{threads()[p.id].at(-1).text}</p><small>text</small>
        </button>)}</div>
      </Match>
      <Match when={props.current.name==='message-attach'}><AttachMenu choose={kind=>{if(kind==='picture'||kind==='video')go({name:'message-picture',detail:kind},'forward');else if(kind==='contact')go({name:'pick-contact',detail:'message'},'forward')}}/></Match>
      <Match when={props.current.name==='message-picture'}><PictureChooser open={open} video={props.current.detail==='video'}/></Match>
      <Match when={props.current.name==='message-drafts'}><header class="message-caption">DRAFTS</header><p class="no-drafts">No drafts</p></Match>
      <Match when={props.current.name==='message-search'}>
        <header class="message-caption">MESSAGING SEARCH</header>{input('search','message-search','search messages')}
        <div class="message-threads">{contacts().filter(p=>threads()[p.id].some(m=>m.text.toLowerCase().includes(draft().toLowerCase()))).map(p=><button class="thread-row" onClick={()=>open('thread',p.id)}><h2>{p.name}</h2><p>{threads()[p.id].at(-1).text}</p></button>)}</div>
      </Match>
      <Match when={props.current.name==='compose'}>
        <div class="native-recipient"><span>To:</span>{input('','recipient')}<button aria-label="Choose recipient" onClick={()=>open('pick-contact','message')}><Icon name="plus"/></button></div>
        <Show when={recipient()&&keyboardMode()==='recipient'}><div class="recipient-suggestions">{messageContacts().filter(p=>p.name.toLowerCase().includes(recipient().toLowerCase())).map(p=><button onClick={()=>{setRecipient(p.name);fields.text?.focus()}}>{p.name}<small>{p.phone||p.otherPhone}</small></button>)}</div></Show>
      </Match>
      <Match when={props.current.name==='pick-contact'&&props.current.detail!=='message'}><PhonePick detail={props.current.detail} open={open} onDone={toPhone}/></Match>
      <Match when={props.current.name==='pick-contact'}>
        <header class="message-caption">CHOOSE A CONTACT</header><Show when={!messageContacts().length}><div class="message-no-contacts"><p>We couldn't find any contacts for that.</p><button onClick={()=>open('addcontacts')}>add some contacts</button></div></Show>{messageContacts().map(p=><button class="contact-row" onClick={()=>{const previous=history.pop()||{name:'compose'};go({...previous,recipient:p.name,keyboard:'text',caret:previous.draft?.length||0},'backward')}}><Avatar person={p}/><span>{p.name}</span></button>)}
      </Match>
      <Match when={props.current.name==='contact-search'}>
        <Header label="PEOPLE" title="search"/><div class="app-search">{input('search contacts')}<Icon name="search"/></div>
        {contacts().filter(p=>p.name.toLowerCase().includes(draft().toLowerCase())).map(p=><button class="contact-row" onClick={()=>open('person',p.id)}><Avatar person={p}/><span>{p.name}</span></button>)}
      </Match>
      <Match when={props.current.name==='thread'}>
        <header class="thread-header"><h1>{person().name}</h1><p>text</p></header>
        <div class="conversation"><p class="conversation-date">Today</p><For each={threads()[props.current.detail]}>{m=><div class={['bubble',m.mine?'sent':'received']}><p>{m.text}</p><small>{m.time}</small></div>}</For></div>
      </Match>
      <Match when={['people','familyroom'].includes(props.current.name)}><People room={props.current.name==='familyroom'} hasRoom={hasFamilyRoom()} onPin={()=>pinToStart('familyroom')} onDelete={()=>{setHasFamilyRoom(false);startApi?.removePin('familyroom');back()}} people={contacts()} onOpen={open} registerBack={fn=>{if(fn)peopleBacks.set(props.current.name,fn);else peopleBacks.delete(props.current.name)}} registerLaunch={registerPanorama('people')} onPerson={id=>open('person',id)} onSearch={()=>open('contact-search')} onNotice={setNotice}/></Match>
      <Match when={props.current.name==='music'}><Music searchQuery={draft()} resetSearch={()=>setDraft('')} searchInput={()=>input('','music-search','Search collection')} songs={inspection?.get('empty')==='1'?[]:songs} photoUrl={photoUrl} onPlay={i=>{selectTrack(i);open('nowplaying')}} onNotice={setNotice} registerBack={fn=>{musicBack=fn}}/></Match>
      <Match when={props.current.name==='newcontact'||props.current.name==='editcontact'}><ContactForm id={props.current.name==='editcontact'?props.current.detail:undefined} number={props.current.name==='newcontact'?props.current.detail:undefined} onSave={saveContact} onSaved={id=>{if(props.current.name==='editcontact')back();else go({name:'person',detail:id},'backward',false,{closeCurrent:true})}} onBack={back} onNotice={setNotice} registerBack={fn=>{contactBack=fn}}/></Match>
      <Match when={peopleForms.includes(props.current.name)}><PeopleForm view={props.current.name} onOpen={open} onBack={back}/></Match>
      <Match when={props.current.name==='person'}><ContactProfile contact={person()} open={open} onNotice={setNotice}/></Match>
      <Match when={props.current.name==='photos'||props.current.name==='photoalbum'}><Photos album={props.current.name==='photoalbum'} pivot={pivot()} select={setPivot} open={open} samples={sampleLibrary?photos:null} favorite={i=>favorites().includes(i)} showPhoto={i=>{setPhoto(i);open('photo')}} albumName={props.current.detail} openPhoto={p=>open('photo',{url:p.url,alt:p.alt})}/></Match>
      <Match when={props.current.name==='photo'}>
        <div class="photo-view" onPointerDown={e=>{gesture={x:e.clientX}}} onPointerUp={e=>{if(gesture&&Math.abs(e.clientX-gesture.x)>45)setPhoto(i=>(i+(e.clientX<gesture.x?1:photos.length-1))%photos.length);gesture=null}}>
          <img src={props.current.detail?.url||photoUrl(photos[photo()].file)} alt={props.current.detail?props.current.detail.alt:photos[photo()].alt}/>
        </div>
      </Match>
      <Match when={props.current.name==='nowplaying'}>
        <div class="now-playing">
          <img class="cover" src={photoUrl(songs[track()].cover)} alt={`${songs[track()].album} album artwork`}/>
          <h2>{songs[track()].title}</h2><p>{songs[track()].artist}</p><small>{songs[track()].album}</small>
          <div class="timeline"><input type="range" aria-label="Playback position" min="0" max={songs[track()].length} value={position()} onInput={e=>setPosition(e.currentTarget.valueAsNumber)}/><div><span>{duration(position())}</span><span>{duration(songs[track()].length)}</span></div></div>
          <div class="transport">{command('previous','previous',()=>selectTrack(track()-1))}{command(playing()?'pause':'play',playing()?'pause':'play',()=>setPlaying(!playing()))}{command('next','next',nextTrack)}</div>
        </div>
      </Match>
      <Match when={props.current.name==='phone'}>
        <Phone onOpen={open} openDialer={()=>{setDial('');open('dialer')}} registerBack={fn=>{phoneBack=fn}}/>
      </Match>
      <Match when={props.current.name==='dialer'}>
        <Dialer number={dial()} setNumber={setDial} onOpen={open}/>
      </Match>
      <Match when={props.current.name==='call'}><CallScreen detail={props.current.detail} onEnd={toPhone}/></Match>
      <Match when={props.current.name==='camera'}><Camera active={appName()==='camera'&&!splash()&&!recents()} onCapture={()=>back()} onNotice={setNotice} onSettings={()=>open('photo-settings')} registerBack={fn=>{cameraBack=fn}}/></Match>
      <Match when={PhotoFlowDev&&props.current.name==='photo-flow'}><PhotoFlowDev onNotice={setNotice} registerBack={fn=>{cameraBack=fn}}/></Match>
      <Match when={props.current.name==='office'}><Office onNotice={setNotice} registerBack={fn=>{officeBack=fn}} registerLaunch={registerPanorama('office')}/></Match>
      <Match when={props.current.name==='calendar'}><Calendar onNotice={setNotice} registerBack={fn=>{calendarBack=fn}} registerLaunch={fn=>{calendarLaunch=fn}}/></Match>
      <Match when={props.current.name==='alarm'}><Alarms items={alarms()} update={setAlarms} registerBack={fn=>{alarmBack=fn}}/></Match>
      <Match when={settingViews.includes(props.current.name)}><Settings view={props.current.name} accent={accent()} toggles={toggles()} onOpen={open} onAccent={setAccent} onToggle={toggle} onNotice={setNotice} registerBack={fn=>{if(fn)settingsBacks.set(props.current.name,fn);else settingsBacks.delete(props.current.name)}}/></Match>
      <Match when={props.current.name==='kidcorner'}><KidsCorner onNotice={setNotice}/></Match>
      <Match when={props.current.name==='mail'}><AddAccount onNotice={setNotice}/></Match><Match when={props.current.name==='add-account'}><AddAccount more onNotice={setNotice}/></Match>
      <Match when={['battery','calculator','datasense','downloads','radio','storage','video'].includes(props.current.name)}><Utilities name={props.current.name} label={apps[props.current.name]}/></Match>
      <Match when={props.current.name==='browser'&&!browserConfigured()}><BrowserSetup registerBack={fn=>{browserBack=fn}}/></Match>
      <Match when={props.current.name==='browser'}><div class="ie-page"><div class="ie-toolbar"><span class="ie-tabs"><Icon name="tab"/></span><div>browse or search</div><span>•••</span></div></div></Match>
      <Match when={props.current.name==='search'}><div class="bing-page"><img src="/media/bing.webp" alt="Bing starting screen with a photograph of ancient Roman ruins"/></div></Match>
      <Match when={props.current.name==='games'}><Games onOpen={open} onNotice={setNotice}/></Match>
      <Match when={props.current.name==='onedrive'}><OneDrive active={appName()==='onedrive'&&!splash()} cold={driveLaunch()===1} launch={driveLaunch()} promptOpen={appName()==='onedrive'&&!!notice()} prompt={()=>setNotice(microsoftAccountPrompt(open))}/></Match>
      <Match when={props.current.name==='onenote'}><OneNote registerBack={fn=>{oneNoteBack=fn}}/></Match>
      <Match when={blocked[props.current.name]}>
        <Show when={props.current.name==='store'} fallback={<div class="account-start"><Show when={nativeApps.find(app=>app[0]===props.current.name)} fallback={<Icon name={props.current.name}/>}>{app=><img class="account-app-icon" src={`/native/app-list/${app()[2]}.svg`} alt=""/>}</Show><h1>{apps[props.current.name]}</h1><Progress/></div>}>
          <div class="store-start"><div class="store-rating">★★★★★<small>0 ratings</small></div><p class="store-terms">By installing you agree to the <u>Terms of Use</u> and <u>other terms</u></p></div>
        </Show>
      </Match>
    </Switch></section>;
  }
  return <main class="phone" data-theme={background()} data-photo={startBackground()?'':undefined} style={{'--accent':accent(),'--start-photo':startBackground()&&`url(${startBackground()})`}} aria-label="Windows Phone 8.1 demo">
    <div class={['display',{'full-screen':hideStatus()}]}>
      <Show when={!hideStatus()||recents()}><button class={['status-bar flex items-center justify-between',{'store-status':storeStatus()}]} disabled={!!notice()||splash()} aria-label="Open action center" onClick={()=>actionCenterApi?.open()}>
        <span class="status-left"><Show when={storeStatus()} fallback={<><Icon name={toggles().airplane?'airplane':'signal'}/></>}>Loading...</Show></span><span class="status-right"><Icon name="battery"/><time>{time()}</time></span>
      </button></Show>
      <div class="content" inert={!!notice()||quick()||recents()||navigating()}>
        <div class="scrollbox overflow-y-auto" ref={el=>{scrollbox=el}} onPointerDown={beginSwipe} onPointerUp={endSwipe} onPointerCancel={()=>{gesture=null}}><div class="scroll-surface">
          <div class="home-session" hidden={!isHome(appName())||splash()} inert={!isHome(appName())||splash()} aria-hidden={!isHome(appName())||splash()?'true':'false'}><HomePager disabled={startEditing()||navigating()||!isHome(appName())} page={homePage()} onReady={api=>{homePagerApi=api}} onPageChange={name=>{if(route().name!==name){if(name==='apps')history.push(home);else{history=[];appListApi?.dismiss();closeKeyboard(true);setDraft('')}setRoute({name});setMotion('')}}} renderStart={()=><Page current={home}/>} renderApps={()=><Page current={{name:'apps'}}/>}/></div>
          <RouteHost sessions={sessions()} route={route()} hidden={isHome(appName())||splash()} render={current=><Loading><Page current={current}/></Loading>}/>
        </div></div>
        <Show when={appName()==='thread'||appName()==='compose'}><div class="message-compose"><MessageField/></div></Show>
        <Show when={keyboard()||keyboardLeaving()}><div class="keyboard-space" data-open={keyboard()?'true':'false'} aria-hidden={!keyboard()} inert={!keyboard()}><div>
          <Keyboard mode={keyboardMode()} value={keyboardMode()==='recipient'?recipient():draft()} caret={caret()} onWord={complete} onKey={edit} onPaste={paste} onClose={closeKeyboard} enterLabel="Enter"/>
        </div></div></Show>
        <Show when={['messages','message-drafts','thread','compose'].includes(appName())||appName()==='pick-contact'&&route().detail==='message'}><MessageBar view={appName()} menu={menu()} more={()=>setMenu(!menu())} empty={!threadContacts().length} select={()=>setMenu(!menu())} open={open} send={sendMessage} sendDisabled={!draft().trim()||(appName()==='compose'&&!recipient().trim())} speak={()=>setNotice({title:'Can’t connect',body:'Speech requires a network connection. Try again later.'})}/></Show>
        <Show when={appName()!=='photoalbum'&&(appName()!=='photos'||sampleLibrary||photoCount()>0)&&![...peopleForms,'alarm','messages','thread','compose','message-attach','message-picture','message-drafts','message-settings','familyroom','person','start','apps','people','phone','music','calendar','office','onenote','pick-contact','contact-search','message-search','kidcorner','mail','add-account','browser','search','dialer','call','camera','battery','calculator','datasense','downloads','radio','storage','video',...settingViews].includes(appName())&&!blocked[appName()]&&!splash()}>
          <div class={['app-bar',{expanded:menu()}]}><div class="app-bar-commands">
            <Switch>
              <Match when={appName()==='photos'}><Show when={sampleLibrary}>{command('camera','camera',()=>launch('camera'))}</Show>{command('check','select',()=>setMenu(!menu()))}</Match>
              <Match when={appName()==='photo'&&!route().detail}>{command('previous','previous',()=>setPhoto(i=>(i+photos.length-1)%photos.length))}{command('heart','favorite',()=>setFavorites(v=>v.includes(photo())?v.filter(i=>i!==photo()):[...v,photo()]),favorites().includes(photo()))}{command('next','next',()=>setPhoto(i=>(i+1)%photos.length))}</Match>
              <Match when={appName()==='nowplaying'}>{command('shuffle','shuffle',()=>setShuffle(!shuffle()),shuffle())}{command('repeat','repeat',()=>setRepeat(!repeat()),repeat())}</Match>
            </Switch>
          </div><button class="ellipsis" aria-label="More options" onClick={()=>setMenu(!menu())}>•••</button>
            <Show when={menu()}><div class="more-options"><button onClick={()=>{setMenu(false);open('settings')}}>settings</button><button onClick={start}>start</button></div></Show>
          </div>
        </Show>
      </div>
      <Show when={splash()}><Switch><Match when={appName()==='onedrive'}><div class="splash drive-splash">OneDrive</div></Match><Match when={appName()==='music'}><div class="native-music-splash"><img src="/native/music/splash-screen.svg" alt=""/></div></Match><Match when={appName()==='calendar'}><div class="native-calendar-splash"><img src="/native/calendar-splash.svg" alt="Starting Calendar"/></div></Match><Match when={true}><div class={['splash',`app-${appName()}`]}><Icon name={appName()==='search'?'bing':appName()}/></div></Match></Switch></Show>
      <Show when={notice()}><div class="scrim" data-prompt={notice().kind}><section class="alert" role="alertdialog" aria-modal="true" aria-labelledby="alert-title" aria-describedby="alert-description" onKeyDown={e=>{if(e.key==='Tab'){const buttons=[...e.currentTarget.querySelectorAll('button')];e.preventDefault();buttons[(buttons.indexOf(document.activeElement)+(e.shiftKey?-1:1)+buttons.length)%buttons.length]?.focus()}}}>
        <h2 id="alert-title">{notice().title}</h2><p id="alert-description">{notice().body}</p>
        <div class="alert-actions"><Show when={notice().confirm}><button class="outline-button" onClick={()=>{const action=notice().onConfirm;setNotice(null);action?.()}}>{notice().confirm}</button></Show><button class="outline-button" ref={el=>requestAnimationFrame(()=>el.isConnected&&el.focus())} onClick={()=>setNotice(null)}>{notice().confirm?'cancel':'close'}</button></div>
      </section></div></Show>
      <Show when={(appName()==='store'&&!splash())||(splash()&&!['people','music','calendar','onedrive','games'].includes(appName()))}><Progress/></Show>
      <ActionCenter onReady={api=>{actionCenterApi=api}} onOpenChange={setQuick} toggles={toggles()} toggle={toggle} onSettings={event=>{if(!pendingSettings)open('settings',undefined,false,{startedAt:event?.timeStamp})}} onQuickSetting={key=>key==='wifi'?open('wifi-settings'):key==='camera'?open('camera'):toggle(key)}/>
      <Show when={recents()}><TaskSwitcher tasks={recentTasks()} onClose={closeTask} onSelect={resumeTask}/></Show>
    </div>
    <nav class="navigation-bar" data-bar={navigationBar()||undefined} data-old={browserUi().oldKeys?'':undefined} aria-label="Navigation bar" onPointerDown={buttonHaptic} onContextMenu={event=>event.preventDefault()} ref={switchHaptics}>
      <button aria-label="Back" title="Back · hold for recent apps" onPointerDown={()=>{held=false;longPress=setTimeout(()=>{held=true;showRecents()},580)}} onPointerUp={()=>clearTimeout(longPress)} onPointerLeave={()=>clearTimeout(longPress)} onPointerCancel={()=>clearTimeout(longPress)} onClick={event=>{if(!held)back(event)}}><img class="navigation-bar-glyph" src="/native/navigation-back.svg" alt=""/><OldKey d="M12.4 26.87L26.56 12.71L31.44 12.71L19.48 24.79L40.6 24.79L40.6 28.94L19.48 28.94L31.44 41.03L26.56 41.03Z"/></button>
      <button aria-label="Start" title="Start" onClick={start}><img class="navigation-bar-glyph" src="/native/navigation-start.svg" alt=""/><OldKey d="M15.57 11.12q6.84 -3.54 13.67 0.85l-3.54 12.7q-6.84 -4.39 -13.67 -0.85zM31.5 13.19q6.84 4.39 13.67 0.85l-3.54 12.7q-6.84 3.54 -13.67 -0.85zM11.42 25.77q6.84 -3.54 13.67 0.85l-3.54 12.7q-6.84 -4.39 -13.67 -0.85zM27.35 27.84q6.84 4.39 13.67 0.85l-3.54 12.7q-6.84 3.54 -13.67 -0.85z"/></button>
      <button aria-label="Search" title="Bing search" onClick={()=>launch('search')}><img class="navigation-bar-glyph" src="/native/navigation-search.svg" alt=""/><OldKey d="M18.39 32.59A12.76 12.76 0 1 1 21.32 35.52L14.35 42.49L11.42 39.56ZM20.27 25.16A8.48 8.48 0 1 0 37.24 25.16A8.48 8.48 0 1 0 20.27 25.16Z"/></button>
    </nav>
  </main>;
}
// The phone's own shell buzzes when Back, Start or Search is pressed (SYSTEM\TOUCH\BUTTONS
// Vibrate/Duration, 0-200 ms). Each maker sets the length, so 30 ms is our choice. Browsers
// without vibration, and presses before the page's first activation, stay silent.
function buttonHaptic(event){
  if(event.target.closest('button')&&navigator.userActivation?.hasBeenActive)navigator.vibrate?.(30);
}
// iPhones lack navigator.vibrate, but Safari ticks when a finger toggles a native switch. A clear
// label over each button forwards the tap to a hidden one (technique: github.com/tijnjh/ios-haptics).
// The tick comes on release. The switch's own click must not reach the button a second time.
function switchHaptics(nav){
  if(navigator.vibrate||!('switch' in HTMLInputElement.prototype))return;
  for(const button of nav.children){
    button.style.position='relative';
    button.innerHTML+='<label aria-hidden="true" style="position:absolute;inset:0"><input type="checkbox" switch style="position:absolute;visibility:hidden">';
  }
  nav.addEventListener('click',event=>{if(event.target.type==='checkbox')event.stopPropagation()},true);
}
// Phone frames are for a desktop's spare room; phones never download them.
const roomy=matchMedia('(min-width:900px) and (hover:hover) and (pointer:fine)'),frames=()=>{if(roomy.matches)import('./phone-frame.js')};
roomy.onchange=frames;frames();
recoverLostTaps();
render(()=><App/>,document.getElementById('root'));

