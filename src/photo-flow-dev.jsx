import {createSignal,onSettled,Show} from 'solid-js';
import ChoosePicture from './ChoosePicture.jsx';

// Development-only host for ChoosePicture (?inspect=photo-flow), wired the way a form would use it:
// an overlay, the Back handler in registerBack, and the picked/cropped url handed back to the page.
// ?plain omits onNotice, so Camera shows its own message.
export default function PhotoFlowDev(props){
 const [open,setOpen]=createSignal(null),[result,setResult]=createSignal('');
 let flowBack;const plain=new URLSearchParams(location.search).has('plain');
 onSettled(()=>{props.registerBack(()=>flowBack?.()||false);return ()=>props.registerBack(null)});
 return <div class="photo-flow-dev" style={{padding:'0 5cqw'}}>
  <h1>photo flow</h1>
  <button onClick={()=>setOpen('crop')}>choose and crop</button><br/><button onClick={()=>setOpen('pick')}>choose only</button>
  <Show when={result()}><p><img data-testid="result" src={result()} alt="Chosen picture" style={{width:'40cqw',height:'40cqw','object-fit':'cover'}}/></p></Show>
  <ChoosePicture active={open()!==null} overlay crop={open()==='crop'} onNotice={plain?undefined:props.onNotice} registerBack={fn=>{flowBack=fn}}
   onPick={url=>{setResult(url);setOpen(null)}} onCancel={()=>setOpen(null)}/>
 </div>;
}
