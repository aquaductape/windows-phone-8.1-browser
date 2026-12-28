import {createSignal} from 'solid-js';
import {accents} from './phone-preferences.js';
import './phone-frame.css';
// Desktop only, loaded on demand. Each frame in public/native/frames is traced from a product photo in that photo's own pixels:
// `size` is its drawing, `body` the case width and `mm` the real one, so every model keeps its true size beside the others.
// `screen` is x, y and width; `keys` the Back, Start and Search centres, their height and the glyph box. Only the 630
// draws its keys on the display, below its apps; the others print them on the glass. `side` places the
// keys on the right edge: where it is, then the top and bottom of each;
// the 610's drawing has a matte cap and a grey rim of its own for black paint;
// hidden keys also come out for a pointer anywhere from `reach`.
export const models={
 520:{size:[1121,2075],body:1094,mm:64,side:{x:1106,reach:1018,volume:[440,700],power:[846,1000],camera:[1546,1680]},screen:[107,240,905],keys:[193,560,927,1863,117]},
 610:{size:[1054,2000],body:1037,mm:62,side:{x:1045,volume:[371,733],power:[945,1037],camera:[1542,1646]},screen:[110,234,824],keys:[224.5,522.5,822,1689,77],old:true},
 630:{size:[1272,2437],body:1239,mm:66.7,side:{x:1256,reach:1160,volume:[468,894],power:[1147,1375]},screen:[119,289,1036],keys:[237,636,1035,2140,127],own:'extend'},
 800:{size:[1246,2344],body:1217,mm:61.2,side:{x:1228,volume:[416,794],power:[867,1066],camera:[1734,1932]},screen:[134,316,972],keys:[276.4,623.5,974.4,2001.8,108.5],old:true},
 820:{size:[1340,2381],body:1304,mm:68.5,side:{x:1318,volume:[465,832],power:[1057,1233],camera:[1744,1920]},screen:[122,232,1080],keys:[257,664,1072,2173,119]},
 822:{size:[1277.6,2337.6],body:1241.8,mm:68.4,side:{x:1251,volume:[388,750],power:[885,1047],camera:[1749,1910]},screen:[114,213.6,1029.6],keys:[261.6,630.2,1000.8,2057.8,114]},
 900:{size:[1218,2250],body:1202.4,mm:68.5,side:{x:1203,volume:[545,877],power:[980,1153],camera:[1525,1699]},screen:[103,305,998],keys:[249.8,603.5,954,2056.5,79],old:true,print:'grey'},
 920:{size:[1350,2425],body:1282,mm:70.8,side:{x:1308,volume:[474,836],power:[1007,1186],camera:[1840,2022]},screen:[131,215,1067],keys:[243.5,666,1089,2106,123]},
 1020:{size:[1146,2080],body:1119.5,mm:71.4,side:{x:1125,volume:[322,611],power:[834,982],camera:[1543,1692]},screen:[101.5,208,928],keys:[229,566,903,1834,106]}
};
export const paints={'close to accent':'var(--phone-close)','match accent color':'var(--phone-accent)',black:'#363537',white:'#f1f1f1',grey:'#8b8d90',yellow:'#f0e62e',red:'#e04535',magenta:'#e8386a',green:'#52b956',cyan:'#25ade0'};
// Polycarbonate shell counterparts in `accents` order; the five Lumia paints reuse `paints[name]`.
const extra='a3d92b  269a49 2ab7b0  4b7bf0 7642eb b549eb f583c9  b32e44  fb7d28 f3b928  92693e 779674 728695 89719b 968a5e'.split(' ');
export const syncClose=color=>{const i=accents.findIndex(([,hex])=>hex===color);root.style.setProperty('--phone-close',paints[accents[i]?.[0]]||'#'+(extra[i]||'4b7bf0'))};
export const places={'':'default',glass:'printed on glass',inside:'inside screen',extend:'extends screen',slim:'extends, slim bar'};
// How the keys look when printed on the glass; the 900's own are grey.
export const glasses={bright:'regular bright',grey:'grey',see:'see-through'};
export const glassOf=({model,glass})=>glasses[glass]?glass:models[model].print||'bright';
export const placeOf=({model,keys})=>keys||models[model].own||'glass';
const key='wp81.phone.frame',root=document.documentElement;
let chosen={model:'',keys:'',angled:false,paint:'close to accent'},shown='',allowed=false,request=0;
try{chosen={...chosen,...JSON.parse(localStorage.getItem(key))}}catch{}
if(!models[chosen.model])chosen.model='';
if(!places[chosen.keys])chosen.keys='';
if(!paints[chosen.paint])chosen.paint='close to accent';
export const [choice,setChoice]=createSignal(chosen),[framed,setFramed]=createSignal('');
/** Changes the model, the paint, the place of the keys, their print or, on the Lumia 800, their icons. */
export function choose(change){
 chosen={...chosen,...change};setChoice(chosen);
 try{localStorage.setItem(key,JSON.stringify(chosen))}catch{}
 show();
}

