import {playNativeSequence} from './motion-player.js';
import {themeResumeTiming,themeResumeTracks} from './theme-resume-data.js';
export {themeResumeTiming};

// A global page turn, unlike a Start tile launch or returning column list.
// `scrolled` names the observed later profile, not an inferred OS timeout.
export function playThemeResume(kind,root=document,options={}){
 if(kind==='entry'&&options.scrolled)return Object.assign(()=>{},{duration:0,finished:Promise.resolve()});
 const exit=kind==='exit',duration=exit?(options.scrolled?themeResumeTiming.scrolledCut:themeResumeTiming.cut):themeResumeTiming.entry;
 return playNativeSequence([0,duration,{page:themeResumeTracks[kind]},1000],()=>exit?'.home-session':'.native-settings',{...options,root});
}
