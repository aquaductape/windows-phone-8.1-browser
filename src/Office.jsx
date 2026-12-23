import {createMemo,createSignal,For,onSettled,Show,untrack} from 'solid-js';
import Icon from './Icon.jsx';
import {createFieldKeyboard,FieldKeyboard} from './field-keyboard.jsx';
import {attachNativeScroll} from './native-scroll.js';
import {attachWheelSwipe} from './trackpad.js';
import {createNativeScale} from './native-scale.js';
import {officeEntry,officeCapture} from './office-motion-data.js';
import {usePhoneTime} from './demo-date.js';
import {inspection,inspectedFrame} from './dev-inspection.js';
import {attachControlContact} from './control-contact.js';
import {prefersReducedMotion,sample} from './motion-math.js';
import sampleDocument from './office-sample.html?raw';
import './office.css';

const slots=[-1,0,1,2];
const loop=n=>(n%2+2)%2;
const headerAt=n=>-(Math.floor(n/2)*538+loop(n)*75);
const remaining=[1,.795107,.632688,.502735,.444,.303,.242,.212,.151,.121,.091,.061,.061,.03,.03,.02,.01,.005,0];
const retention=t=>sample(remaining,t*.03);
const documents=[
 {kind:'powerpoint',name:'Sample presentation',today:true},
 {kind:'word',name:'Sample document',today:true},
 {kind:'word',name:'Sample document'},
 {kind:'powerpoint',name:'Sample presentation'},
 {kind:'excel',name:'Sample spreadsheet'}
];
const phoneDocuments=[{kind:'word',name:'Non-Production Errors'},...documents.slice(2)];
const places=[['phone','documents on your phone'],['email','opened attachments'],['OneDrive','Documents on OneDrive'],['Office 365','']];