const frame=document.createElement('div');
frame.className='phone-frame';frame.ariaHidden='true';

function layout(){
 const model=models[shown];if(!model)return;
 const {size:[w,h],body,mm,screen:[x,y,width],keys:[back,start,search,row,glyph],own='glass'}=model,place=placeOf(chosen);
 // The tallest model fills the window at most; a 4.5 inch display is never wider than the phone's 480 pixels.
 const pixels=Math.min(8.16,(innerHeight-32)/130.8,(innerWidth-32)/75)*mm/body,screen=Math.round(width*pixels),unit=screen/width;
 const left=Math.round((innerWidth-w*unit)/2+x*unit),top=Math.round((innerHeight-h*unit)/2+y*unit),display=Math.round(screen*5/3);
 // Centred on the printed keys, but never over the display, whose app bars need their own taps.
 const even=v=>Math.round(v/2)*2,glass=place==='glass',line=Math.round((row-y)*unit)-display;
 // An extended screen reaches down to where the print would be, then only so far below it; the 630's is its real one.
 // `slim` is that same screen with the low bar, and the apps take what is left.
 const low=even(screen*.1125),tall=own==='glass'?line+Math.round(Math.min(line,screen*.095)):low,grown=place==='extend'&&own==='glass';
 const bar=glass?even(Math.min(screen*.18,2*line)):place==='extend'?tall:low;
 const height=place==='inside'?display-low:place==='slim'?display+tall-low:display,barTop=top+height+(glass?line-bar/2:0);
 root.dataset.keys=place;root.dataset.glass=glassOf(chosen);
 const values={x:left,y:top,w:screen,h:height,'art-x':left-x*unit,'art-y':top-y*unit,'art-w':w*unit,'art-h':h*unit,'bar-y':barTop,'bar-h':bar,line:grown?line:bar/2,
  // Whole pixels keep the glyphs' edges crisp.
  back:Math.round((back-x)*unit),start:Math.round((start-x)*unit),search:Math.round((search-x)*unit),glyph:even(glyph*unit)};
 for(const name in values)root.style.setProperty('--frame-'+name,values[name]+'px');
}
export async function show(on=allowed){
 allowed=!!on;
 const wanted=allowed?chosen.model:'',turn=++request;
 frame.style.setProperty('--paint',paints[chosen.paint]);frame.dataset.paint=chosen.paint;
 root.toggleAttribute('data-angled',!!models[wanted]?.old&&chosen.angled);
 if(wanted===shown){layout();return}
 let art='';
 if(wanted){
  try{const response=await fetch(`/native/frames/lumia-${wanted}.svg`);if(response.ok)art=await response.text()}catch{}
  if(turn!==request)return;
 }
 shown=art?wanted:'';frame.innerHTML=art;setFramed(shown);
 if(shown){root.dataset.frame=shown;layout()}else delete root.dataset.frame;
}
// Behind the phone, so the app keeps every touch.
document.body.prepend(frame);
addEventListener('resize',layout);
