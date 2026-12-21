import {createMemo,createSignal,For,onSettled,Show,untrack} from 'solid-js';
import Keyboard from './Keyboard.jsx';
import Icon from './Icon.jsx';
import {attachSpring} from './spring.js';
import {createNativeScale} from './native-scale.js';
import {today,weekdays} from './demo-date.js';
import {inspectedFrame} from './dev-inspection.js';
import {monthGridDates,monthState,mixMonthState,monthLayout,monthProgress,monthDuration,monthSlide,monthDrill,drillSample} from './calendar-grid.js';
import {dayScrollTop,dayOpening,hourHeight} from './calendar-day.js';
import {editorOpen,editorClose,monthDetails,timeline} from './calendar-editor.js';
import {weekGridPose,weekTransitionPose,weekDuration,frameMs,rowSlide,commandsLeave,detailsDelay,detailsRise,detailsDrop} from './calendar-week.js';
import {interpolateSample,prefersReducedMotion as reduced,sample} from './motion-math.js';
import {trackMovement,releaseVelocity} from './release-velocity.js';
import {attachWheelSwipe} from './trackpad.js';
import {installCalendarBarInput} from './calendar-bar-input.js';
import {attachControlContact} from './control-contact.js';
import {DatePicker,TimePicker} from './LoopingPicker.jsx';
import {EventForm,ChooseItem,Attendees,EventDetails,DayEvents} from './CalendarEvent.jsx';
import {blankEvent,clockText,countText,dateOf,dayKey as key,deleteEvent,durations,events,eventsOn,lengthOf,months,occurrences,reminderOf,reminders,saveEvent,withDate,startMinutes,minutesOf} from './calendar-events.js';
import motion,{pivotInspection} from './calendar-motion-data.js';
import './calendar.css';

const firstMonday=new Date(today.getFullYear(),today.getMonth(),today.getDate()-((today.getDay()+6)%7));
const add=(date,days)=>new Date(date.getFullYear(),date.getMonth(),date.getDate()+days);
const weekDate=offset=>add(firstMonday,offset*7);
const monday=date=>add(date,-((date.getDay()+6)%7));
const weekIndex=date=>Math.round((monday(date)-firstMonday)/604800000);
const monthCells=(year,month)=>{const first=new Date(year,month,1);return Array.from({length:42},(_,i)=>add(first,i-first.getDay()))};
// Pressed event rows tilt like other WP controls: native recordings push the left edge in ~7px for a press near x90.
const rowTilt=1.4;
// Day pivot (native 1:09 AM Sat Dec 12): "today tomorrow m..." under SATURDAY, DECEMBER 12, 2026; other days are the weekday name under DECEMBER 14, 2026.
// "yesterday" and the weekday in the header for tomorrow/yesterday are not recorded yet.
const relativeDay=date=>({[-1]:'yesterday',0:'today',1:'tomorrow'})[Math.round((Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())-Date.UTC(today.getFullYear(),today.getMonth(),today.getDate()))/864e5)];
const dayName=date=>relativeDay(date)||weekdays[date.getDay()].toLowerCase();
const nativeHour=hour=>`${hour%12||12} ${hour<12?'AM':'PM'}`;

function MiniMonth(props){
  const days=createMemo(()=>monthCells(props.year,props.month));
  return <div class={['calendar-mini-month',{'calendar-mini-week':props.weekStart}]}>
    <button class="calendar-mini-caption" onClick={()=>props.onMonth?.()}>{months[props.month]}<Show when={props.captionYear}> {props.year}</Show></button>
    <div class="calendar-mini-days">{days().map(date=><button class={{outside:date.getMonth()!==props.month,current:key(date)===key(today),highlighted:props.weekStart&&date>=props.weekStart&&date<add(props.weekStart,7)}} onClick={()=>props.onSelect?.(date)}>{date.getDate()}</button>)}</div>
  </div>;
}