/** Native Office hub measured from the supplied 612-frame WVGA recording. */
export default function Office(props){
 const time=usePhoneTime('5:04');
 const inspectFrame=import.meta.env.DEV?inspectedFrame(view=>view.startsWith('office')):undefined,inspectView=import.meta.env.DEV?inspection.get('view')||undefined:undefined;
 const shouldEnter=untrack(()=>props.enter)!==false;
 const registerBack=untrack(()=>props.registerBack),registerLaunch=untrack(()=>props.registerLaunch);
 const [page,setPage]=createSignal(0),[expanded,setExpanded]=createSignal(false),[entering,setEntering]=createSignal(shouldEnter),
  [status,setStatus]=createSignal(0),[view,setView]=createSignal('hub'),[query,setQuery]=createSignal(''),[document,setDocument]=createSignal(null);
 const results=createMemo(()=>phoneDocuments.filter(item=>item.name.toLowerCase().includes(query().toLowerCase())));
 let root,background,backgroundPlane,bodyPlane,track,bar,commands,caption,statusIcons;
 let offset=0,headerOffset=0,current=0,gesture,raf,introRaf,trayRaf,suppressUntil=0,syncing=false,introPosition=0,landing=0,base=0;
 // A Start or App list launch re-bases the header: the page shown then becomes its first position.
 const titleAt=n=>headerAt(n-base);
 const wordReading=()=>view()==='document'&&document()?.kind==='word'&&document()?.name==='Sample document';
 const [readerTool,setReaderTool]=createSignal(''),[findText,setFindText]=createSignal('');
 let paper,scrollHint;
 function wordScrolled(){
  if(!scrollHint)return;
  const range=paper.scrollHeight-paper.clientHeight;
  scrollHint.style.setProperty('--reader-progress',range?85*paper.scrollTop/range+'%':'0%');
  const fade=scrollHint.getAnimations()[0];
  if(fade){fade.currentTime=0;fade.play()}
 }
 // The search, find and document fields share one keyboard; the find bar and the document stop above it.
 const kb=createFieldKeyboard({onOpen:el=>{if(el===paper)revealCaret()}});
 function openReaderTool(tool){kb.close();setExpanded(false);setReaderTool(readerTool()===tool?'':tool)}
 function readerHeadings(){return paper?[...paper.querySelectorAll('h1,h2,h3,h4')]:[]}
 function findInPaper(){
  kb.close();
  const needle=findText().trim().toLowerCase();
  if(!needle)return;
  const node=[...paper.children].find(el=>el.textContent.toLowerCase().includes(needle));
  if(node){node.scrollIntoView({block:'start'});setReaderTool('')}
 }
 // Edit puts the caret at the start of the first text block in view.
 function startEditing(){
  if(!paper?.isContentEditable)return;
  const top=paper.getBoundingClientRect().top,block=[...paper.querySelectorAll('h1,h2,h3,h4,p,li,th,td')].find(el=>el.getBoundingClientRect().bottom>top)||paper;
  const range=window.document.createRange(),selection=getSelection();
  range.selectNodeContents(block);range.collapse(true);selection.removeAllRanges();selection.addRange(range);
  paper.focus({preventScroll:true});
 }
 function revealCaret(){
  const selection=getSelection(),node=selection.focusNode;if(!node)return;
  let rect=selection.getRangeAt(0).getBoundingClientRect();
  if(!rect.height)rect=(node.nodeType===1?node:node.parentElement).getBoundingClientRect();
  const box=paper.getBoundingClientRect();
  if(rect.bottom>box.bottom)paper.scrollTop+=rect.bottom-box.bottom+box.height/3;else if(rect.top<box.top)paper.scrollTop-=box.top-rect.top;
 }
 const scrollers=[],scrollBodies=[],scrollMotion=[],timers=[];
 const scale=createNativeScale(()=>root);
 function paint(){if(track)track.style.transform=`translateX(${-offset*scale()}px)`;if(background)background.style.backgroundPosition=`${headerOffset*scale()}px 0`}
 function project(element,H){const [a,b,c,d,e,f,g,h]=H,s=scale();element.style.transform=`matrix3d(${a},${d},0,${g/s},${b},${e},0,${h/s},0,0,1,0,${c*s},${f*s},0,1)`}
 function translate(element,y){element.style.transform=`translateY(${y*scale()}px)`}
 function stop(){cancelAnimationFrame(raf);raf=undefined}
 function finishEntry(){cancelAnimationFrame(introRaf);introRaf=undefined;setEntering(false);backgroundPlane.style.transform=bodyPlane.style.transform=bar.style.transform=commands.style.transform='';backgroundPlane.style.opacity=bodyPlane.style.opacity=commands.style.opacity='';paint()}
 function intro(position){introPosition=position;const row=sample(officeEntry,position);project(backgroundPlane,row.slice(0,8));project(bodyPlane,row.slice(8,16));translate(bar,row[16]);translate(commands,row[17]);backgroundPlane.style.opacity=bodyPlane.style.opacity=String(row[18]);commands.style.opacity=String(row[19]);root.style.setProperty('--office-entry-visible',`${sample([[0],[50],[345],[480]],position)[0]*scale()}px`);root.style.setProperty('--office-adjacent-opacity',position<4?'0':'1')}
 function paintTray(frame){
  const state=frame<99?0:frame<165?1:2;setStatus(state);
  const p=Math.max(0,Math.min(6,frame-158));
  const label=sample([[0],[-2],[-6],[-12],[-20],[-28],[-32]],p)[0];
  const icons=sample([[-32],[-12],[0],[8],[2],[0],[0]],p)[0];
  if(caption)translate(caption,state===2?-32:label);
  if(statusIcons)translate(statusIcons,frame<159?-32:icons);
 }
 function settle(target){
  stop();const from=offset,title=headerOffset,destination=target*432,titleDestination=titleAt(target),started=performance.now();
  if(prefersReducedMotion()){current=loop(target);setPage(current);offset=current*432;headerOffset=titleAt(current);paint();return}
  const tick=now=>{const elapsed=Math.max(0,now-started),left=retention(elapsed);offset=destination+(from-destination)*left;headerOffset=titleDestination+(title-titleDestination)*left;paint();if(elapsed<600)raf=requestAnimationFrame(tick);else{raf=undefined;current=loop(target);setPage(current);offset=current*432;headerOffset=titleAt(current);paint()}};
  landing=loop(target);raf=requestAnimationFrame(tick);
 }
 // Reopening from a Start tile or the App list restores the page but starts the header over at it.
 // Back and Recents resume without calling this.
 function rebase(){
  if(raf!==undefined)current=landing;
  stop();setPage(current);offset=current*432;base=current;headerOffset=0;paint();
 }
 function selectPage(next){if(next!==current)settle(current===1&&next===0?2:next)}
 function down(event){
  if(!event.isPrimary||event.button||gesture?.active)return;
  suppressUntil=0;
  if(view()!=='hub'||event.target.closest('.office-bar,input,textarea,select'))return;
  setExpanded(false);
  gesture={id:event.pointerId,x:event.clientX,y:event.clientY,lastX:event.clientX,time:event.timeStamp,velocity:0,active:false};
 }
 function move(event){
  if(gesture?.id!==event.pointerId)return;
  const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
  if(!gesture.active){
   if(Math.abs(dy)>8&&Math.abs(dy)>Math.abs(dx)){gesture=null;return}
   if(Math.abs(dx)<12*scale()||Math.abs(dx)<Math.abs(dy)*1.15)return;
   if(entering())finishEntry();
   stop();
   // Rebase repeated panes and the tiled background together when regrabbing a wrap.
   const nearest=Math.round(offset/432);
   const page=loop(nearest);
   offset+=(page-nearest)*432;
   headerOffset+=titleAt(page)-titleAt(nearest);
   Object.assign(gesture,{offset,title:headerOffset,page,active:true});
   root.setPointerCapture(event.pointerId);
  }
  event.preventDefault();event.stopPropagation();
  const dt=Math.max(1,event.timeStamp-gesture.time);gesture.velocity=(event.clientX-gesture.lastX)/scale()/dt;gesture.lastX=event.clientX;gesture.time=event.timeStamp;
  offset=Math.max(-432,Math.min(864,gesture.offset-dx/scale()));headerOffset=gesture.title-(offset-gesture.offset)*75/432;paint();
 }
 function up(event){
  if(gesture?.id!==event.pointerId)return;const drag=gesture;gesture=null;if(!drag.active)return;
  event.preventDefault();event.stopPropagation();if(root.hasPointerCapture(event.pointerId))root.releasePointerCapture(event.pointerId);suppressUntil=performance.now()+350;
  const distance=offset-drag.offset,velocity=event.timeStamp-drag.time<90?drag.velocity:0;
  const direction=Math.abs(distance)>216?Math.sign(distance):Math.abs(velocity)>.35?Math.sign(-velocity):0;
  settle(drag.page+direction);
 }
 function cancel(event){
  if(!gesture||(event&&event.pointerId!==gesture.id))return;
  const drag=gesture;
  gesture=null;
  if(!drag.active)return;
  if(root.hasPointerCapture(drag.id))root.releasePointerCapture(drag.id);
  settle(drag.page);
 }
 function syncScroll(index){
  if(syncing)return;syncing=true;const y=scrollers[index].scrollTop;
  scrollers.forEach((el,i)=>{if(loop(slots[i])===loop(slots[index])){if(i!==index)el.scrollTop=y;el.classList.toggle('office-scrolled',y>104*scale())}});syncing=false;
 }
 function notice(title,body){props.onNotice?.({title,body})}
 function openPlace(index){
  if(index===0){setView('phone');return}
  notice(index===1?'email':'Microsoft account required',index===1?'Attachments you open from email appear here.':'Sign in with a Microsoft account to access your Office documents.');
 }
 let origin='hub';
 function openDocument(item){kb.close();origin=view();setReaderTool('');setFindText('');setDocument(item);setExpanded(false);setView('document')}
 function back(){if(kb.active()){kb.close();return true}if(expanded()){setExpanded(false);return true}if(view()==='document'){if(readerTool()){setReaderTool('');return true}setView(origin);return true}if(view()!=='hub'){setView('hub');setQuery('');return true}return false}
 function inspect(frame){
  if(frame<=85){setEntering(true);intro(Math.max(0,frame-55));paintTray(frame);return}
  finishEntry();const [header,x,y,barTop]=officeCapture[Math.max(0,Math.min(611,Math.round(frame)))];offset=x;headerOffset=header;current=loop(Math.round(x/432));setPage(current);paint();
  scrollMotion.forEach((motion,i)=>{if(loop(slots[i])===0){motion.inspect({scroll:Math.max(0,y)*scale(),offset:Math.max(0,-y)*scale(),scale:1});scrollers[i].classList.toggle('office-scrolled',y>104)}});
  setExpanded(barTop<725);bar.style.transition='none';bar.style.height=`${(800-barTop)*scale()}px`;paintTray(frame);
 }
 onSettled(()=>{
  registerBack?.(back);registerLaunch?.(rebase);
  const contact=attachControlContact(root,'.office-document,.office-places button,.app-command');
  let wOffset=0,wTitle=0,wPage=0;
  const wheelSwipe=attachWheelSwipe(root,{
   capture:true,
   disabled:e=>view()!=='hub'||!!e.target.closest('.office-bar,input,textarea,select'),
   onStart(){
    if(entering())finishEntry();
    stop();setExpanded(false);
    const nearest=Math.round(offset/432),p=loop(nearest);
    offset+=(p-nearest)*432;headerOffset+=titleAt(p)-titleAt(nearest);
    wOffset=offset;wTitle=headerOffset;wPage=p;
   },
   onMove(total){
    offset=Math.max(-432,Math.min(864,wOffset-total/scale()));
    headerOffset=wTitle-(offset-wOffset)*75/432;paint();
   },
   onEnd(total,velocity,direction){settle(wPage+direction)},
   onCancel(){settle(wPage)}
  });
  scrollers.forEach((el,i)=>{scrollMotion[i]=attachNativeScroll(el,{content:scrollBodies[i],compression:0});el.addEventListener('scroll',()=>syncScroll(i))});
  const suppress=event=>{if(event.detail&&performance.now()<suppressUntil){event.preventDefault();event.stopImmediatePropagation()}};
  const blur=()=>cancel();
  root.addEventListener('click',suppress,true);
  window.addEventListener('blur',blur);
  const resize=new ResizeObserver(()=>{if(root.clientWidth>0){paint();if(entering())intro(introPosition)}});resize.observe(root);
  if(import.meta.env.DEV&&Number.isFinite(inspectFrame))requestAnimationFrame(()=>inspect(inspectFrame));
  else{
   if(shouldEnter&&!prefersReducedMotion()){const started=performance.now();intro(0);const tick=now=>{const frame=Math.max(0,(now-started)*.03);intro(Math.min(30,frame));if(frame<30)introRaf=requestAnimationFrame(tick);else finishEntry()};introRaf=requestAnimationFrame(tick)}else finishEntry();
   timers.push(setTimeout(()=>setStatus(1),44/30*1000),setTimeout(()=>{
    if(prefersReducedMotion()){paintTray(165);return}
    const started=performance.now();const tick=now=>{const frame=159+Math.max(0,now-started)*.03;paintTray(frame);if(frame<165)trayRaf=requestAnimationFrame(tick)};
    trayRaf=requestAnimationFrame(tick);
   },104/30*1000));
  }
  if(import.meta.env.DEV&&inspectView){setView(inspectView==='places'?'hub':inspectView);if(inspectView==='places'){current=1;setPage(1);offset=432;headerOffset=-75;paint()}}
  return()=>{contact();wheelSwipe();cancel();stop();cancelAnimationFrame(introRaf);cancelAnimationFrame(trayRaf);timers.forEach(clearTimeout);scrollMotion.forEach(detach=>detach());resize.disconnect();root.removeEventListener('click',suppress,true);window.removeEventListener('blur',blur);registerBack?.(null);registerLaunch?.(null)};
 });
 const command=(name,label,action,disabled=false)=><button class="app-command" aria-label={label} onClick={action} disabled={disabled}><span><Show when={name==='folder'||name==='outline'||name==='comment'} fallback={<Icon name={name}/>}><i class={'office-'+name+'-icon'}/></Show></span><small>{label}</small></button>;
 const documentRow=(item)=><button class="office-document" data-list-item="" onClick={()=>openDocument(item)}><img src={`/native/office/${item.kind}.svg`} alt="" draggable="false"/><span><b>{item.name}</b><Show when={view()!=='phone'}><small>phone</small></Show></span></button>;
 return <section class={['native-office',{'office-entering':entering(),'office-expanded':expanded(),'office-word':wordReading(),'office-phone':view()==='phone'}]} aria-label="Office" data-keyboard={kb.active()?.field} ref={el=>{root=el}} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={event=>{if(event.target===root)cancel(event)}}>
  <div class={['office-background-plane',{'office-hub-hidden':view()!=='hub'}]} ref={el=>{backgroundPlane=el}}><div class="office-background" data-list-header="" ref={el=>{background=el}}/></div>
  <div class="office-tray status-bar"><span class="office-sync-caption" ref={el=>{caption=el}}>{status()===0?'Last updated a minute ago':'Trying to connect...'}</span><div class="office-tray-icons" ref={el=>{statusIcons=el}}><span class="status-left"><Icon name="signal"/></span><span class="status-right"><Icon name="battery"/></span></div><span class="status-right office-time"><time>{time()}</time></span></div>
  <Show when={wordReading()}>
   <article class="office-word-paper" aria-label="Sample document" tabindex="0" ref={el=>{paper=el}} onScroll={wordScrolled} contenteditable={readerTool()==='edit'?'true':'false'} innerHTML={sampleDocument} {...kb.bind({field:'paper',mode:'text',paste:true})}/>
   <div class="office-reader-scroll" aria-hidden="true" ref={el=>{scrollHint=el}}/>
   <Show when={readerTool()==='outline'}><div class="office-reader-tools" aria-label="Document outline">{readerHeadings().map(el=><button onClick={()=>{el.scrollIntoView({block:'start'});setReaderTool('')}}>{el.textContent}</button>)}</div></Show>
   <Show when={readerTool()==='find'}><form class="office-reader-tools" onSubmit={e=>{e.preventDefault();findInPaper()}}><input aria-label="Find in document" placeholder="find in document" value={findText()} {...kb.bind({field:'find',mode:'plain',enter:findInPaper},e=>setFindText(e.currentTarget.value))}/><button>find</button></form></Show>
  </Show>
  <Show when={view()!=='hub'&&!wordReading()}><div class="office-subview" data-view={view()}><header><p>{view()==='phone'?'PHONE':'OFFICE'}</p><h1>{view()==='document'?document()?.name:view()==='phone'?'documents':view()==='new'?'new':'search'}</h1></header><Show when={view()==='search'}><input aria-label="search documents" placeholder="search documents" value={query()} {...kb.bind({field:'search',mode:'text',paste:true},e=>setQuery(e.currentTarget.value))}/></Show><Show when={view()==='phone'||view()==='search'}><For each={view()==='search'?results():phoneDocuments}>{documentRow}</For></Show><Show when={view()==='new'}>{['Word document','Excel workbook'].map((name,i)=><button class="office-template" onClick={()=>openDocument({kind:i?'excel':'word',name})}><img src={`/native/office/${i?'excel':'word'}.svg`} alt=""/>{name}</button>)}</Show><Show when={view()==='document'}><article class="office-paper"><h2>{document()?.name}</h2><p>{document()?.kind==='excel'?'A     B     C     D':'Office on Windows Phone'}</p><p>{document()?.kind==='powerpoint'?'Make your ideas stand out.':document()?.kind==='excel'?'1     2     3     4':'Read and work with your documents on your phone.'}</p></article></Show></div></Show>
   <div class={['office-body-plane',{'office-hub-hidden':view()!=='hub'}]} inert={view()!=='hub'} aria-hidden={view()!=='hub'?'true':'false'} ref={el=>{bodyPlane=el}}><div class="office-track" ref={el=>{track=el}}>{slots.map((slot,index)=><div class="office-pane" data-slot={slot} aria-label={loop(slot)?'places':'recent'} aria-hidden={slot===page()?'false':'true'} style={{left:`${slot*90}cqw`}} ref={el=>{scrollers[index]=el}}><div class="office-scroll-body" ref={el=>{scrollBodies[index]=el}}><h2 data-list-header=""><button onClick={()=>selectPage(loop(slot))}>{loop(slot)?'places':'recent'}</button></h2><Show when={loop(slot)===0} fallback={<div class="office-places">{places.map(([title,description],i)=><button data-list-item="" onClick={()=>openPlace(i)}><b>{title}</b><small>{description}</small></button>)}</div>}><section class="office-group"><h3 data-list-item="">today</h3>{documents.slice(0,2).map(documentRow)}</section><section class="office-group"><h3 data-list-item="">sample documents</h3>{documents.slice(2).map(documentRow)}</section><div class="office-list-padding"/></Show></div></div>)}</div></div>
  <FieldKeyboard keyboard={kb} class="office-keyboard"/>
  <footer class="office-bar app-bar" ref={el=>{bar=el}}><div class="office-commands app-bar-commands" ref={el=>{commands=el}}><Show when={wordReading()} fallback={<><Show when={view()!=='phone'}>{command(page()===1?'folder':'plus','new',()=>{kb.close();setExpanded(false);setView('new')})}</Show>{command('search','search',()=>{kb.close();setExpanded(false);setView('search')})}</>}>
   {command('outline','outline',()=>openReaderTool('outline'))}{command('comment','add comment',undefined,true)}{command('search','find',()=>openReaderTool('find'))}{command('edit','edit',()=>{openReaderTool('edit');onSettled(startEditing)})}
  </Show></div><button class="office-more" aria-label="More Office options" onClick={()=>setExpanded(!expanded())}><i/><i/><i/></button></footer>
 </section>;
}
