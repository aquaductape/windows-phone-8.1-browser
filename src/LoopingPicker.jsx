import {createSignal,For,onSettled,Show,untrack} from 'solid-js';
import {appCommand} from './Icon.jsx';
import {prefersReducedMotion} from './motion-math.js';
import {weekdays as days} from './demo-date.js';
import {ROW,dayAt,flickRows,monthAt,putDate,timeAt} from './looping-math.js';
import {trackMovement} from './release-velocity.js';
import './looping-picker.css';

/**
 * Native looping selectors: accent squares in a row, one column per field. Touching a column expands it into
 * outlined neighbours that follow the finger (the accent square gives way while it moves), keep going after a
 * flick (looping-math.js) and snap to a row. Mouse wheel and arrow keys step one row.
 *
 *   <DatePicker value={Date} title="CHOOSE DATE" onChange={Date=>} onCommit={Date=>} onCancel={()=>}/>
 *   <TimePicker value={[hour 1-12, minute 0-59, pm 0|1]} title? onChange onCommit onCancel/>
 *
 * Both are full pages with the check/cancel app bar ("done"/"cancel"); a host with its own bar passes `bar={false}`
 * and reads the draft from `onChange`. `title` is optional: with one (People's CHOOSE DATE) the columns sit below
 * a 64px heading, without it (Calendar) they fill the page and the accent squares rest at y=318.
 * DateColumns / TimeColumns are the bare wheels; Alarms uses TimeColumns with its own heading and bar.
 */
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
const pad=n=>String(n).padStart(2,'0');

/** `cols` are {name, at(n)->[text,sub?], has?(n), move(n)}; at/has/move read the host's signals. */
export function Wheels(props){
  const [active,setActive]=createSignal(-1),[offset,setOffset]=createSignal(0);
  let drag,frame,wheelTimer,wheelTime=-Infinity;
  const stop=()=>{cancelAnimationFrame(frame);clearTimeout(wheelTimer);frame=0};
  onSettled(()=>stop);
  const range=()=>{const reach=3+Math.min(10,Math.ceil(Math.abs(offset())));return Array.from({length:reach*2+1},(_,i)=>i-reach)};
  function settle(from){
    stop();
    if(prefersReducedMotion()||!from){setOffset(0);return}
    const start=performance.now(),length=240+140*Math.sqrt(Math.abs(from));
    const tick=now=>{const t=Math.min(1,(now-start)/length);setOffset(from*(1-t)**3);frame=t<1?requestAnimationFrame(tick):0};
    frame=requestAnimationFrame(tick);
  }
  function down(e,col){
    if(!e.isPrimary||e.button)return;
    const cell=e.target.closest('button');// a press anywhere in the column grabs it, gaps included
    stop();
    // Catching a moving column continues from where it was drawn.
    const grabbed=active()===col?offset():0;
    drag={id:e.pointerId,col,start:e.clientY,t:e.timeStamp,step:ROW*e.currentTarget.closest('.phone').clientWidth/480,chosen:cell?Number(cell.dataset.step):0,from:grabbed,samples:[],moved:false};
    trackMovement(drag.samples,e.clientY,e.timeStamp);
    e.currentTarget.setPointerCapture(e.pointerId);setActive(col);setOffset(grabbed);
  }
  function move(e){
    if(drag?.id!==e.pointerId)return;
    const dy=e.clientY-drag.start;if(Math.abs(dy)>drag.step*.05)drag.moved=true;
    trackMovement(drag.samples,e.clientY,e.timeStamp);setOffset(drag.from+dy/drag.step);
  }
  function release(e){
    if(drag?.id!==e.pointerId)return;
    const {col,step,chosen,samples,moved,from}=drag,dy=e.clientY-drag.start;drag=null;
    const column=props.cols[col];
    if(e.type==='pointercancel'){settle(offset());return}
    if(!moved){setOffset(from);if(chosen)column.move(chosen);else settle(from);return}
    // Native flicks keep going at the release speed for a while, then snap to a row (looping-math.js).
    const shown=from+dy/step;
    // Speed of the last 72ms of movement; a pause of up to 150ms before lifting does not cancel it (native ba0e47ba contact 23).
    const first=samples[0],last=samples.at(-1),speed=last.time>first.time&&e.timeStamp-last.time<=150?(last.x-first.x)/(last.time-first.time):0;
    let rows=flickRows(shown,speed,step,props.coast);
    while(rows&&column.has&&!column.has(rows))rows+=rows>0?-1:1;
    column.move(rows);setOffset(shown+rows);settle(shown+rows);
  }
  const step=(col,n)=>{stop();setActive(col);setOffset(0);if(props.cols[col].has?.(n)??true)props.cols[col].move(n)};
  function wheel(e,col){
    if(e.ctrlKey||e.metaKey||!e.deltaY||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
    e.preventDefault();e.stopPropagation();
    const now=e.timeStamp||performance.now(),gap=now-wheelTime>120;wheelTime=now;
    if(e.deltaMode!==0||(gap&&Math.abs(e.deltaY)>=90)){step(col,Math.sign(e.deltaY));return}
    stop();
    const column=props.cols[col],rowPx=ROW*e.currentTarget.closest('.phone').clientWidth/480;
    let next=(active()===col?offset():0)-e.deltaY/rowPx;
    while(next<=-.5&&(column.has?.(1)??true)){column.move(1);next+=1}
    while(next>=.5&&(column.has?.(-1)??true)){column.move(-1);next-=1}
    if(next<0&&!(column.has?.(1)??true))next=Math.max(-.35,next*.5);
    if(next>0&&!(column.has?.(-1)??true))next=Math.min(.35,next*.5);
    setActive(col);setOffset(next);
    wheelTimer=setTimeout(()=>settle(offset()),90);
  }
  return <div class="looping-columns" data-native-scroll="">{props.cols.map((column,col)=>
    <div onPointerDown={e=>down(e,col)} onMouseDown={e=>e.preventDefault()} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
      onWheel={e=>wheel(e,col)}>
      <For each={range()}>{n=>{
        const cell=()=>column.at(n);
        return <button hidden={!!n&&!(active()===col&&(column.has?.(n)??true))} data-step={n} aria-label={n?undefined:column.name} class={{current:!n&&!(active()===col&&offset())}} style={{'--row':n+(active()===col?offset():0)}}
          onClick={e=>{if(e.detail===0){if(n)step(col,n);else setActive(col)}}}
          onKeyDown={e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();step(col,e.key==='ArrowDown'?1:-1)}}}>
          <strong>{cell()[0]}</strong><Show when={cell()[1]}><small>{cell()[1]}</small></Show></button>}}</For>
    </div>)}</div>;
}