/** Native Calendar: week/day/month/year, expanding days, and the event editor. */
export default function Calendar(props){
  const config=untrack(()=>({enter:props.enter,registerBack:props.registerBack,registerLaunch:props.registerLaunch,onNotice:props.onNotice}));
  const inspected=import.meta.env.DEV?inspectedFrame(view=>view.startsWith('calendar')):undefined,frame=import.meta.env.DEV&&Number.isFinite(inspected)?inspected:null;
  const initial=frame===null?{view:'week',week:0,day:today}:
    frame>=885&&frame<=1010?{view:'week',week:0,editor:true,expanded:2}:
    frame>=775?{view:'week',week:0,expanded:2}:
    frame>=733?{view:'week',week:0}:
    frame>=637?{view:'year',week:0,menu:frame>=678&&frame<733}:
    frame>=439?{view:'day',week:3,day:new Date(2026,11,28),menu:frame>=591&&frame<637}:
    frame>=296?{view:'week',week:3,menu:frame>=371&&frame<436}:
    frame>=182?{view:'week',week:2}:
    frame>=132?{view:'week',week:1}:{view:'week',week:0};
  const [view,setView]=createSignal(initial.view),[week,setWeek]=createSignal(initial.week),[day,setDay]=createSignal(initial.day||today),[year,setYear]=createSignal(today.getFullYear()),[month,setMonth]=createSignal(today.getMonth()),[monthSelected,setMonthSelected]=createSignal(-1),[monthTrail,setMonthTrail]=createSignal([]),[monthOld,setMonthOld]=createSignal(-1),[monthDim,setMonthDim]=createSignal(false);
  const [menu,setMenu]=createSignal(!!initial.menu),[more,setMore]=createSignal(false),[expanded,setExpanded]=createSignal(initial.expanded??-1),[editor,setEditor]=createSignal(!!initial.editor),[barEditor,setBarEditor]=createSignal(!!initial.editor),[editorClosing,setEditorClosing]=createSignal(false),[editorReady,setEditorReady]=createSignal(!!initial.editor&&(frame===null||frame>=890));
  const [weekPanels,setWeekPanels]=createSignal(initial.expanded!==undefined?[initial.expanded]:[]);
  const [draft,setDraft]=createSignal(blankEvent(today)),[details,setDetails]=createSignal(false),[picker,setPicker]=createSignal(null),[shown,setShown]=createSignal(null),[detailsBar,setDetailsBar]=createSignal(false),[page,setPage]=createSignal(null),[quick,setQuick]=createSignal(null),[panned,setPanned]=createSignal(0);
  const shownEvent=createMemo(()=>events().find(e=>e.id===shown())),pageEvent=createMemo(()=>events().find(e=>e.id===page()));
  // Native week cells: a collapsed week lists each day's subjects in the accent colour; as soon as a day opens (seq 239b26b1 frame 166) they read "n events" (and flip back when it closes).
  const count=date=>{const items=eventsOn(events(),date);return items.length?expanded()<0?<small class="calendar-week-subjects">{items.map(event=><span>{event.allDay?null:<time>{clockText(event.time)}</time>}{event.subject}</span>)}</small>:<small>{countText(items.length)}</small>:null};
  const [keyboard,setKeyboard]=createSignal(false),[caret,setCaret]=createSignal(0),[fieldValue,setFieldValue]=createSignal('');
  const weekStart=createMemo(()=>weekDate(week()));
  const weekDays=createMemo(()=>Array.from({length:7},(_,i)=>add(weekStart(),i)));
  const monthDates=createMemo(()=>monthGridDates(year(),month()));
  const monthWeeks=createMemo(()=>Array.from({length:monthDates().length/7},(_,i)=>monthDates().slice(i*7,i*7+7)));
  const titleItems=createMemo(()=>view()==='week'?[week()-1,week(),week()+1].map(n=>n===0?'this week':n===1?'next week':`${months[weekDate(n).getMonth()].toLowerCase()} ${weekDate(n).getDate()}`):view()==='day'?[-1,0,1,2].map(n=>dayName(add(day(),n))):view()==='year'?[year()-1,year(),year()+1,year()+2,year()+3].map(String):[-1,0,1].map(n=>months[new Date(year(),month()+n,1).getMonth()].toLowerCase()));
  const label=createMemo(()=>{
    if(view()==='year')return 'YEAR';
    if(view()==='month')return String(year());
    if(view()==='day')return `${relativeDay(day())?`${weekdays[day().getDay()]}, `:''}${months[day().getMonth()]} ${day().getDate()}, ${day().getFullYear()}`.toUpperCase();
    const first=view()==='week'?weekStart():new Date(year(),month(),1),last=view()==='week'?add(first,6):first;
    const text=`${months[first.getMonth()]} ${first.getFullYear()}`;
    const from=first.getFullYear()===last.getFullYear()?months[first.getMonth()]:text;
    return (first.getMonth()===last.getMonth()?text:`${from} - ${months[last.getMonth()]} ${last.getFullYear()}`).toUpperCase();
  });
  let root,projection,heading,body,bar,commands,form,dayScroller,activeField,monthDays,monthEvents,monthRetiring,monthCurrent;
  let timer,barTimer,retiring,menuPanel,gesture,changingView=false,dragOffset=0,dragHeading=0,suppressUntil=0,expansion=initial.expanded!==undefined?1:0,expandingIndex=initial.expanded??-1,weekCurrent,weekGeneration=0,detachSpring=()=>{},weekList=initial.expanded!==undefined?[initial.expanded]:[],detailsStage=0,detailsTimer,detailsSwap,detailsPage,pressedRow;
  const cells=[],weekEvents=[],monthRows=[], frames={}, animations=new Map();
  const scale=createNativeScale(()=>root);
  // Day opens four hours above the current time; the inspected recording frames sit at its 5:03 PM clock (frames >=535 are scrolled on to 4 PM).
  const dayStart=()=>frame===null?dayScrollTop():frame>=535?16*hourHeight+4:dayScrollTop(new Date(2026,11,9,17,3));
  function stop(track){cancelAnimationFrame(frames[track]);delete frames[track]}
  // Solid 2 hides a write from reads until the batch flushes. Painting code runs between the two,
  // so it reads this synchronous mirror of the panel list instead of the signal.
  function setPanels(next){weekList=typeof next==='function'?next(weekList):next;setWeekPanels(weekList)}
  function animate(track,length,paint,done,startedAt=performance.now()){
    stop(track);
    if(reduced()){paint(length);done?.();return}
    const start=startedAt;paint(Math.max(0,Math.min(length,(performance.now()-start)*.03)));
    const tick=now=>{const t=Math.max(0,Math.min(length,(now-start)*.03));paint(t);if(t<length)frames[track]=requestAnimationFrame(tick);else{delete frames[track];done?.()}};
    frames[track]=requestAnimationFrame(tick);
  }
  function stopKeyframes(element){animations.get(element)?.cancel();animations.delete(element)}
  function runKeyframes(element,keyframes,duration){
    stopKeyframes(element);
    const animation=element.animate(keyframes,{duration,easing:'linear',fill:'both'});
    animations.set(element,animation);
    animation.finished.then(()=>{if(animations.get(element)===animation)stopKeyframes(element)},()=>{});
  }
  function runTimeline(element,rows,style,start){if(!element)return;const {keyframes,duration}=timeline(rows,style,start);runKeyframes(element,keyframes,duration)}
  function headingPaint(x){dragHeading=x;if(heading){const selected=heading.children[1];heading.style.transform=`translate3d(${(-(selected?.offsetLeft||0)+18*scale()+x*scale())}px,0,0)`}}
  function bodyPaint(x){dragOffset=x;if(body)body.style.transform=`translate3d(${x*scale()}px,0,0)`}
  function localH(row){const [,a,b,c,d,e,f,g,h,k]=row,y=32,K=h*y+k;return `matrix3d(${a/K},${(d-y*g)/K},0,${g/scale()/K},${b/K},${(e-y*h)/K},0,${h/scale()/K},0,0,1,0,${(b*y+c)*scale()/K},${(e*y+f-y*K)*scale()/K},0,1)`}
  function entryPose(position){const row=sample(motion.entrance,position);projection.style.opacity=row[0];projection.style.transform=localH(row);bar.style.transform=`translateY(${sample(motion.bar,position)*scale()}px)`;commands.style.transform=`translateY(${sample(motion.commands,position)*scale()}px)`}
  function finishEntry(){projection.style.opacity='';projection.style.transform='';bar.style.transform='';commands.style.transform=''}
  function enterCalendar(){if(config.enter===false||reduced())return;animate('entry',12,entryPose,finishEntry)}
  function paintWeek(progress){
    expansion=progress;const base=body?.clientHeight/scale()/4||132.5,from=weekGridPose(-1,base),to=weekGridPose(expandingIndex,base);
    paintWeekPose(from.map((v,i)=>v+(to[i]-v)*progress));
  }
  function paintWeekPose(pose){
    weekCurrent=pose;
    const base=body?.clientHeight/scale()/4||132.5,compressed=Math.max(0,Math.min(1,(base-pose[4])/(base-68.5))),height=pose[4]+1-compressed;
    for(let i=0;i<7;i++){const el=cells[i];if(el){el.style.top=`${pose[Math.floor(i/2)]*scale()}px`;el.style.height=`${height*scale()}px`;el.style.clipPath=weekList.includes(i)?`inset(0 0 ${2*compressed*scale()}px)`:''}}
    // Only the top edge follows the moving cell's bottom. Rows start 8 px above this box and 2 px left of it, and
    // descenders hang below it, so the edge may sit above the box and the other edges stay open.
    for(const i of weekList){const el=weekEvents[i];if(el)el.style.clipPath=`inset(${(pose[Math.floor(i/2)]+height-2*compressed-(Math.floor(i/2)*67.5+85))*scale()}px -100vw -100vh)`}
    const mini=body?.querySelector('.calendar-week-mini');if(mini){mini.style.top=`${pose[3]*scale()}px`;mini.style.height=`${height*scale()}px`;const content=mini.firstElementChild;if(content){content.style.opacity=pose[5];content.style.visibility=pose[5]<=0?'hidden':''}}
  }
  function stopSlides(){weekEvents.forEach(rows=>rows&&stopKeyframes(rows))}
  function stopWeek(){stop('expansion');stopSlides();weekGeneration++}
  function expandDay(index){
    const startedAt=performance.now(),previous=expanded(),target=previous===index?-1:index,kind=target<0?'close':previous<0?'open':'move';
    const sameRow=kind==='move'&&Math.floor(previous/2)===Math.floor(target/2);
    const base=body?.clientHeight/scale()/4||132.5,from=weekCurrent?.slice()||weekGridPose(previous,base),to=weekGridPose(target,base);
    stopWeek();const generation=weekGeneration;
    expandingIndex=target<0?index:target;setExpanded(target);if(target>=0)setDay(add(weekStart(),target));
    // Native event text stays at both final locations while opaque moving day
    // cells occlude it. Retiring text is inert and excluded from semantics.
    // Within a row nothing moves: the old day's rows vanish at once and the new day's slide in from the tapped cell.
    setPanels(sameRow?[target]:panels=>[...new Set([...panels,...(target<0?[]:[target])])]);
    onSettled(()=>{if(generation!==weekGeneration)return;
      if(sameRow)slideRows(target);
      animate('expansion',weekDuration(kind)*.03,t=>paintWeekPose(weekTransitionPose(from,to,kind,t/.03)),()=>{expansion=target<0?0:1;setPanels(target<0?[]:[target]);paintWeekPose(to)},startedAt);
    });
  }
  function slideRows(index){
    const rows=weekEvents[index];
    if(!rows||reduced()||!eventsOn(events(),add(weekStart(),index)).length)return;// the "no events" note does not slide
    const side=index%2?1:-1;
    runKeyframes(rows,rowSlide.map(x=>({transform:`translateX(${side*x*scale()}px)`})),(rowSlide.length-1)*frameMs);
  }
  // Native Month: rows, the selected day's panel (clipped at its bottom edge, which is the next row's top) and the retiring day's panel
  // follow one progress value; see calendar-grid.js.
  function paintMonth(state){
    monthCurrent=state;const {rows,panels}=monthLayout(state);
    monthRows.forEach((row,i)=>{if(row&&i<rows.length)row.style.top=`${rows[i]*scale()}px`});
    const place=(element,index)=>{if(!element?.isConnected||index<0||index>=rows.length)return;const height=state.heights[index];element.style.top=`${(panels[index]+19)*scale()}px`;element.style.setProperty('--visible',`${Math.max(0,height-19)*scale()}px`);element.style.visibility=height>19?'':'hidden'};
    place(monthEvents,Math.floor(monthSelected()/7));place(monthRetiring,Math.floor(monthOld()/7));
  }
  const viewport=()=>monthDays?.clientHeight?monthDays.clientHeight/scale():530;
  function resetMonth(){monthCurrent=null;paintMonth(monthState(monthWeeks().length,monthSelected(),viewport()))}
  function clearMonth(){setMonthSelected(-1);setMonthTrail([]);setMonthOld(-1)}
  function selectMonthDay(date,index){
    stop('paging');stop('month');stopKeyframes(monthEvents);setDay(date);
    const startedAt=performance.now(),previous=monthSelected(),selected=previous===index?-1:index,rows=monthWeeks().length;
    const kind=selected<0?'close':previous<0?'open':'move',sameRow=kind==='move'&&Math.floor(previous/7)===Math.floor(selected/7);
    const from=monthCurrent||monthState(rows,previous,viewport()),to=monthState(rows,selected,viewport());
    // A panel still retiring from an earlier tap is dropped; only the last day keeps its panel while it collapses.
    if(monthOld()>=0&&monthOld()!==previous)from.heights[Math.floor(monthOld()/7)]=0;
    setMonthSelected(selected);
    // Native keeps the selected cell's missing bottom border on the old row until its panel is gone; within a row it moves at once.
    const settle=()=>{monthCurrent=to;setMonthTrail(selected<0?[]:[selected]);setMonthOld(-1);onSettled(()=>paintMonth(to))};
    if(sameRow||reduced()){settle();if(sameRow&&!reduced()&&eventsOn(events(),date).length)onSettled(()=>slideMonthRows(index<previous?-1:1));return}
    setMonthTrail(selected<0?[previous]:previous<0?[selected]:[selected,previous]);setMonthOld(previous);
    onSettled(()=>animate('month',monthDuration(kind)*.03,t=>paintMonth(mixMonthState(from,to,monthProgress(kind,t/.03))),settle,startedAt));
  }
  // The new day's rows slide in from the side of the previous selection (the "no events" note does not slide).
  function slideMonthRows(side){if(monthEvents?.isConnected)runKeyframes(monthEvents,timeline(monthSlide,row=>({transform:`translateX(${side*row[1]*scale()}px)`})).keyframes,monthSlide.at(-1)[0])}
  function openMonth(index){const date=new Date(year(),index,1);setDay(date);selectView('month',date)}
  function resetBody(){bodyPaint(0);headingPaint(0)}
  function change(delta){
    if(view()==='week'){stopWeek();setWeek(v=>v+delta);setExpanded(-1);setPanels([]);weekCurrent=null;expansion=0;expandingIndex=-1}
    else if(view()==='day')setDay(d=>add(d,delta));
    else if(view()==='year')setYear(v=>v+delta);
    else{const d=new Date(year(),month()+delta,1);setMonthDim(true);setYear(d.getFullYear());setMonth(d.getMonth());clearMonth();onSettled(resetMonth)}
  }
  function navigate(direction){
    if(!direction){const from=dragOffset,h=dragHeading;animate('paging',14,t=>{const r=sample(motion.pivotHeaderTail,t);bodyPaint(from*r);headingPaint(h*r)},resetBody);return}
    if(reduced()){
      stop('paging');change(direction);onSettled(()=>{if(view()==='week')paintWeek(0);resetBody()});return;
    }
    const next=heading.children[direction>0?2:0],current=heading.children[1],stride=Math.abs((next?.offsetLeft||0)-(current?.offsetLeft||0))/scale();
    const from=dragOffset,fromHeader=dragHeading,targetHeader=-direction*stride;let switched=false;
    animate('paging',16,t=>{
      const h=targetHeader+(fromHeader-targetHeader)*sample(motion.pivotHeaderTail,Math.min(14,t));
      if(t<3){bodyPaint(from+(-direction*480-from)*Math.min(1,t/2));headingPaint(h)}
      else{
        if(!switched){switched=true;change(direction);onSettled(()=>{if(view()==='week')paintWeek(0);bodyPaint(direction*480*sample(motion.pivotIncomingTail,t-3));headingPaint(h+direction*stride)})}
        else{bodyPaint(direction*480*sample(motion.pivotIncomingTail,t-3));headingPaint(h+direction*stride)}
      }
    },resetBody);
  }
  let pressOutside=false;
  function pointerDown(event){
    if(event.isPrimary)pressOutside=!event.target.closest('input,textarea,.calendar-keyboard,.calendar-footer');
    if(!event.isPrimary||event.button||gesture?.active)return;
    suppressUntil=0;
    if(changingView||detailsStage||editor()||quick()!==null||menu()||more()||event.target.closest('.calendar-footer,input,textarea,select'))return;
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,samples:[],active:false};
    trackMovement(gesture.samples,event.clientX/scale(),event.timeStamp);
  }
  function pointerMove(event){
    if(gesture?.id!==event.pointerId)return;
    const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
    if(!gesture.active){
      if(Math.abs(dy)>8&&Math.abs(dy)>Math.abs(dx)){gesture=null;suppressUntil=performance.now()+1000;return}// a vertical pan is not a tap on the cell where it ended (native 95bcbd07 contact 11)
      if(Math.abs(dx)<8||Math.abs(dx)<Math.abs(dy)*1.1)return;
      stop('paging');Object.assign(gesture,{active:true,body:dragOffset,heading:dragHeading});root.setPointerCapture(event.pointerId);
    }
    event.preventDefault();event.stopPropagation();
    const distance=dx/scale();
    trackMovement(gesture.samples,event.clientX/scale(),event.timeStamp);
    bodyPaint(Math.max(-480,Math.min(480,gesture.body+distance)));headingPaint(gesture.heading+distance/2);
  }
  function finishPointer(event,canceled=false){
    if(!gesture||(event&&gesture.id!==event.pointerId))return;
    const drag=gesture;gesture=null;if(!drag.active)return;
    if(root.hasPointerCapture(drag.id))root.releasePointerCapture(drag.id);
    if(canceled){navigate(0);return}
    event.preventDefault();event.stopPropagation();suppressUntil=performance.now()+400;
    const distance=(event.clientX-drag.x)/scale(),velocity=releaseVelocity(drag.samples,event.timeStamp);
    const swipe=Math.abs(distance)>=240||Math.sign(distance)*velocity>.24?distance:0;
    navigate(-Math.sign(swipe));
  }
  function openMenu(){if(changingView)return;closeKeyboard();setMore(false);setMenu(true);onSettled(()=>{if(menu()&&menuPanel&&!reduced())runKeyframes(menuPanel,motion.menuTop.map(y=>({transform:`translateY(${y*scale()}px)`})),7/30*1000)})}
  function selectView(next,date){
    if(changingView)return;
    closeKeyboard();setMore(false);if(next===view()){setMenu(false);return}
    const drilling=next==='month'&&view()==='year',selectedDay=date||(view()==='week'?dayOpening(weekStart(),today,expanded()):day());
    const startedAt=performance.now();
    changingView=true;stop('entry');stop('paging');stopWeek();stop('month');finishEntry();resetBody();
    retiring?.remove();retiring=document.createElement('div');retiring.className='calendar-retiring';retiring.inert=true;
    const page=projection.cloneNode(true);page.style.opacity='';page.style.transform='';retiring.append(page);
    if(menu()&&menuPanel){const popup=menuPanel.cloneNode(true);popup.style.transform='';retiring.append(popup)}
    root.append(retiring);projection.inert=true;projection.style.visibility='hidden';setMenu(false);
    if(!reduced()){
      if(drilling)animate('modebar',monthDrill.commands.at(-1)[0]*.03,t=>{const[,y,opacity]=drillSample(monthDrill.commands,t/.03);commands.style.transform=`translateY(${y*scale()}px)`;commands.style.opacity=opacity},()=>{commands.style.transform='';commands.style.opacity=''},startedAt);
      else{const toolbar=motion.modeCommands[next]||motion.modeCommands.day;
        runKeyframes(commands,toolbar.map(([y,opacity])=>({transform:`translateY(${y*scale()}px)`,opacity})),(toolbar.length-1)/30*1000)}
    }
    const commit=()=>{retiring?.remove();retiring=null;if(view()==='month')setMonthDim(true);setView(next);setExpanded(-1);setPanels([]);weekCurrent=null;expansion=0;expandingIndex=-1;
      if(next==='year'){setYear(selectedDay.getFullYear());setMonth(selectedDay.getMonth())}else if(next==='week')setWeek(weekIndex(selectedDay));else if(next==='day')setDay(selectedDay);else{setYear(selectedDay.getFullYear());setMonth(selectedDay.getMonth());clearMonth()}
      onSettled(()=>{projection.style.visibility='';headingPaint(0);if(next==='week')paintWeek(0);if(dayScroller)dayScroller.scrollTop=dayStart()*scale();
        const poses=motion.modeEntrance[drilling?'week':next]||motion.entrance;
        const cut=monthDrill.enter[0][0];
        const length=drilling?(monthDrill.enter.at(-1)[0]-cut)*.03:poses.length-1;
        animate('view',length,t=>{const row=sample(poses,drilling?drillSample(monthDrill.enter,cut+t/.03)[1]:t);projection.style.opacity=row[0];projection.style.transform=localH(row)},()=>{finishEntry();projection.inert=false;changingView=false},drilling?startedAt+cut:undefined);
      });
    };
    if(reduced())return commit();
    if(drilling)animate('view',monthDrill.enter[0][0]*.03,t=>{retiring.style.transform=localH(drillSample(monthDrill.exit,t/.03).slice(1))},commit,startedAt);
    else animate('view',4,t=>{retiring.style.transform=localH(sample(motion.modeExit[next]||motion.modeExit.day,t))},commit);
  }
  function goToday(){
    if(changingView)return;
    stop('paging');resetBody();
    if(view()==='week'){
      setWeek(0);
      const index=(today.getDay()+6)%7;setDay(today);
      onSettled(()=>{if(expanded()===index)paintWeekPose(weekCurrent||weekGridPose(index));else expandDay(index)});
    }else if(view()==='day')setDay(today);else{if(view()==='month'&&(year()!==today.getFullYear()||month()!==today.getMonth()))setMonthDim(true);setYear(today.getFullYear());setMonth(today.getMonth());clearMonth();if(view()==='month')onSettled(resetMonth)}
  }
  function closeKeyboard(){activeField?.blur();setKeyboard(false);setPanned(0)}
  function focusField(event){activeField=event.currentTarget;setFieldValue(activeField.value);setCaret(activeField.selectionStart);setKeyboard(true);setPanned(0);onSettled(panToField)}
  // The native page pans up, header included, until the focused field clears the keyboard.
  function panToField(){
    const field=activeField,board=root?.querySelector('.calendar-keyboard');if(!field?.isConnected||!board)return;
    field.scrollIntoView({block:'nearest'});
    const rect=field.getBoundingClientRect(),origin=root.closest('.display').getBoundingClientRect().top;
    // Native 1f179c51/ba0e47ba (today) clear the keyboard by 15px; cac15f5c (another day) pulls a single-line field to 12px from the top.
    const single=field.tagName==='INPUT'&&draft().date!==key(today);
    setPanned(Math.max(0,single?(rect.top-origin)/scale()-12:(rect.bottom-board.getBoundingClientRect().top+15*scale())/scale()));
  }
  function commit(from,to,text){if(!activeField?.isConnected)return;activeField.setRangeText(text,from,to,'end');activeField.dispatchEvent(new Event('input',{bubbles:true}));setFieldValue(activeField.value);setCaret(activeField.selectionStart)}
  function edit(key){if(!activeField)return;if(key==='Enter')return closeKeyboard();let a=activeField.selectionStart,b=activeField.selectionEnd;if(key==='Backspace'&&a===b)a=Math.max(0,a-(Array.from(activeField.value.slice(0,a)).at(-1)?.length||0));commit(a,b,key==='Backspace'?'':key==='Space'?' ':key)}
  function word(value){if(!activeField)return;const a=activeField.selectionStart,b=activeField.selectionEnd,text=activeField.value,start=text.slice(0,a).match(/[\p{L}\p{M}'’]+$/u)?.[0]||'',end=text.slice(b).match(/^[\p{L}\p{M}'’]+/u)?.[0]||'';commit(a-start.length,b+end.length,value+' ')}
  const set=(name,value)=>setDraft(d=>({...d,[name]:value})),choose=(name,value)=>setDraft(d=>({...d,chosen:{...d.chosen,[name]:value}}));
  function field(name,label,multi,cls='calendar-text-input'){
    const shared={'aria-label':label,placeholder:label,inputmode:'none',autocomplete:'off',spellcheck:false,onFocus:focusField,onSelect:e=>setCaret(e.currentTarget.selectionStart),onInput:e=>{set(name,e.currentTarget.value);setFieldValue(e.currentTarget.value);setCaret(e.currentTarget.selectionStart)}};
    return multi?<textarea class="calendar-text-input calendar-description" rows="1" value={draft()[name]} {...shared}/>:<input class={cls} value={draft()[name]} {...shared}/>;
  }
  function defaultDate(){
    if(view()==='week')return expanded()>=0?add(weekStart(),expanded()):week()===0?today:weekStart();
    if(view()==='day')return day();
    if(view()==='month'&&monthSelected()>=0)return monthDates()[monthSelected()];
    return today;
  }
  const slideY=row=>({transform:`translateY(${row.at(-1)*scale()}px)`});
  function openEditor(options={}){
    if(changingView||editorClosing())return;
    stop('paging');resetBody();closeKeyboard();setMore(false);setEditor(true);setEditorReady(false);setPicker(null);
    setDraft(options.event?{...options.event}:options.draft||{...blankEvent(options.date||defaultDate(),options.time),subject:options.subject||''});setDetails(!!options.event||!!options.details);setQuick(null);
    clearTimeout(timer);clearTimeout(barTimer);
    // Native (Year, e2af9269): the old commands lift and fade, the Save/Cancel set rises ~120 ms after the release and the page arrives ~330 ms after it.
    if(reduced())setBarEditor(true);else setBarEditor(false);
    timer=setTimeout(()=>{
      setEditorReady(true);
      onSettled(()=>{
        if(editor()&&form)animate('editor',editorOpen.page.at(-1)[0]*.03,t=>{form.style.transform=`translateY(${interpolateSample(editorOpen.page,t/.03)[1]*scale()}px)`},()=>{form.style.transform=''});
      });
    },reduced()?0:editorOpen.pageAt);
    if(reduced())return;
    onSettled(()=>{
      if(!editor())return;
      runTimeline(commands,editorOpen.leave,row=>({opacity:row[1],transform:`translateY(${row[2]*scale()}px)`}));
    });
    barTimer=setTimeout(()=>{if(!editor())return;setBarEditor(true);onSettled(()=>{if(editor())runTimeline(commands,editorOpen.commands,slideY,editorOpen.swapAt)})},editorOpen.swapAt);
  }
  function cancelEditor(){closeKeyboard();clearTimeout(timer);clearTimeout(barTimer);stop('editor');stopKeyframes(bar);stopKeyframes(commands);setEditorClosing(false);setEditor(false);setBarEditor(false);setEditorReady(false);setPicker(null);onSettled(()=>{if(view()==='week')paintWeekPose(weekCurrent||weekGridPose(expanded()));headingPaint(0)})}
  // Cancel and hardware Back (native Year, e2af9269): commands fade and swap, the page drops accelerating, then the view returns.
  function closeEditor(){
    if(editorClosing())return;
    if(reduced()||!editorReady()||!form||picker())return cancelEditor();
    closeKeyboard();clearTimeout(timer);clearTimeout(barTimer);stop('editor');setEditorClosing(true);
    runTimeline(commands,editorClose.leave,row=>({opacity:row[1],transform:`translateY(${row[2]*scale()}px)`}));
    runTimeline(form,editorClose.page,slideY);
    barTimer=setTimeout(()=>{setBarEditor(false);onSettled(()=>runTimeline(commands,editorClose.commands,slideY,editorClose.swapAt))},editorClose.swapAt);
    timer=setTimeout(()=>{stop('editor');setEditorClosing(false);setEditor(false);setEditorReady(false);setPicker(null);onSettled(()=>{if(view()==='week')paintWeekPose(weekCurrent||weekGridPose(expanded()));headingPaint(0)})},editorClose.doneAt);
  }
  // A saved event is revealed where it lives: its week with that day open, its day, or its month.
  function reveal(date){
    if(view()==='week'){
      const index=(date.getDay()+6)%7;stopWeek();setWeek(weekIndex(date));setDay(date);setExpanded(index);setPanels([index]);weekCurrent=null;expansion=1;expandingIndex=index;
      onSettled(()=>paintWeekPose(weekGridPose(index,body.clientHeight/scale()/4)));
    }else if(view()==='day')setDay(date);
    else{setYear(date.getFullYear());setMonth(date.getMonth());clearMonth();setDay(date)}
  }
  function save(){const item=saveEvent(draft());cancelEditor();if(detailsStage){setShown(item.id);if(page()!==null)setPage(item.id)}else reveal(dateOf(item))}
  // Native event details (recordings 239b26b1, 8d804aa0): the tapped row stays pressed while the app bar swaps its commands, then the
  // week view is gone at once and the page rises from below; Back drops the page, swaps the commands back, and the view returns.
  // detailsStage: 0 closed, 1 old commands leaving, 2 commands swapped, 3 page shown, 4 page leaving. A plain variable, so handlers
  // never read a signal written earlier in the same batch.
  const riseCommands=month=>month?runTimeline(commands,editorOpen.commands,slideY,editorOpen.swapAt):runKeyframes(commands,motion.eventCommands.map(y=>({transform:`translateY(${y*scale()}px)`})),11/30*1000);
  const leaveStyle=row=>({opacity:row[1],transform:`translateY(${row[2]*scale()}px)`});
  const pageFrames=table=>table.map(y=>({transform:`translateY(${y*scale()}px)`}));
  function releaseRow(){if(pressedRow){delete pressedRow.dataset.opening;pressedRow=null}}
  function showDetails(id){
    detailsStage=3;releaseRow();setPage(id);
    onSettled(()=>{if(detailsStage===3&&detailsPage&&!reduced())runKeyframes(detailsPage,pageFrames(detailsRise),(detailsRise.length-1)*frameMs)});
  }
  function openDetails(event,row){
    if(detailsStage||changingView||editor())return;
    const id=event.id;
    if(reduced()){detailsStage=3;setShown(id);setDetailsBar(true);setPage(id);return}
    // From Month the old commands fade and the rows' tilt is released as the page arrives (native ev-dir2); Week keeps its measured frames.
    const month=view()==='month',tapped=performance.now(),swapAt=month?monthDetails.swapAt:commandsLeave.length*frameMs,pageAt=month?monthDetails.pageAt:swapAt+detailsDelay*frameMs;
    detailsStage=1;setShown(id);pressedRow=row;if(row)row.dataset.opening=month?'month':'';
    if(month)runTimeline(commands,editorOpen.leave.slice(2),leaveStyle,editorOpen.leave[2][0]);
    else runKeyframes(commands,commandsLeave.map(y=>({transform:`translateY(${y*scale()}px)`})),(commandsLeave.length-1)*frameMs);
    detailsTimer=setTimeout(()=>{
      detailsStage=2;setDetailsBar(true);onSettled(()=>riseCommands(month));
      detailsTimer=setTimeout(()=>showDetails(id),Math.max(0,tapped+pageAt-performance.now()));
    },swapAt);
  }
  function stopDetails(){clearTimeout(detailsTimer);clearTimeout(detailsSwap);releaseRow();if(detailsPage)stopKeyframes(detailsPage)}
  function closeDetails(instant){
    if(!detailsStage||detailsStage===4)return;
    const lifted=detailsStage===3,commandsSwapped=detailsStage>=2,month=view()==='month'&&lifted&&!instant&&!reduced();
    stopDetails();setShown(null);if(!month)setDetailsBar(false);
    if(instant||reduced()){detailsStage=0;stopKeyframes(commands);setPage(null);return}
    // Back from Month: the commands fade and swap while the page drops, then the view returns (native ev-dir2, Back at 10400 ms).
    if(month){
      detailsStage=4;runTimeline(commands,editorClose.leave.slice(2),leaveStyle,editorClose.leave[2][0]);
      runTimeline(detailsPage,editorClose.page.slice(1),slideY,editorClose.page[2][0]-48.7);
      detailsSwap=setTimeout(()=>{setDetailsBar(false);onSettled(()=>runTimeline(commands,editorClose.commands,slideY,editorClose.swapAt))},monthDetails.backSwapAt);
      detailsTimer=setTimeout(()=>{detailsStage=0;setPage(null)},monthDetails.backDoneAt);return;
    }
    if(commandsSwapped)riseCommands();else stopKeyframes(commands);
    if(!lifted){detailsStage=0;setPage(null);return}
    detailsStage=4;runKeyframes(detailsPage,pageFrames(detailsDrop),(detailsDrop.length-1)*frameMs);
    detailsTimer=setTimeout(()=>{detailsStage=0;setPage(null)},detailsDelay*frameMs);
  }
  function remove(){const id=shown();closeDetails(true);deleteEvent(id);onSettled(()=>{if(view()==='week')paintWeekPose(weekCurrent||weekGridPose(expanded()))})}
  // Day view: a tapped hour opens an inline subject box; the pencil continues in the full form.
  function startQuick(hour){
    if(changingView||editor())return;
    closeKeyboard();setMore(false);setDraft(blankEvent(day(),[hour%12||12,0,hour<12?0:1]));setQuick(hour);
    onSettled(()=>{if(dayScroller)dayScroller.scrollTop=Math.min(hour*hourHeight*scale(),dayScroller.scrollHeight);root.querySelector('.calendar-quick')?.focus()});
  }
  function endQuick(){closeKeyboard();setQuick(null)}
  function saveQuick(){if(!draft().subject.trim())return;saveEvent(draft());endQuick()}
  const list=createMemo(()=>{const kind=picker()?.kind,d=draft();return kind==='reminder'?{items:reminders,selected:reminderOf(d)}:kind==='length'?{items:durations,selected:lengthOf(d)}:kind==='occurs'?{items:occurrences(dateOf(d)),selected:d.occurs}:null});
  function pick(i){
    const kind=picker().kind;
    if(kind==='reminder')choose('reminder',i);else if(kind==='occurs')set('occurs',i);
    else setDraft(d=>({...d,allDay:i===5,chosen:{...d.chosen,length:i}}));
    setPicker(null);
  }
  const openPicker=kind=>{closeKeyboard();setPicker({kind})};
  function back(){if(keyboard()){closeKeyboard();return true}if(quick()!==null){endQuick();return true}if(picker()){setPicker(null);return true}if(menu()){setMenu(false);return true}if(more()){setMore(false);return true}if(editor()){closeEditor();return true}if(detailsStage){closeDetails();return true}if(view()==='week'&&expanded()>=0){expandDay(expanded());return true}if(view()==='month'&&monthSelected()>=0){const index=monthSelected();selectMonthDay(monthDates()[index],index);return true}return false}
  function inspect(){
    if(frame>=58&&frame<=70)entryPose(frame-58);
    for(const [kind,start]of [['day',439],['year',637],['week',733]]){
      const rows=motion.modeEntrance[kind];if(frame>=start&&frame<start+rows.length){const row=sample(rows,frame-start);projection.style.opacity=row[0];projection.style.transform=localH(row)}
    }
    for(const [kind,start]of [['day',435],['year',633],['week',729]]){
      if(frame>=start&&frame<start+4){const row=sample(motion.modeExit[kind],frame-start);projection.style.transform=localH(row);if(menuPanel){menuPanel.style.transform=localH(row);menuPanel.style.transformOrigin='0 0'}}
      const toolbar=motion.modeCommands[kind];if(frame>=start&&frame<start+toolbar.length){const[y,opacity]=sample(toolbar,frame-start);commands.style.transform=`translateY(${y*scale()}px)`;commands.style.opacity=opacity}
    }
    if(frame>=371&&frame<=378&&menuPanel)menuPanel.style.transform=`translateY(${sample(motion.menuTop,frame-371)*scale()}px)`;
    if(frame>=105&&frame<=150){
      const position=frame-105,previous=pivotInspection[Math.floor(position)],next=pivotInspection[Math.ceil(position)];
      const row=previous[1]===next[1]?sample(pivotInspection,position):previous;
      bodyPaint(row[2]);headingPaint(row[3]-(row[1]?0:243));
    }
    if(frame>=775&&frame<=784){expandingIndex=2;paintWeek(sample(motion.expansion,frame-774))}
    if(editor()&&frame>=890&&frame<=900&&form)form.style.transform=`translateY(${sample(motion.newEvent,frame-890)*scale()}px)`;
  }
  onSettled(()=>{
    config.registerBack?.(back);config.registerLaunch?.(()=>{if(view()==='month')goToday()});headingPaint(0);if(expanded()>=0)paintWeek(expansion);
    if(dayScroller)dayScroller.scrollTop=dayStart()*scale();
    if(frame!==null)inspect();else enterCalendar();
    const click=e=>{if(e.detail&&performance.now()<suppressUntil){e.preventDefault();e.stopImmediatePropagation()}};root.addEventListener('click',click,true);
    document.fonts.ready.then(()=>{if(root.isConnected){headingPaint(dragHeading);if(frame!==null)inspect()}});
    const resize=new ResizeObserver(()=>{if(root.clientWidth>0){headingPaint(dragHeading);bodyPaint(dragOffset);if(view()==='week')paintWeekPose(weekCurrent||weekGridPose(expanded(),body.clientHeight/scale()/4));else if(view()==='month'&&!frames.month)resetMonth()}});resize.observe(root);
    const blur=()=>finishPointer(null,true);window.addEventListener('blur',blur);
    const detachBar=installCalendarBarInput(root,bar,scale,more,setMore),detachContact=attachControlContact(root,'.calendar-field-selector,.calendar-more-details,.calendar-add-someone'),detachRows=attachControlContact(root,'.calendar-event-row',rowTilt);
    let wBody=0,wHeading=0;
    const wheelSwipe=attachWheelSwipe(root,{
      capture:true,
      allowNested:true,
      disabled:e=>changingView||detailsStage||editor()||page()!==null||quick()!==null||menu()||more()||!!e.target.closest('.calendar-footer,input,textarea,select'),
      onStart(){stop('paging');wBody=dragOffset;wHeading=dragHeading},
      onMove(total){const d=total/scale();bodyPaint(Math.max(-480,Math.min(480,wBody+d)));headingPaint(wHeading+d/2)},
      onEnd(total,velocity,direction){navigate(direction)},
      onCancel(){navigate(0)}
    });
    return()=>{blur();wheelSwipe();detachBar();detachContact();detachRows();stopDetails();stopWeek();Object.keys(frames).forEach(stop);clearTimeout(timer);animations.forEach(a=>a.cancel());retiring?.remove();detachSpring();resize.disconnect();root.removeEventListener('click',click,true);window.removeEventListener('blur',blur);config.registerBack?.(null);config.registerLaunch?.(null)};
  });
  const command=(name,label,action,caption,asset,disabled)=><button class="calendar-command app-command" aria-label={label} disabled={disabled} onClick={()=>{setMore(false);action()}}><span><Show when={asset} fallback={<Icon name={name}/>}>{<i class="calendar-command-bitmap" style={{'--calendar-icon':`url('/native/calendar/${asset}.svg')`}}/>}</Show></span><small class="calendar-command-caption">{caption}</small></button>;
  return <section class={['native-calendar',{'calendar-editor-open':editor(),'calendar-keyboard-open':keyboard(),'calendar-editor-closing':editorClosing()}]} data-quick={quick()!==null?'':undefined} aria-label="Calendar" ref={el=>{root=el}} onClick={e=>{if(keyboard()&&pressOutside&&!e.target.closest('input,textarea,.calendar-keyboard,.calendar-footer'))closeKeyboard()}} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={event=>finishPointer(event)} onPointerCancel={event=>finishPointer(event,true)} onLostPointerCapture={event=>{if(event.target===root)finishPointer(event,true)}}>
    <div class="calendar-projection" data-native-scroll={view()==='day'?undefined:''} ref={el=>{projection=el}} style={{visibility:editor()&&editorReady()||page()!==null?'hidden':undefined}}>
      <header class="calendar-header"><p>{label()}</p><div class="calendar-heading-window"><div class="calendar-heading-track" ref={el=>{heading=el}}>{titleItems().map((title,index)=><button class={['calendar-heading-item',{selected:index===1}]} onClick={()=>{if(index!==1)navigate(index>1?1:-1)}}>{title}</button>)}</div></div></header>
      <div class={['calendar-body',`calendar-body-${view()}`]} ref={el=>{body=el}}>
        <Show when={view()==='week'}><div class="calendar-week-grid">
          {weekDays().map((date,index)=><button class={['calendar-week-day',{'calendar-today':key(date)===key(today),'calendar-week-selected':weekPanels().includes(index)}]} style={{left:`${index%2*50}%`,top:`${Math.floor(index/2)*25}%`}} ref={el=>{cells[index]=el}} onClick={e=>{if(!e.detail||e.clientY-e.currentTarget.getBoundingClientRect().top>=scale())expandDay(index)}}><span>{weekdays[date.getDay()].slice(0,3).toUpperCase()} {date.getDate()}</span>{count(date)}</button>)}
          <div class="calendar-week-mini" inert><MiniMonth year={weekStart().getFullYear()} month={weekStart().getMonth()} weekStart={weekStart()} captionYear/></div>
          <For each={weekPanels()}>{index=><div class="calendar-expanded-events" style={{top:`${(Math.floor(index/2)*67.5+85)/4.8}cqw`}} ref={el=>{weekEvents[index]=el}} aria-hidden={index!==expanded()?'true':undefined} inert={index!==expanded()}><DayEvents items={eventsOn(events(),add(weekStart(),index))} onOpen={openDetails}/></div>}</For>
        </div></Show>
        <Show when={view()==='day'}><div class="calendar-day-scroll" ref={el=>{dayScroller=el;detachSpring();detachSpring=attachSpring(el);queueMicrotask(()=>{if(dayScroller===el)el.scrollTop=dayStart()*scale()})}}><div class="calendar-day-hours scroll-surface">{Array.from({length:24},(_,hour)=><button class="calendar-hour" onClick={()=>startQuick(hour)}><span>{nativeHour(hour)}</span><i/></button>)}<Show when={quick()!==null}><div class="calendar-quick-slot" style={{top:`${quick()*14+.416667}cqw`}}>{field('subject','',false,'calendar-quick')}</div></Show><For each={eventsOn(events(),day())}>{event=><button class="calendar-day-event" style={{top:event.allDay?'0':`${startMinutes(event)/60*14}cqw`,height:`${event.allDay?14:Math.max(14,minutesOf(event)/60*14)}cqw`}} onClick={()=>openDetails(event)}><b>{event.subject}</b></button>}</For></div></div></Show>
        <Show when={view()==='year'}><div class="calendar-year-grid">{months.map((name,index)=><MiniMonth year={year()} month={index} onMonth={()=>openMonth(index)} onSelect={()=>openMonth(index)}/>)}</div></Show>
        <Show when={view()==='month'}><div class={['calendar-month-grid',{'calendar-month-dim':monthDim()}]}><div class="calendar-month-weekdays">{weekdays.map(c=><span>{c.slice(0,3)}</span>)}</div><div class="calendar-month-days" ref={el=>{monthDays=el;queueMicrotask(()=>{if(monthDays===el&&el.isConnected)resetMonth()})}}><For each={monthWeeks()}>{(dates,row)=><div class={['calendar-month-row',{'calendar-month-expanded-row':monthTrail().some(i=>Math.floor(i/7)===row())}]} style={{top:`${row()*69/4.8}cqw`}} ref={el=>{monthRows[row()]=el}}>{dates.map((date,column)=><button class={{outside:date.getMonth()!==month(),'calendar-today':key(date)===key(today),selected:monthTrail().includes(row()*7+column)}} onClick={()=>selectMonthDay(date,row()*7+column)}><span>{date.getDate()}</span><For each={eventsOn(events(),date)}>{event=><small>{event.subject}</small>}</For></button>)}</div>}</For><Show when={monthOld()>=0}><div class="calendar-expanded-events calendar-month-events" inert aria-hidden="true" ref={el=>{monthRetiring=el}}><DayEvents items={eventsOn(events(),monthDates()[monthOld()])} onOpen={()=>{}}/></div></Show><Show when={monthSelected()>=0}><div class="calendar-expanded-events calendar-month-events" ref={el=>{monthEvents=el}}><DayEvents items={eventsOn(events(),monthDates()[monthSelected()])} onOpen={openDetails}/></div></Show></div></div></Show>
      </div>
    </div>
    <Show when={pageEvent()}><EventDetails event={pageEvent} pageRef={el=>{detailsPage=el}}/></Show>
    <Show when={editor()&&editorReady()}><EventForm event={draft} edit={draft().id!=null} details={details} setDetails={setDetails} set={set} choose={choose} input={field} open={openPicker} pageRef={el=>{form=el}} panned={panned}/></Show>
    <Show when={picker()?.kind==='attendees'}><Attendees/></Show>
    <Show when={more()}><div class="calendar-bar-dismiss" onClick={()=>setMore(false)}/></Show>
    <footer class="calendar-footer app-bar" data-native-scroll="" data-expanded={more()?'true':'false'} ref={el=>{bar=el}}><div class="calendar-commands app-bar-commands" ref={el=>{commands=el}}>
      <Show when={barEditor()||detailsBar()} fallback={<Show when={quick()!==null} fallback={<><button class="calendar-command calendar-today-command app-command" aria-label="Today" onClick={()=>{setMore(false);goToday()}}><span><b>{today.getDate()}</b><small>{months[today.getMonth()].slice(0,3)}</small></span><small class="calendar-command-caption">today</small></button>{command('plus','New event',()=>openEditor(),'new')}{command('calendar','Choose calendar view',openMenu,'view','view')}</>}>{command('save','Save event',saveQuick,'save','save',!draft().subject.trim())}{command('edit','More details',()=>openEditor({draft:{...draft()},details:true}),'details')}</Show>}>
        <Show when={barEditor()} fallback={<>{command('edit','Edit event',()=>openEditor({event:shownEvent()}),'edit')}{command('delete','Delete event',remove,'delete')}</>}>
        <Show when={picker()?.kind==='attendees'} fallback={<>{command('save','Save event',save,'save','save')}{command('close','Cancel event',closeEditor,'cancel')}</>}>{command('check','Done',()=>setPicker(null),'done')}{command('close','Cancel',()=>setPicker(null),'cancel')}</Show></Show>
      </Show>
    </div><button class="calendar-ellipsis ellipsis" aria-label="More calendar options" aria-expanded={more()} onClick={()=>setMore(v=>!v)}>•••</button>
      <div class="calendar-more-menu" inert={!more()}>{(editor()?['calendars','settings']:['tasks','settings']).map(name=><button onClick={()=>{setMore(false);config.onNotice?.({title:name,body:name==='tasks'?'No tasks':name==='settings'?'Your calendar preferences are saved on this phone.':'Calendar - Microsoft account'})}}>{name}</button>)}</div>
    </footer>
    <Show when={menu()}><div class="calendar-menu-scrim" onClick={()=>setMenu(false)}/><div class="calendar-view-menu" data-native-scroll="" ref={el=>{menuPanel=el}} role="dialog" aria-label="Calendar view">{['day','week','month','year'].map(name=><button disabled={view()===name} onClick={()=>selectView(name)}>{name}</button>)}</div></Show>
    <Show when={picker()?.kind==='date'}><DatePicker value={dateOf(draft())} onCommit={date=>{setDraft(d=>withDate(d,date));setPicker(null)}} onCancel={()=>setPicker(null)}/></Show>
    <Show when={picker()?.kind==='time'}><TimePicker value={draft().time} onCommit={time=>{setDraft(d=>({...d,time,allDay:false}));setPicker(null)}} onCancel={()=>setPicker(null)}/></Show>
    <Show when={list()}><ChooseItem items={list().items} selected={list().selected} onPick={pick}/></Show>
    <Show when={keyboard()}><div class="calendar-keyboard" onPointerDown={e=>e.preventDefault()}><Keyboard mode="plain" value={fieldValue()} caret={caret()} onKey={edit} onWord={word} onClose={closeKeyboard} enterLabel="Enter"/></div></Show>
  </section>;
}
