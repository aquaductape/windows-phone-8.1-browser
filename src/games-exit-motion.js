import {playNativeSequence} from './motion-player.js';
import {prefersReducedMotion} from './motion-math.js';
import {gamesBackTiming,gamesExitTracks} from './games-exit-data.js';
export {gamesBackTiming};

/** Native physical Back from Games: page turn, independent bar, fixed OS tray. */
export function playGamesExit(root=document,options={}){
 const games=root.matches?.('.native-games')?root:root.querySelector('.native-games');
 if(!games)return Object.assign(()=>{},{duration:0,finished:Promise.resolve()});
 const restore=[],background=document.createElement('div');
 const style=(element,changes)=>{if(element)for(const[key,value]of Object.entries(changes)){const before=element.style[key];restore.push(()=>{element.style[key]=before});element.style[key]=value}};
 const inert=games.inert,hidden=games.getAttribute('aria-hidden');games.inert=true;games.setAttribute('aria-hidden','true');
 restore.push(()=>{games.inert=inert;if(hidden===null)games.removeAttribute('aria-hidden');else games.setAttribute('aria-hidden',hidden)});
 style(games.closest('.page'),{background:'#000'});
 background.dataset.gamesExitBackground='';background.inert=true;background.setAttribute('aria-hidden','true');
 Object.assign(background.style,{position:'absolute',inset:'0',pointerEvents:'none',background:getComputedStyle(games).background});
 games.prepend(background);style(games,{background:'transparent'});
 style(games.querySelector('.games-tray'),{visibility:'hidden'});style(games.querySelector('.progress-dots'),{visibility:'hidden'});
 style(games.querySelector('footer'),{background:'rgb(0 0 0 / .7)'});
 // The OS tray replaces the app's Updating label; its signal/time remain fixed
 // while the background below them turns. Reuse the existing native tray DOM.
 const tray=document.querySelector('.ac-tray')?.cloneNode(true);
 if(tray){
  tray.dataset.gamesExitTray='';tray.inert=true;tray.setAttribute('aria-hidden','true');
  for(const child of [...tray.children])if(!child.matches('.ac-signal,.ac-battery,time'))child.remove();
  Object.assign(tray.style,{height:'6.666667cqw',background:'transparent',overflow:'hidden',pointerEvents:'none',zIndex:'5'});

  games.append(tray);
 }
 const selectors=name=>name==='page'?'.native-games>h1,.native-games>h2,.native-games>button,.native-games>img,.native-games>aside,[data-games-exit-background]':name==='bar'?'.native-games>footer':'[data-games-exit-tray]>.ac-battery';
 const playback=playNativeSequence([0,gamesBackTiming.reveal,gamesExitTracks,1000],selectors,{...options,root:games.parentElement});
 let done=false;
 const cancel=()=>{if(done)return;done=true;playback();restore.reverse().forEach(fn=>fn());background.remove();tray?.remove()};
 Object.assign(cancel,{duration:prefersReducedMotion()?0:playback.duration,finished:playback.finished,animations:playback.animations});
 return cancel;
}