/** The hour/minute/period columns on their own (Alarms supplies its own heading and bar). */
export function TimeColumns(props){
  const at=(col,n)=>timeAt(props.time,col,n);
  const set=(col,n)=>props.change(props.time.map((v,i)=>i===col?(col===2?Math.max(0,Math.min(1,v+n)):at(col,n)):v));
  return <Wheels coast={props.coast} cols={[
    {name:'Hour',at:n=>[String(at(0,n))],move:n=>set(0,n)},
    {name:'Minute',at:n=>[pad(at(1,n))],move:n=>set(1,n)},
    {name:'Period',at:n=>[props.time[2]+n?'PM':'AM'],has:n=>props.time[2]+n>=0&&props.time[2]+n<=1,move:n=>set(2,n)}]}/>;
}

/** Date columns: month | day with weekday | year. Days loop within the month. */
export function DateColumns(props){
  const [y,m,d]=[()=>props.date.getFullYear(),()=>props.date.getMonth(),()=>props.date.getDate()];
  const put=(year,month,day)=>props.change(putDate(year,month,day));
  return <Wheels cols={[
    {name:'Month',at:n=>[pad(monthAt(m(),n)+1),months[monthAt(m(),n)]],move:n=>put(y(),monthAt(m(),n),d())},
    {name:'Day',at:n=>[pad(dayAt(y(),m(),d(),n)),days[new Date(y(),m(),dayAt(y(),m(),d(),n)).getDay()]],move:n=>put(y(),m(),dayAt(y(),m(),d(),n))},
    {name:'Year',at:n=>[String(y()+n),' '],has:n=>y()+n>=1601,move:n=>put(y()+n,m(),d())}]}/>;
}

function Page(props){
  const [more,setMore]=createSignal(false);
  return <section class="looping-picker" data-native-scroll="" data-titled={props.title?'':undefined} aria-label={props.title||props.label}>
    <Show when={props.title}><header><p>{props.title}</p></header></Show>
    {props.children}
    <Show when={props.bar!==false}><footer class={['app-bar',{expanded:more()}]}><div class="app-bar-commands">
      {appCommand('check','done',props.onCommit)}{appCommand('close','cancel',props.onCancel)}
    </div><button class="ellipsis" aria-label="More options" aria-expanded={String(more())} onClick={()=>setMore(!more())}>•••</button></footer></Show>
  </section>;
}

export function DatePicker(props){
  const [draft,setDraft]=createSignal(untrack(()=>new Date(props.value||Date.now())));
  const change=date=>{setDraft(date);props.onChange?.(date)};
  return <Page {...props} label="Choose date" onCommit={()=>props.onCommit?.(draft())}><DateColumns date={draft()} change={change}/></Page>;
}

export function TimePicker(props){
  const [draft,setDraft]=createSignal(untrack(()=>[...(props.value||[12,0,0])]));
  const change=time=>{setDraft(time);props.onChange?.(time)};
  return <Page {...props} label="Choose time" onCommit={()=>props.onCommit?.(draft())}><TimeColumns time={draft()} change={change}/></Page>;
}

export default DatePicker;
