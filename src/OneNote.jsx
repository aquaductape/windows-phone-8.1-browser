import {createSignal,onSettled,Show,untrack} from 'solid-js';
import {appCommand} from './Icon.jsx';
import {attachNativeScroll} from './native-scroll.js';
import {prefersReducedMotion} from './motion-math.js';
import './onenote.css';

// The en-us sample notebook (Unfiled Notes.one), measured against WVGA recordings
// 9e307d97, ca994172 and 7c98380a. One line per paragraph: #heading, +done, -to-do,
// @picture alt, and a leading ~ for a blank line before it.
const notes=[
 ['Welcome to OneNote',`Microsoft OneNote Mobile lets you take notes and make lists. Use it to capture ideas, update your shopping list, and check your to-do list.
#Capture
Quickly type a few words or include more things, such as pictures, audio, and check boxes.
@capture.svg A list, a voice recording and a picture
#Go
You can get to your notes from virtually anywhere, using your phone, a computer, or a web browser.
@sync.svg OneNote in the cloud, syncing with a phone, a computer and a tablet
Access your OneNote notes online at <u>onedrive.com</u>.
For more info about using OneNote Mobile on your phone, visit us online at <u>windowsphone.com</u>.`],
 ['Sample trip plan',`Flight number: XY 0011
Flight reservation: WQ234R
Hotel reservation: ABC12345
~Places to visit:
+Statue of Liberty
+Empire State Building
-Central Park
~@trip-map.jpg Map of Manhattan, New York`],
 ['Sample shopping list',`#Groceries
+Milk
+Bread
-Red apples
-Chocolate ice cream
+Tomato soup
~#Party supplies
-Paper plates and napkins
+Balloons
-Banner`]];
const html=([title,body])=>`<h2>${title}</h2>`+body.replace(/^(~?)(.)(.*)$/gm,(_,gap,k,s)=>{
 const c=gap&&' class=gap';
 return k=='#'?`<h3${c}>${s}</h3>`:k=='@'?`<img${c} src="/native/onenote/${s.replace(' ','" alt="')}">`:
  '+-'.includes(k)?`<label><input type=checkbox disabled${k=='+'?' checked':''}>${s}</label>`:`<p${c}>${k+s}</p>`;
});

export default function OneNote(props){
 const [note,setNote]=createSignal(-1),[more,setMore]=createSignal(false),[motion,setMotion]=createSignal('');
 const registerBack=untrack(()=>props.registerBack);
 let timer,scroller;
 // The list and a note swap with the shell's 250 ms turnstile out, then turnstile in.
 const open=i=>{
  const way=i<0?'backward':'forward',show=()=>{setNote(i);setMotion(way);scroller.scrollTop=0};
  setMore(false);clearTimeout(timer);
  if(prefersReducedMotion())show();else{setMotion(way+'-out');timer=setTimeout(show,250)}
 };
 onSettled(()=>{
  const detach=attachNativeScroll(scroller);
  registerBack?.(()=>more()?(setMore(false),true):note()>=0&&(open(-1),true));
  return()=>{detach();clearTimeout(timer);registerBack?.(null)};
 });
 return <section class="native-onenote">
  <div class={['onenote-list',note()<0?motion():'']} hidden={note()>=0}><p>ONENOTE</p><h1>Quick Notes</h1>{notes.map(([title],i)=><button onClick={()=>open(i)}>{title}</button>)}</div>
  <div class={['onenote-page',note()<0?'':motion()]} hidden={note()<0}><button class="onenote-crumb" onClick={()=>open(-1)}>QUICK NOTES</button>
   <div class="onenote-note" data-route-scroll tabindex="0" ref={scroller}><article data-note={note()} innerHTML={note()<0?'':html(notes[note()])}/></div></div>
  <footer class={['onenote-bar app-bar',{expanded:more()}]}><div class="app-bar-commands">{appCommand('plus','new')}{appCommand('search','search')}</div>
   <button class="ellipsis" aria-label="More options" aria-expanded={more()} onClick={()=>setMore(!more())}>•••</button>
   <Show when={more()}><div class="more-options"><button>select pages</button></div></Show></footer>
 </section>;
}
