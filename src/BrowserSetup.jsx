import {createSignal,onSettled,Show} from 'solid-js';
import {attachControlContact} from './control-contact.js';
import './browser-setup.css';

// These preferences affect only the simulated browser.
const savings=['off','standard','high','automatic'];
const savingsHelp=["We'll download full web pages.","We'll slightly compress pictures on web pages.","We'll heavily compress pictures, block some ads, and only download parts of web pages.","We'll pick the best setting based on the info you entered about your data limit."];
const options=['Send browsing history to improve and (where available) personalize services','Use SmartScreen Filter to help protect against unsafe websites','Send a Do Not Track request to websites you visit'];
const key='wp81.browser.preferences';
function configured(){try{const value=JSON.parse(localStorage.getItem(key));return savings.includes(value?.savings)&&Array.isArray(value.checks)&&value.checks.length===3&&value.checks.every(b=>typeof b==='boolean')}catch{return false}}
const [browserConfigured,configureBrowser]=createSignal(configured());
export {browserConfigured};
export default function BrowserSetup(props){
 let root,body;
 const [custom,setCustom]=createSignal(false),[picker,setPicker]=createSignal(false),[choice,setChoice]=createSignal('automatic'),[checks,setChecks]=createSignal([true,true,true]);
 function finish(){
  const values=custom()?{savings:choice(),checks:checks()}:{savings:'automatic',checks:options.map(()=>true)};
  try{localStorage.setItem(key,JSON.stringify(values))}catch{}
  configureBrowser(true);
 }
 function changePage(next){setCustom(next);setPicker(false);body?.scrollTo(0,0);if(next){setChoice('automatic');setChecks([true,true,true])}}
 onSettled(()=>{
  const detach=attachControlContact(root,'button');
  props.registerBack(()=>{if(custom()){changePage(false);return true}return !browserConfigured()});
  return ()=>{detach();props.registerBack(null)};
 });
 return <div class="ie-setup" ref={el=>{root=el}}><div class="ie-setup-body" ref={el=>{body=el}}>
 <Show when={custom()} fallback={<><h1>Use recommended Internet Explorer settings?</h1>
 <p>This will reduce data use by sending URLs to the Data Sense service. It will also send browsing history to Microsoft to improve and (where available) personalize services, use SmartScreen Filter to help protect against unsafe websites, and send a Do Not Track request to websites you visit.</p></>}>
 <h1>CUSTOM SETTINGS</h1><div class="ie-checks">{options.map((label,i)=><button role="checkbox" aria-checked={String(checks()[i])} onClick={()=>setChecks(v=>v.map((b,j)=>i===j?!b:b))}><i/>{label}</button>)}</div>
 <label>Data Sense savings</label><div class={['ie-savings',{expanded:picker()}]}>
 <Show when={picker()} fallback={<button aria-label="Data Sense savings" onClick={()=>setPicker(true)}>{choice()}</button>}>{savings.map(value=><button aria-pressed={String(choice()===value)} onClick={()=>{setChoice(value);setPicker(false)}}>{value}</button>)}</Show></div>
 <small>{savingsHelp[savings.indexOf(choice())]}</small><Show when={savings.indexOf(choice())>=2}><small class="ie-override"><svg viewBox="0 0 25 24" aria-hidden="true"><path fill="#909090" d="M5 10h4v10H5zm5-5h4v15h-4zm5-5h4v14l-3 2v4h-1z"/><path fill="white" d="M0 14h4v6H0zm17 2 4-2 3 2v4l-3 4-4-4z"/></svg>Tap Override to load all content.</small></Show>
 </Show>
 <a href="https://support.microsoft.com/internet-explorer" target="_blank" rel="noreferrer">Learn more</a>
 <Show when={!custom()}><p>You can turn these features off at any time.</p></Show>
 <a href="https://privacy.microsoft.com/privacystatement" target="_blank" rel="noreferrer">Privacy Statement</a></div>
 <div class="ie-setup-actions"><button onClick={finish}>{custom()?'done':'recommended'}</button><button onClick={()=>changePage(!custom())}>{custom()?'cancel':'custom'}</button></div></div>;
}
