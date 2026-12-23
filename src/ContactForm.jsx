import {createSignal,For,lazy,Loading,onSettled,Show,untrack} from 'solid-js';
import Icon from './Icon.jsx';
import Keyboard from './Keyboard.jsx';
import {bareModes} from './keyboard-layout.js';
import {attachControlContact} from './control-contact.js';
import {attachNativeScroll} from './native-scroll.js';
import {contactById,emailKinds,emailLabel,emailsOf,fullName,numbersOf,phoneKinds,phoneLabel} from './contacts.js';
import {today} from './demo-date.js';
import './contact-form.css';

// NEW / EDIT MICROSOFT ACCOUNT CONTACT and its pages. Pages stack inside this route; the Back button closes the keyboard,
// then the top page, then leaves the form.
const TonePicker=lazy(()=>import('./TonePicker.jsx')),DatePicker=lazy(()=>import('./LoopingPicker.jsx')),ChoosePicture=lazy(()=>import('./ChoosePicture.jsx'));
const nameFields=[['first','First name','name','words'],['last','Last name','name','words'],['company','Company','name','none'],['middle','Middle name','name','words'],['nick','Nickname','name','words'],['title','Title','text','words'],['suffix','Suffix','name','words']];
const addressFields=[['street','Street','street'],['city','City','name','words'],['state','State/province','name','words'],['zip','Zip/postal code','name','none'],['country','Country/region','name','words']];
// The ADD A FIELD list for "other", which is also the order the added fields take in the form.
const others=[['address','address'],['website','website'],['birthday','birthday'],['notes','notes'],['anniversary','anniversary'],['significant','significant other'],['children','children'],['office','office location'],['job','job title']];
const inline={website:['Website','url'],notes:['Notes','text'],significant:['Significant other','name','words'],children:['Children','name','words'],office:['Office location','text'],job:['Job title','text']};
const dateTitles={birthday:'EDIT BIRTHDAY',anniversary:'EDIT ANNIVERSARY'};
const plain=['title','first','middle','last','suffix','nick','company','ringtone','textTone','photo',...Object.keys(inline),'birthday','anniversary'];
const showDate=d=>`${d.getMonth()+1}/${d.getDate()}/${d.getFullYear()}`;
const parseDate=text=>{const [m,d,y]=(text||'').split('/').map(Number);return m?new Date(y,m-1,d):new Date(today)};
const addressRow=(street,city,state,zip)=>[(street||'').split('\n')[0],[[city,state].filter(Boolean).join(', '),zip].filter(Boolean).join('  ')].filter(Boolean);

