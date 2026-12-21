import {createSignal,For,lazy,Show,onSettled} from 'solid-js';
import {appCommand} from './Icon.jsx';
import {attachControlContact} from './control-contact.js';
import {attachSettingsSwitches} from './settings-switch-gesture.js';
import {ringtones} from './phone-ringtones.js';
import {weekdays} from './demo-date.js';
import {prefersReducedMotion} from './motion-math.js';
import {createFieldKeyboard,FieldKeyboard,clearance} from './field-keyboard.jsx';
import './alarms.css';

export {playAlarmsEntry,playAlarmsExit,alarmsExitBlack} from './alarms-motion.js';

// The wheels are a shared deferred chunk (Calendar's date and time pickers use them too).
const TimeColumns=lazy(()=>import('./LoopingPicker.jsx').then(m=>({default:m.TimeColumns})));
const sounds=['vibrate only',...Array.from({length:6},(_,i)=>'alarm '+(i+1)),...ringtones];
const fresh=()=>({time:[7,0,0],days:[],sound:1,name:'Alarm',enabled:true});
const displayTime=([h,m,pm])=>h+':'+String(m).padStart(2,'0')+' '+(pm?'PM':'AM');
const repeatText=days=>days.length===7?'every day':days.length?days.map(i=>weekdays[i].slice(0,3)).join(', '):'only once';

export function localAlarms(){
  let initial;
  try{initial=JSON.parse(localStorage.getItem('phone.alarms'))}catch{}
  const [read,write]=createSignal(Array.isArray(initial)?initial:[]);
  return [read,update=>write(items=>{const next=update(items);try{localStorage.setItem('phone.alarms',JSON.stringify(next))}catch{}return next})];
}

