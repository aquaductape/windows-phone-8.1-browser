import {createEffect,createSignal,For,onSettled,Show} from 'solid-js';
import {render} from '@solidjs/web';
import {accent,accents,background,flyingFlag,navigationBar,navigationBars,setAccent,setBackground,setNavigationBar} from './phone-preferences.js';
import {browserUi,desktop,toggleBrowserUi} from './favicon.js';
import {choice,choose,glasses,glassOf,models,paints,placeOf,places,show as syncFrame,syncClose} from './phone-frame.js';
import Hardware from './hardware.jsx';
import './desktop-menu.css';
export {choose};

let host;
const Swatch=props=><i class="desk-swatch" style={{background:props.color}}/>;
const Flag=()=><svg class="desk-icon" viewBox="0 0 53 53" fill="#fff"><path d={flyingFlag}/></svg>;
const Angled=()=><img class="desk-icon" src="/native/navigation-start.svg" alt=""/>;

/** One picker for every setting. Its list floats over the menu; `options` are {value,name,mark,off}. */
function Dropdown(props){
 const id='desk-'+props.label.replaceAll(' ','-'),[open,setOpen]=createSignal(false),[active,setActive]=createSignal(0);
 let list,button,scroller,typed='',typedAt=0;
 const options=()=>props.options,index=()=>Math.max(0,options().findIndex(option=>option.value===props.value)),current=()=>options()[index()];
 const reveal=at=>{setActive(at);requestAnimationFrame(()=>list?.children[at]?.scrollIntoView({block:'nearest'}))};
 const away=event=>{if(!button?.contains(event.target)&&!list?.contains(event.target))close()};
 const stop=()=>{scroller?.removeEventListener('scroll',place);removeEventListener('resize',place);removeEventListener('pointerdown',away,true);removeEventListener('keydown',key,true);scroller=null};
 const close=()=>{stop();setOpen(false)};
 onSettled(()=>stop);
 // In the top layer, so the menu's own scrolling can't cut it off: below the field, or above when there is more room.
 function place(){
  if(!list?.isConnected){stop();return}
  const field=button.getBoundingClientRect(),below=innerHeight-field.bottom-8,above=field.top-8,wanted=Math.min(324,list.scrollHeight+4),up=wanted>below&&above>below;
  const height=Math.min(wanted,up?above:below);
  Object.assign(list.style,{left:field.left+'px',width:field.width+'px',height:height+'px',top:(up?field.top-height+2:field.bottom-2)+'px'});
 }
 const show=()=>{
  setOpen(true);addEventListener('keydown',key,true);
  requestAnimationFrame(()=>{if(!list?.isConnected)return;list.showPopover?.();place();scroller=host;scroller?.addEventListener('scroll',place);addEventListener('resize',place);addEventListener('pointerdown',away,true)});
  reveal(index());
 };
 const pick=option=>{if(option.off)return;close();if(option.value!==props.value)props.onPick(option.value)};
 // The next choice in a direction that this phone can use; past either end, stay.
 const step=(from,by)=>{for(let at=from+by;at>=0&&at<options().length;at+=by)if(!options()[at].off)return at;return from};
 function key(event){
  const name=event.key;
  if(name==='Tab')return close();
  if(event.ctrlKey||event.metaKey||event.altKey&&!name.startsWith('Arrow'))return;
  if(!open()){if(['ArrowDown','ArrowUp','Enter',' '].includes(name))show();else return}
  else if(name==='Escape')close();
  else if(name==='Enter'||name===' ')pick(options()[active()]);
  else if(name==='ArrowDown')reveal(step(active(),1));
  else if(name==='ArrowUp')reveal(step(active(),-1));
  else if(name==='Home')reveal(step(-1,1));
  else if(name==='End')reveal(step(options().length,-1));
  else if(name.length===1){
   typed=event.timeStamp-typedAt<700?typed+name.toLowerCase():name.toLowerCase();typedAt=event.timeStamp;
   const at=options().findIndex(option=>!option.off&&option.name.toLowerCase().startsWith(typed));if(at>=0)reveal(at);
  }else return;
  event.preventDefault();event.stopPropagation();
 }
 return <div class="desk-field">
  <span id={id}>{props.label}</span>
  <button type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open()?'true':'false'} aria-controls={id+'-list'} aria-labelledby={`${id} ${id}-value`} aria-activedescendant={open()?`${id}-${active()}`:undefined}
   disabled={props.disabled} ref={el=>{button=el}} onClick={()=>open()?close():show()} onKeyDown={key} onBlur={close}>
   {current().mark}<span id={id+'-value'}>{current().name}</span>
  </button>
  <Show when={open()}><ul popover="manual" id={id+'-list'} role="listbox" aria-labelledby={id} ref={el=>{list=el}} onPointerDown={event=>event.preventDefault()}>
   <For each={options()}>{(option,at)=><li id={`${id}-${at()}`} role="option" aria-selected={option.value===props.value?'true':'false'} aria-disabled={option.off?'true':undefined} data-active={active()===at()?'':undefined}
    onPointerMove={()=>{if(!option.off)setActive(at())}} onClick={()=>pick(option)}>{option.mark}<span>{option.name}</span></li>}</For>
  </ul></Show>
 </div>;
}

