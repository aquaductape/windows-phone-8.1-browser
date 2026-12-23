import {createSignal,onSettled,Show} from 'solid-js';
import Keyboard from './Keyboard.jsx';

// The on-screen keyboard for a page's own fields. Spread bind(settings, onInput) on each field: it keeps its caret,
// selection and physical keyboard, but inputmode="none" keeps the device keyboard closed. While a field has focus,
// active() holds its settings: mode, capitalize, paste (show the Paste key) and enter (replaces the default Enter,
// which closes a single-line field and adds a line to a textarea or a contenteditable document). onOpen(field) runs
// once the keyboard is on screen, onClose after it goes.
const editable=el=>el.isContentEditable||el.matches('input,textarea');
const prefix=text=>text.match(/[\p{L}\p{M}'’]+$/u)?.[0]||'';
export function createFieldKeyboard(options={}){
  const [active,setActive]=createSignal(null),[value,setValue]=createSignal(''),[caret,setCaret]=createSignal(0);
  let field=null,watching=false,listening=false,pressedOutside=false;
  const rich=()=>!!field?.isContentEditable;
  // A document field reports only the text from the start of the caret's block, which is all case and suggestions need.
  function sync(){
    if(!field)return;
    if(!rich()){setValue(field.value);setCaret(field.selectionStart??field.value.length);return}
    const selection=getSelection(),node=selection.focusNode;
    if(!node||!field.contains(node))return;
    const block=(node.nodeType===1?node:node.parentElement).closest('p,li,td,th,h1,h2,h3,h4,h5,h6'),range=document.createRange();
    range.setStart(block&&field.contains(block)?block:field,0);range.setEnd(node,selection.focusOffset);
    const text=range.toString();setValue(text);setCaret(text.length);
  }
  function watch(on){if(on!==watching)document[on?'addEventListener':'removeEventListener']('selectionchange',sync);watching=on}
  // Like Calendar, a tap that starts and ends away from the fields closes the keyboard. The keyboard, the app bar and
  // the navigation bar keeps it: the Back button closes it through the page's own Back handler.
  const keeps=target=>target?.closest?.('.soft-keyboard,[data-soft-keyboard],.app-bar,.navigation-bar')||target?.closest?.('label')?.querySelector('[data-soft-keyboard]');
  const press=event=>{pressedOutside=event.isPrimary&&!keeps(event.target)};
  const tap=event=>{if(pressedOutside&&!keeps(event.target))close();pressedOutside=false};
  function listen(on){
    if(on===listening)return;listening=on;pressedOutside=false;
    const method=on?'addEventListener':'removeEventListener';
    document[method]('pointerdown',press,true);document[method]('click',tap,true);
  }
  function open(el,settings){field=el;watch(rich());listen(true);setActive(settings);sync();onSettled(()=>{if(field===el)options.onOpen?.(el)})}
  function close(){
    const el=field;if(!el&&!active())return;
    field=null;watch(false);listen(false);setActive(null);
    if(el&&document.activeElement===el)el.blur();
    options.onClose?.();
  }
  function commit(a,b,text){field.setRangeText(text,a,b,'end');field.dispatchEvent(new Event('input',{bubbles:true}));sync()}
  // Document edits go through the browser's editing commands, which need the document focused.
  function command(name,text){if(document.activeElement!==field)field.focus({preventScroll:true});document.execCommand(name,false,text);sync()}
  function key(name){
    if(!field?.isConnected)return close();
    if(name==='Enter'){
      if(active()?.enter)return active().enter(field);
      if(rich())return command('insertParagraph');
      return field.tagName==='TEXTAREA'?commit(field.selectionStart,field.selectionEnd,'\n'):close();
    }
    if(rich())return name==='Backspace'?command('delete'):command('insertText',name==='Space'?' ':name);
    let a=field.selectionStart,b=field.selectionEnd;
    if(name==='Backspace'&&a===b)a=Math.max(0,a-(Array.from(field.value.slice(0,a)).at(-1)?.length||0));
    commit(a,b,name==='Backspace'?'':name==='Space'?' ':name);
  }
  // A suggestion replaces the word at the caret and adds a space.
  function word(next){
    if(!field?.isConnected)return;
    if(rich()){
      const selection=getSelection();
      for(const _ of Array.from(prefix(value())))selection.modify('extend','backward','character');
      return command('insertText',next+' ');
    }
    const text=field.value,a=field.selectionStart,b=field.selectionEnd,start=prefix(text.slice(0,a)).length;
    const end=b+(text.slice(b).match(/^[\p{L}\p{M}'’]+/u)?.[0]||'').length;
    commit(a-start,end,next+(text[end]===' '?'':' '));
  }
  async function paste(){
    const el=field;let text;
    try{text=await navigator.clipboard.readText()}catch{return}
    if(el!==field||!el?.isConnected)return;
    if(rich())command('insertText',text);else commit(el.selectionStart,el.selectionEnd,text);
  }
  const bind=(settings,onInput)=>({inputmode:'none',autocomplete:'off',spellcheck:false,'data-soft-keyboard':'',
    onFocus:e=>{if(editable(e.currentTarget))open(e.currentTarget,settings)},
    onSelect:e=>{if(e.currentTarget===field)sync()},
    onInput:e=>{onInput?.(e);if(e.currentTarget===field)sync()},
    onKeyDown:e=>{if(e.key==='Enter'&&e.currentTarget===field&&e.currentTarget.tagName==='INPUT'){e.preventDefault();key('Enter')}}});
  onSettled(()=>()=>{watch(false);listen(false)});
  return {active,value,caret,open,close,key,word,paste,bind,field:()=>field};
}

// How far a page pans up, in cqw, so the field's bottom clears the keyboard by `margin` native pixels.
export function clearance(field,board,margin=15){
  const width=board.getBoundingClientRect().width;
  return width?Math.max(0,(field.getBoundingClientRect().bottom-board.getBoundingClientRect().top)*100/width+margin/4.8):0;
}

export function FieldKeyboard(props){
  const kb=props.keyboard;
  return <Show when={kb.active()}>{settings=><div class={props.class} ref={props.ref}>
    <Keyboard mode={settings().mode||'text'} capitalize={settings().capitalize} value={kb.value()} caret={kb.caret()} onKey={kb.key}
      onWord={settings().mode==='phone'?undefined:kb.word} onPaste={settings().paste?kb.paste:undefined} enterLabel="Enter"/>
  </div>}</Show>;
}
