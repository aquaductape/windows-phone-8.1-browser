import {createSignal,Match,onSettled,Switch} from 'solid-js';
import {attachWheelSwipe} from './trackpad.js';
import './utilities.css';
const calculatorKeys=['C','MC','MR','M+','⌫','±','%','÷','7','8','9','×','4','5','6','−','1','2','3','+','0','.','='];
// Original 48 × 48 CALC.*.REST.PNG resource order in calculator-keys.svg.
const keySymbols=['C','MC','MR','M+','⌫','±','%','÷','×','−','+','='];
export default function Utilities(props){
 let root;
 const [value,setValue]=createSignal('0'),[saved,setSaved]=createSignal(0),[operator,setOperator]=createSignal(''),[fresh,setFresh]=createSignal(true),[saving,setSaving]=createSignal(false),[memory,setMemory]=createSignal(null),[settings,setSettings]=createSignal(false);
 onSettled(()=>attachWheelSwipe(root,{disabled:()=>props.name!=='battery',onEnd(t,v,d){if(d)setSettings(s=>!s)}}));
 const calculate=(a,b,op)=>op==='+'?a+b:op==='−'?a-b:op==='×'?a*b:b===0?NaN:a/b;
 function key(k){
  if(k==='C'){setValue('0');setSaved(0);setOperator('');setFresh(true);return}
  if(k==='MC'){setMemory(null);return}
  if(k==='MR'){setValue(String(memory()??0));setFresh(true);return}
  if(k==='M+'){setMemory(n=>(n??0)+Number(value()));setFresh(true);return}
  if(k==='%'){setValue(v=>String(Number(v)/100));return}
  if(k==='⌫'){setValue(v=>v.length>1?v.slice(0,-1):'0');return}
  if(k==='±'){setValue(v=>String(-Number(v)));return}
  if(['+','−','×','÷','='].includes(k)){
   const result=operator()&&!fresh()?calculate(saved(),Number(value()),operator()):Number(value());
   setValue(Number.isFinite(result)?String(Number(result.toPrecision(12))):'Error');setSaved(result);setOperator(k==='='?'':k);setFresh(true);return;
  }
  if(k==='.') {if(fresh()){setValue('0.');setFresh(false)}else if(!value().includes('.'))setValue(v=>v+'.');return}
  setValue(v=>fresh()||v==='0'||v==='Error'?k:(v+k).slice(0,16));setFresh(false);
 }
 return <section class={['utility-page',`utility-${props.name}`]} ref={el=>{root=el}}>
 <Switch>
  <Match when={props.name==='calculator'}>
   <div class="calculator-registers"><span aria-label="Memory stored">{memory()!==null?'M':''}</span><span aria-label="Pending calculation">{operator()?saved()+' '+operator():''}</span></div>
   <output class="calculator-display" aria-label="Result">{value()}</output>
   <div class="calculator-keys">{calculatorKeys.map((k,i)=>{
    const symbol=keySymbols.indexOf(k);
    return <button aria-label={k} class={{'calculator-memory':i<4,'calculator-operation':i>=4&&symbol>=0,'calculator-zero':k==='0','calculator-equals':k==='='}} onClick={()=>key(k)}>
     {symbol<0?<span class="calculator-digit">{k}</span>:<span class="calculator-symbol" aria-hidden="true" style={{'--key-row':symbol}}/>}
    </button>;
   })}</div>
  </Match>
  <Match when={props.name==='battery'}><header><p>BATTERY SAVER</p><div class="battery-pivots"><button class={{selected:!settings()}} onClick={()=>setSettings(false)}>usage</button><button class={{selected:settings()}} onClick={()=>setSettings(true)}>settings</button></div></header><Switch><Match when={!settings()}><p class="battery-empty">No recent usage.</p><button class="battery-show-all" onClick={()=>props.onNotice?.({title:'Battery Saver',body:'No recent usage.'})}>show all apps</button></Match><Match when={true}><p class="utility-section">Battery Saver</p><button class={['toggle',{on:saving()}]} aria-label="Battery Saver" aria-pressed={saving()?'true':'false'} onClick={()=>setSaving(!saving())}><i/></button><p>{saving()?'on':'off'}</p></Match></Switch></Match>
  <Match when={props.name==='storage'}><header><p>STORAGE SENSE</p><h1>storage</h1></header><p class="utility-large">phone</p><div class="storage-level"><i/></div><p>3.4 GB used · 4.6 GB free</p><p class="utility-section">SD card</p><p>No SD card found</p></Match>
  <Match when={props.name==='datasense'}><header><p>DATA SENSE</p><h1>overview</h1></header><p class="utility-large">0 MB</p><p>data used this month</p><p class="utility-section">limit</p><p>not set</p></Match>
  <Match when={true}><header><p>{props.label?.toUpperCase()}</p><h1>{props.label?.toLowerCase()}</h1></header><p class="utility-empty">{props.name==='downloads'?'No downloads':props.name==='video'?'No videos':props.name==='radio'?'Plug in your headphones to listen to FM radio.':'No items'}</p></Match>
 </Switch></section>
}