function DesktopMenu(){
 const model=()=>models[choice().model],own=()=>!!model()?.old,old=()=>own()?!choice().angled:!!browserUi().oldKeys;
 return <>
  <Dropdown label="phone model" value={choice().model} onPick={value=>choose({model:value})} options={[{value:'',name:'screen only'},...Object.keys(models).map(name=>({value:name,name:'Lumia '+name}))]}/>
  <Show when={model()}>
   <Dropdown label="body paint" value={choice().paint} onPick={value=>choose({paint:value})} options={Object.entries(paints).map(([name,color])=>({value:name,name:name.replace(' color',''),mark:<Swatch color={color}/>}))}/>
   <Dropdown label="navigation buttons" value={choice().keys} onPick={value=>choose({keys:value})} options={Object.entries(places).map(([value,name])=>({value,name}))}/>
   <Show when={placeOf(choice())==='glass'}><Dropdown label="glass texture" value={glassOf(choice())} onPick={value=>choose({glass:value})} options={Object.entries(glasses).map(([value,name])=>({value,name}))}/></Show>
  </Show>
  {/* The Lumia 800 has the flag printed on it, so it starts there and keeps its own answer. */}
  <Dropdown label="navigation icons" value={old()} onPick={value=>own()?choose({angled:!value}):toggleBrowserUi('oldKeys')} options={[{value:false,name:'angled window',mark:<Angled/>},{value:true,name:'flying flag',mark:<Flag/>}]}/>
  {/* Buttons printed on the glass have no bar to colour. */}
  <Dropdown label="navigation bar" disabled={!!model()&&placeOf(choice())==='glass'} value={navigationBar()} onPick={setNavigationBar} options={navigationBars.map((name,value)=>({value,name:name.replace(' color','')}))}/>
  <Dropdown label="background" value={background()} onPick={setBackground} options={['dark','light'].map(name=>({value:name,name,mark:<Swatch color={name==='dark'?'#000':'#fff'}/>}))}/>
  <Dropdown label="accent color" value={accent()} onPick={setAccent} options={accents.map(([name,color])=>({value:color,name,mark:<Swatch color={color}/>}))}/>
 </>;
}

function Chrome(){
 const [menuOpen,setMenuOpen]=createSignal(false);
 createEffect(()=>accent(),syncClose);
 createEffect(()=>[desktop(),!!browserUi().frame],([wide,on])=>{if(wide||!on)setMenuOpen(false);syncFrame(wide||on)});
 onSettled(()=>{const esc=e=>{if(e.key==='Escape'&&menuOpen()&&!desktop())setMenuOpen(false)};addEventListener('keydown',esc);return()=>removeEventListener('keydown',esc)});
 return <>
  <Show when={!desktop()&&browserUi().frame}>
   <button type="button" class="desk-toggle" aria-label="Phone settings" aria-expanded={String(menuOpen())} aria-controls="desk-menu" onClick={()=>setMenuOpen(o=>!o)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={menuOpen()?'M6 6l12 12M18 6L6 18':'M4 6h16M4 12h16M4 18h16'}/></svg>
   </button>
   <Show when={menuOpen()}><div class="desk-scrim" onClick={()=>setMenuOpen(false)}/></Show>
  </Show>
  <Show when={desktop()||menuOpen()}>
   <section id="desk-menu" class="desk-menu" data-mobile={!desktop()?'':undefined} aria-label={desktop()?'Desktop settings':'Phone settings'} ref={el=>{host=el}}><DesktopMenu/></section>
  </Show>
  <Hardware/>
 </>;
}
const root=document.createElement('div');root.style.display='contents';
document.body.append(root);render(()=><Chrome/>,root);