export default function Alarms(props){
  const [view,setView]=createSignal('list'),[draft,setDraft]=createSignal(fresh()),[selected,setSelected]=createSignal(null);
  const [choice,setChoice]=createSignal([]),[more,setMore]=createSignal(false),[playing,setPlaying]=createSignal(-1);
  let root,motion,swaps,board;
  // The Name field's keyboard: the page above it pans up until the field clears it, as Calendar's editor does.
  const [pan,setPan]=createSignal(0);
  const kb=createFieldKeyboard({onOpen:el=>{if(board)setPan(p=>p+clearance(el,board))},onClose:()=>setPan(0)});
  const change=(key,value)=>setDraft(d=>({...d,[key]:value}));
  const stop=()=>setPlaying(-1);
  function preview(i){const was=playing();stop();if(!i){navigator.vibrate?.(300);return}if(i!==was)setPlaying(i)}
  function show(next){kb.close();stop();setMore(false);setView(next)}
  // list <-> edit: the old page and bar stay as ghosts while the new plane and bar move (see alarms-swap.js, loaded with the page).
  function swap(next){
    // The ghosts copy the page, so the keyboard closes and the page settles back first.
    if(kb.active()){kb.close();onSettled(()=>swap(next));return}
    const kind=view()==='list'&&next==='edit'?'rise':view()==='edit'&&next==='list'?'drop':null;
    if(!kind||!swaps||prefersReducedMotion()||!root?.isConnected){show(next);return}
    motion?.();const clear=swaps.alarmsGhosts(root,kind);show(next);
    onSettled(()=>{const play=motion=swaps.playAlarmsSwap(root,kind,{clear});play.finished.then(()=>{if(motion===play){motion=null;play()}})});
  }
  function edit(item){setSelected(item?.id);setDraft(item?{...item}:fresh());swap('edit')}
  function openPicker(key){setChoice(draft()[key]);show(key)}
  function back(){if(kb.active()){kb.close();return true}if(more()){setMore(false);return true}if(view()==='list')return false;swap(view()==='edit'?'list':'edit');return true}
  function save(){const d={...draft(),id:selected()??crypto.randomUUID()};props.update(items=>selected()?items.map(item=>item.id===selected()?d:item):[...items,d]);swap('list')}
  const pick=(key,label,value)=><label>{label}<button class="alarm-choice" aria-label={label} onClick={()=>openPicker(key)}>{value}</button></label>;
  const command=(icon,label,click,disabled)=>appCommand(icon,label,click,undefined,disabled);
  const unchanged=()=>selected()&&JSON.stringify(draft())===JSON.stringify(props.items.find(i=>i.id===selected()));
  const popup=()=>!['list','edit'].includes(view());
  onSettled(()=>{
    import('./alarms-swap.js').then(module=>{swaps=module});
    props.registerBack(back);const detach=attachControlContact(root,'.alarm-choice,.alarm-repeat,.alarm-sounds button,.app-command,.alarm-item-name'),switches=attachSettingsSwitches(root);
    const session=root.closest('.route-session'),observer=new MutationObserver(()=>{if(session.hidden)stop()});
    observer.observe(session,{attributes:true,attributeFilter:['hidden']});
    return()=>{motion?.();detach();switches();observer.disconnect();stop();props.registerBack(null)};
  });
  return <div class="native-alarms" data-view={view()} data-keyboard={kb.active()?'':undefined} style={{'--alarm-pan':pan()}} ref={el=>{root=el}}>
    <header class="native-settings-heading"><p>{({time:'TIME',days:'ALARM REPEATS ON',sound:'CHOOSE AN ITEM'})[view()]||'ALARMS'}</p>
      <Show when={!popup()}><h1>{view()==='list'?'all':selected()?'edit':'new'}</h1></Show></header>
    <Show when={view()==='list'}><div class="alarm-items"><Show when={props.items.length} fallback={<p>No saved alarms</p>}>
      <For each={props.items}>{a=><div><button class="alarm-item-name" onClick={()=>edit(a)}><strong>{displayTime(a.time)}</strong><span>{a.enabled?'On:  ':'Off:  '}{a.name}</span><small>{repeatText(a.days)}</small></button>
        <button class={['setting-switch',{'is-on':a.enabled}]} role="switch" aria-label={a.name} aria-checked={String(a.enabled)} onClick={()=>props.update(items=>items.map(v=>v.id===a.id?{...v,enabled:!v.enabled}:v))}><i/></button></div>}</For>
    </Show></div></Show>
    <Show when={view()==='edit'}><div class="alarm-form">{pick('time','Time',displayTime(draft().time))}{pick('days','Repeats',repeatText(draft().days))}{pick('sound','Sound',sounds[draft().sound])}
      <label>Name<input value={draft().name} {...kb.bind({mode:'plain'},e=>change('name',e.currentTarget.value))}/></label></div></Show>
    <Show when={view()==='time'}><TimeColumns time={choice()} change={setChoice} coast={420}/></Show>
    <Show when={view()==='days'}><div class="alarm-repeat-list">{weekdays.map((day,i)=><button class="alarm-repeat" role="checkbox" aria-checked={String(choice().includes(i))} onClick={()=>setChoice(v=>v.includes(i)?v.filter(x=>x!==i):[...v,i].sort())}><i>{choice().includes(i)&&'✓'}</i><span>{day}</span></button>)}</div></Show>
    <Show when={view()==='sound'}><div class="alarm-sounds">{sounds.map((s,i)=><><Show when={i===1}><p>Windows Phone</p></Show><div><button class="tone-preview" aria-label={'Preview '+s} aria-pressed={i?String(playing()===i):undefined} onClick={()=>preview(i)}>{i?(playing()===i?'■':'▶'):'≈'}</button><button class={{chosen:draft().sound===i}} onClick={()=>{change('sound',i);show('edit')}}>{s}</button></div></>)}</div></Show>
    <FieldKeyboard keyboard={kb} class="alarm-keyboard" ref={el=>{board=el}}/>
    <Show when={view()!=='sound'}><footer class={['app-bar',{expanded:more()}]}><div class="app-bar-commands">
      {view()==='list'?command('plus','add',()=>edit()):view()==='edit'?<>{command('save','save',save,unchanged())}<Show when={selected()}>{command('delete','delete',()=>{props.update(items=>items.filter(i=>i.id!==selected()));swap('list')})}</Show></>:<>{command('check','done',()=>{change(view(),choice());show('edit')})}{command('close','cancel',()=>show('edit'))}</>}
    </div><button class="ellipsis" aria-label="More options" aria-expanded={String(more())} onClick={()=>setMore(!more())}>•••</button></footer></Show>
  </div>;
}