export default function ContactForm(props){
  const id=untrack(()=>props.id),creating=!id,src=untrack(()=>id&&contactById(id))||{},number=untrack(()=>props.number);
  const start={a_type:src.address?.type||'home'};
  for(const k of plain)start[k]=src[k]||'';
  // Contacts made elsewhere (the sample library) carry only a display name.
  if(src.first===undefined&&src.name){const parts=src.name.split(' ');start.last=parts.length>1?parts.pop():'';start.first=parts.join(' ')}
  for(const k of ['street','city','state','zip','country'])start['a_'+k]=src.address?.[k]||'';
  const numbers=numbersOf(src),mails=emailsOf(src);
  for(const {kind,number} of numbers)start['p_'+kind]=number;
  for(const [kind,address] of mails)start['e_'+kind]=address;
  if(number&&!start.p_mobile)start.p_mobile=number;
  const kinds=(all,have,must)=>all.filter(kind=>kind===must||have.includes(kind));
  const [v,setV]=createSignal(start),[phones,setPhones]=createSignal(kinds(phoneKinds,numbers.map(n=>n.kind),'mobile')),[emails,setEmails]=createSignal(kinds(emailKinds,mails.map(m=>m[0]),'personal'));
  const hasAddress=Object.keys(start).some(k=>k.startsWith('a_')&&k!=='a_type'&&start[k]);
  const [extras,setExtras]=createSignal(others.map(o=>o[0]).filter(k=>k==='address'?hasAddress:start[k]));
  const [stack,setStack]=createSignal([]),[kb,setKb]=createSignal(null),[fieldValue,setFieldValue]=createSignal(''),[caret,setCaret]=createSignal(0),[typeList,setTypeList]=createSignal(false),[dateText,setDateText]=createSignal('');
  let root,field,photoBack,snapshot,leaving;
  const set=(key,value)=>setV(x=>({...x,[key]:value}));
  const page=()=>stack().at(-1),has=name=>stack().includes(name);
  const fieldsOut=()=>{
    const x=v(),f={};
    for(const k of ['title','first','middle','last','suffix','nick','company','ringtone','textTone','photo'])f[k]=x[k].trim();
    f.phones=phones().map(kind=>[kind,(x['p_'+kind]||'').trim()]);f.emails=emails().map(kind=>[kind,(x['e_'+kind]||'').trim()]);
    for(const k of extras())f[k]=k==='address'?{street:x.a_street,city:x.a_city.trim(),state:x.a_state.trim(),zip:x.a_zip.trim(),country:x.a_country.trim(),type:x.a_type}:x[k].trim();
    return f;
  };
  const initial=untrack(()=>JSON.stringify(fieldsOut()));
  const canSave=()=>creating?Object.entries(v()).some(([k,x])=>x&&k!=='a_type'):JSON.stringify(fieldsOut())!==initial;
  const composed=()=>{const x=v();return fullName({title:x.title,first:x.first,middle:x.middle,last:x.last,suffix:x.suffix})};

  // The keyboard sits under the page body; a focused field is scrolled to 35px above its top.
  const unit=()=>root.clientWidth/480;
  function reveal(el,previous,margin=35){
    const body=el.closest('.cf-body'),bar=body.parentElement.querySelector('.cf-bar');if(!bar)return;
    const tall=Math.max(0,...[previous,kb()].filter(Boolean).map(k=>bareModes[k.mode]?339:408)),limit=bar.getBoundingClientRect().top-(tall+margin)*unit(),box=el.getBoundingClientRect();
    body.scrollTop+=box.bottom>limit?box.bottom-limit:Math.min(0,box.top-body.getBoundingClientRect().top);
  }
  function focusIn(event,mode,capitalize){
    const previous=kb();field=event.currentTarget;
    setKb({mode,capitalize});setFieldValue(field.value);setCaret(field.selectionStart);
    onSettled(()=>{if(field?.isConnected)reveal(field,previous)});
  }
  function closeKeyboard(){field?.blur();setKb(null)}
  function commit(a,b,text){
    field.setRangeText(text,a,b,'end');field.dispatchEvent(new Event('input',{bubbles:true}));
    setFieldValue(field.value);setCaret(field.selectionStart);
  }
  function edit(key){
    if(!field?.isConnected)return;
    let a=field.selectionStart,b=field.selectionEnd;
    if(key==='Enter'){
      if(field.tagName==='TEXTAREA')return commit(a,b,'\n');
      const all=[...field.closest('.cf-page').querySelectorAll('.cf-body input,.cf-body textarea')],next=all[all.indexOf(field)+1];
      return next?focusEnd(next):closeKeyboard();
    }
    if(key==='Backspace'&&a===b)a=Math.max(0,a-(Array.from(field.value.slice(0,a)).at(-1)?.length||0));
    commit(a,b,key==='Backspace'?'':key==='Space'?' ':key);
  }
  function grow(el){if(el.tagName==='TEXTAREA'){el.style.height='0';el.style.height=Math.max(48*unit(),el.scrollHeight+6*unit())+'px'}}
  const input=(key,label,mode,capitalize,multi)=>{
    const shared={'data-f':key,inputmode:'none',autocomplete:'off',spellcheck:false,get value(){return v()[key]||''},onFocus:e=>focusIn(e,mode,capitalize),onSelect:e=>setCaret(e.currentTarget.selectionStart),onInput:e=>{set(key,e.currentTarget.value);setFieldValue(e.currentTarget.value);setCaret(e.currentTarget.selectionStart);grow(e.currentTarget)}};
    return <label class="cf-field"><span>{label}</span>{multi?<textarea rows="1" ref={el=>requestAnimationFrame(()=>grow(el))} {...shared}/>:<input type="text" {...shared}/>}</label>;
  };
  // A field takes focus when it is tapped, not when it is pressed: a drag that starts on a field scrolls the page.
  function focusEnd(el){el.focus({preventScroll:true});el.setSelectionRange(el.value.length,el.value.length)}
  const focusField=key=>onSettled(()=>{const el=root.querySelector(`[data-f="${key}"]`);if(el)focusEnd(el)});

  const push=name=>{closeKeyboard();setTypeList(false);snapshot=v();setStack(s=>[...s,name])};
  const pop=()=>{closeKeyboard();setStack(s=>s.slice(0,-1))};
  const cancelPage=()=>{if(['name','address'].includes(page()))setV(snapshot);pop()};
  function addPhone(kind){
    if(!phones().includes(kind))setPhones(list=>phoneKinds.filter(k=>k===kind||list.includes(k)));
    setStack([]);focusField('p_'+kind);
  }
  function addEmail(kind){
    if(!emails().includes(kind))setEmails(list=>emailKinds.filter(k=>k===kind||list.includes(k)));
    setStack([]);focusField('e_'+kind);
  }
  function addOther(key){
    setStack([]);
    if(key==='address')return push('address');
    if(dateTitles[key]){setDateText(v()[key]||showDate(today));return push(key)}
    setExtras(list=>others.map(o=>o[0]).filter(k=>k===key||list.includes(k)));focusField(key);
  }
  function commitPage(){
    const key=page();
    closeKeyboard();
    if(key==='address'||dateTitles[key]){
      if(dateTitles[key])set(key,dateText());
      setExtras(list=>others.map(o=>o[0]).filter(k=>k===key||list.includes(k)));
    }
    pop();
  }
  // Save and cancel leave the form at once, even with the keyboard or a page open (state writes land after the call).
  function leave(run){
    closeKeyboard();setStack([]);leaving=true;
    try{run()}finally{leaving=false}
  }
  const save=()=>leave(()=>props.onSaved?.(props.onSave(fieldsOut(),id)));
  onSettled(()=>{
    props.registerBack?.(()=>{
      if(leaving)return false;
      if(has('photo')&&photoBack?.())return true;
      if(kb()){closeKeyboard();return true}
      if(typeList()){setTypeList(false);return true}
      if(stack().length){cancelPage();return true}
      return false;
    });
    const contact=attachControlContact(root,'.cf-add,.cf-photo,.cf-row,.cf-pick button,.cf-name,.cf-date,.app-command:enabled');
    return()=>{contact();props.registerBack?.(null)};
  });

  function Page(p){
    let body,mark;
    onSettled(()=>{
      let timer;
      const show=()=>{
        const h=body.clientHeight,c=body.scrollHeight;
        mark.style.cssText=`height:${h*h/c}px;--y:${body.scrollTop*h/c}px;opacity:${c>h?1:0}`;
        clearTimeout(timer);timer=setTimeout(()=>{mark.style.opacity=0},650);
      };
      body.addEventListener('scroll',show,{passive:true});
      const detach=attachNativeScroll(body,{appList:true,fields:true,clip:true,inputDelay:44,linearCoast:400});
      return()=>{clearTimeout(timer);body.removeEventListener('scroll',show);detach()};
    });
    return <section class={['cf-page',p.class]} aria-label={p.title} inert={p.inert}>
      <header class="cf-head"><p>{p.title}</p></header>
      <div class="cf-body" ref={body} onMouseDown={e=>{if(e.target.closest('input,textarea')&&!e.target.matches(':focus'))e.preventDefault()}} onClick={e=>{const el=e.target.closest('input,textarea')||e.target.closest('label')?.querySelector('input,textarea');if(el&&el!==document.activeElement){e.preventDefault();focusEnd(el)}}}><div>{p.children}</div></div><i class="cf-mark" ref={mark} aria-hidden="true"/>
      <footer class="cf-bar app-bar"><div class="app-bar-commands">
        <button class="app-command" aria-label={p.save?'Save':'Done'} disabled={p.disabled} onClick={p.ok}><span><Icon name={p.save?'save':'check'}/></span><small>{p.save?'save':'done'}</small></button>
        <button class="app-command" aria-label="Cancel" onClick={p.cancel}><span><Icon name="close"/></span><small>cancel</small></button>
      </div><button class="ellipsis" aria-label="More options" onClick={e=>e.currentTarget.parentElement.toggleAttribute('data-expanded')}>•••</button></footer>
    </section>;
  }
  const link=(label,run)=><button class="cf-add" onClick={run}><span class="cf-plus"><Icon name="plus"/></span><em>{label}</em></button>;
  const row=(label,value,run)=><button class="cf-row" onClick={run}><b>{label}</b><For each={[].concat(value)}>{line=><small>{line}</small>}</For></button>;
  function Picker(p){
    let scroller;
    onSettled(()=>attachNativeScroll(scroller,{appList:true}));
    return <section class="cf-page cf-pick" aria-label="ADD A FIELD"><header class="cf-head"><p>ADD A FIELD</p></header>
      <div class="cf-scroll" ref={scroller}><div><For each={p.items}>{item=><button onClick={()=>p.pick(item[0])}>{item[1]}</button>}</For></div></div></section>;
  }

  return <section class="cf" aria-label={creating?'New contact':'Edit contact'} ref={el=>{root=el}} style={{'--cf-kb':kb()?bareModes[kb().mode]?'70.625cqw':'85cqw':'0px'}}>
    <Page class="cf-main" title={creating?'NEW MICROSOFT ACCOUNT CONTACT':'EDIT MICROSOFT ACCOUNT CONTACT'} save ok={save} disabled={!canSave()} cancel={()=>leave(props.onBack)} inert={stack().length>0}>
      <button class="cf-photo" aria-label="add photo" style={v().photo?{'background-image':`url(${v().photo})`}:{}} onClick={()=>push('photo')}>{!v().photo&&'add photo'}</button>
      <div class="cf-field"><span>Name</span><button class="cf-input cf-name" aria-label="Name" onClick={()=>push('name')}><span>{composed()}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0V24M0 12H24"/></svg></button></div>
      <For each={phones()}>{kind=>input('p_'+kind,phoneLabel(kind),'phone')}</For>
      {link('phone',()=>{closeKeyboard();setStack(['phone'])})}
      <For each={emails()}>{kind=>input('e_'+kind,emailLabel(kind),'email')}</For>
      {link('email',()=>{closeKeyboard();setStack(['email'])})}
      <Show when={v().ringtone} fallback={link('ringtone',()=>push('ringtone'))}>{row('ringtone',v().ringtone,()=>push('ringtone'))}</Show>
      <Show when={v().textTone} fallback={link('text tone',()=>push('texttone'))}>{row('text tone',v().textTone,()=>push('texttone'))}</Show>
      <For each={others}>{([key,label])=><Show when={extras().includes(key)}>{
        key==='address'?row(v().a_type+' address',addressRow(v().a_street,v().a_city,v().a_state,v().a_zip),()=>push('address'))
        :dateTitles[key]?row(label,v()[key],()=>{setDateText(v()[key]);push(key)})
        :input(key,inline[key][0],inline[key][1],inline[key][2])}</Show>}</For>
      {link('other',()=>{closeKeyboard();setStack(['other'])})}
    </Page>
    <Show when={has('name')}><Page title="EDIT NAME" inert={page()!=='name'} ok={()=>{closeKeyboard();pop()}} cancel={cancelPage}><For each={nameFields}>{([key,label,mode,capitalize])=>input(key,label,mode,capitalize)}</For></Page></Show>
    <Show when={has('address')}><Page title="EDIT ADDRESS" inert={page()!=='address'} ok={commitPage} cancel={cancelPage}>
      <For each={addressFields}>{([key,label,mode,capitalize])=>input('a_'+key,label,mode,capitalize,key==='street')}</For>
      <div class="cf-field"><span>Address type</span>
        <Show when={typeList()} fallback={<button class="cf-input cf-type" onClick={e=>{closeKeyboard();setTypeList(true);const box=e.currentTarget.closest('.cf-field');onSettled(()=>reveal(box,null,11))}}>{v().a_type}</button>}>
          <div class="cf-types" role="listbox" aria-label="Address type"><For each={['home','work','other']}>{type=><button role="option" aria-selected={String(v().a_type===type)} onClick={()=>{set('a_type',type);setTypeList(false)}}>{type}</button>}</For></div>
        </Show></div>
    </Page></Show>
    <For each={Object.keys(dateTitles)}>{key=><Show when={has(key)}><Page title={dateTitles[key]} inert={page()!==key} ok={commitPage} cancel={cancelPage}>
      <button class="cf-date" aria-label="Date" onClick={()=>push('choose')}>{dateText()}</button></Page></Show>}</For>
    <Show when={has('phone')}><Picker items={phoneKinds.slice(1).map(k=>[k,k])} pick={addPhone}/></Show>
    <Show when={has('email')}><Picker items={emailKinds.slice(1).map(k=>[k,k])} pick={addEmail}/></Show>
    <Show when={has('other')}><Picker items={others.filter(o=>!extras().includes(o[0]))} pick={addOther}/></Show>
    <Loading>
      <Show when={has('ringtone')}><TonePicker defaultRow selected={v().ringtone||'Default'} commit={name=>{set('ringtone',name);pop()}}/></Show>
      <Show when={has('texttone')}><TonePicker reminders defaultRow selected={v().textTone||'Default'} commit={name=>{set('textTone',name);pop()}}/></Show>
      <Show when={has('choose')}><DatePicker value={parseDate(dateText())} title="CHOOSE DATE" onCommit={date=>{setDateText(showDate(date));pop()}} onCancel={pop}/></Show>
      <ChoosePicture active={has('photo')} overlay crop onPick={url=>{set('photo',url);pop()}} onCancel={pop} registerBack={fn=>{photoBack=fn}} onNotice={props.onNotice}/>
    </Loading>
    <Show when={kb()}><div class="cf-kb"><Keyboard mode={kb().mode} capitalize={kb().capitalize} value={fieldValue()} caret={caret()} onKey={edit} enterLabel="Enter"/></div></Show>
  </section>;
}
