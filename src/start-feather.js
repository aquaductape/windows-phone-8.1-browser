import {playNativeSequence} from './motion-player.js';
import {interpolateSample} from './motion-math.js';
import returning,{home as homeReturning} from './start-return-data.js';

const turnDuration=230,selectedHold=129,diagonal=.25415;
const startLead={people:295,phone:187,music:201};
const exponential=t=>Math.expm1(10*Math.max(0,Math.min(1,t)))/Math.expm1(10);

function featherPlane(progress,frame=0){
  const p=Math.max(0,Math.min(1,progress)),angle=p*Math.PI/2,g=-Math.sin(angle)/1600;
  return [frame,p<1?1:0,Math.cos(angle)+240*g,0,-80*p,400*g,1,0,g,0];
}

/** Fresh native camera and timing, evaluated against the current tile layout. */
export function playStartFeather(kind,options={}){
  const incoming=kind==='back'||kind==='home',lead=startLead[kind]??201;
  const sequence=[0,incoming?550:lead+turnDuration+selectedHold,{tiles:null},1000];
  const duration=sequence[1];
  const sample=(time,plane)=>{
    if(plane.arrow)return [time,incoming?Math.min(1,time/40):time<duration-40?1:0,1,0,0,0,1,0,0,0];
    if(incoming){
      const [,opacity,a,c,e,g]=interpolateSample(kind==='home'?homeReturning:returning,time-plane.delay);
      return [time,opacity,a,0,c,400*g,e,400*(1-e),g,0];
    }
    const phase=time-lead+(plane.selected?-selectedHold:plane.advance);
    return featherPlane(exponential(phase/turnDuration),time);
  };
  const prepare=(planes,{screen,scale})=>{
    const tiles=planes.filter(p=>!p.element.matches('.native-all-apps'));
    const visible=tiles.filter(({box})=>box.top<screen.bottom&&box.bottom>screen.top);
    const scores=(visible.length?visible:tiles).map(({box})=>(box.left-screen.left+box.top-screen.top)/scale);
    const min=Math.min(...scores);
    // Native incoming columns/rows have distinct arrival clocks. Reference the
    // furthest diagonal tile; a small tile wins a tie (default OneNote). Signed
    // delays preserve the few earlier planes instead of freezing them together.
    const candidates=visible.length?visible:tiles;
    const reference=candidates.reduce((a,b)=>{
      const sa=a.box.left+a.box.top,sb=b.box.left+b.box.top;
      return sb>sa+.1||Math.abs(sb-sa)<.1&&b.box.width*b.box.height<a.box.width*a.box.height?b:a;
    },candidates[0]);
    const arrival=box=>((box.left-screen.left)*22+(box.top-screen.top)*25)/(111*scale);
    const epoch=reference?arrival(reference.box):0;
    if(incoming)sequence[1]=tiles.length?350+Math.max(0,...candidates.map(p=>epoch-arrival(p.box))):40;
    for(const plane of planes){
      plane.arrow=plane.element.matches('.native-all-apps');
      const score=(plane.box.left-screen.left+plane.box.top-screen.top)/scale;
      plane.selected=plane.element.classList.contains(`native-start-${kind}`);
      plane.advance=diagonal*(score-min);
      plane.delay=epoch-arrival(plane.box);
    }
    options.prepare?.(planes,{screen,scale});
  };
  sequence[2].tiles=sample;
  const frame=options.time===undefined?undefined:options.time;
  const cancel=playNativeSequence(sequence,()=>'.native-start-tile,.native-all-apps',{...options,frame,prepare});
  cancel.blackDuration=({music:28,people:70,phone:76})[kind]??33;
  return cancel;
}
