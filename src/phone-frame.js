import './phone-frame.css';
// Desktop only, loaded on demand. Each frame in public/native/frames is traced from a product photo in that photo's own pixels:
// `size` is its drawing, `body` the case width and `mm` the real one, so every model keeps its true size beside the others.
// `screen` is x, y and width; `keys` the Back, Start and Search centres, their height and the glyph box. Only the 630
// draws its keys on the display; the others print them on the glass.
export const models={
 520:{size:[1121,2075],body:1094,mm:64,screen:[107,240,905],keys:[193,560,927,1863,117]},
 630:{size:[1272,2437],body:1239,mm:66.7,screen:[119,289,1036],keys:[237,636,1035,0,127]},
 800:{size:[1246,2344],body:1217,mm:61.2,screen:[134,316,972],keys:[276.4,623.5,974.4,2001.8,108.5]},
 820:{size:[1340,2381],body:1304,mm:68.5,screen:[122,232,1080],keys:[257,664,1072,2173,119]},
 920:{size:[1350,2425],body:1282,mm:70.8,screen:[131,215,1067],keys:[243.5,666,1089,2106,123]},
 1020:{size:[1146,2080],body:1119.5,mm:71.4,screen:[101.5,208,928],keys:[229,566,903,1834,106]}
};
const paints={'match accent color':'var(--phone-accent)',black:'#363537',white:'#f1f1f1',grey:'#8b8d90',yellow:'#f0e62e',red:'#e04535',magenta:'#e8386a',green:'#52b956',cyan:'#25ade0'};
const key='wp81.phone.frame',root=document.documentElement,desktop=matchMedia('(min-width:900px) and (hover:hover) and (pointer:fine)');
let choice={model:'',paint:'match accent color'},shown='',request=0;
try{choice={...choice,...JSON.parse(localStorage.getItem(key))}}catch{}
if(!models[choice.model])choice.model='';
if(!paints[choice.paint])choice.paint='match accent color';

const frame=document.createElement('div'),menu=document.createElement('form');
frame.className='phone-frame';frame.ariaHidden='true';
menu.className='frame-menu';
menu.innerHTML=`<label>phone model<select name="model"><option value="">screen only</option>${Object.keys(models).map(name=>`<option value="${name}">Lumia ${name}</option>`).join('')}</select></label>
<fieldset><legend>paint</legend>${Object.entries(paints).map(([name,color])=>`<input type="radio" name="paint" value="${name}" aria-label="${name}" title="${name}" ${color[0]==='#'?`style="background:${color}"`:'class="live"'}>`).join('')}</fieldset>`;

function layout(){
 const model=models[shown];if(!model)return;
 const {size:[w,h],body,mm,screen:[x,y,width],keys:[back,start,search,row,glyph]}=model;
 // The tallest model fills the window at most; a 4.5 inch display is never wider than the phone's 480 pixels.
 const pixels=Math.min(8.16,(innerHeight-32)/130.8)*mm/body,screen=Math.round(width*pixels),unit=screen/width;
 const left=Math.round((innerWidth-w*unit)/2+x*unit),top=Math.round((innerHeight-h*unit)/2+y*unit),height=Math.round(screen*5/3);
 // Centred on the printed keys, but never over the display, whose app bars need their own taps.
 const even=v=>Math.round(v/2)*2,line=Math.round((row-y)*unit)-height,bar=even(row?Math.min(screen*.18,2*line):screen*.1125),barTop=top+height+(row?line-bar/2:0);
 const values={x:left,y:top,w:screen,h:height,'art-x':left-x*unit,'art-y':top-y*unit,'art-w':w*unit,'art-h':h*unit,'bar-y':barTop,'bar-h':bar,
  // Whole pixels keep the glyphs' edges crisp.
  back:Math.round((back-x)*unit),start:Math.round((start-x)*unit),search:Math.round((search-x)*unit),glyph:even(glyph*unit)};
 for(const name in values)root.style.setProperty('--frame-'+name,values[name]+'px');
}
async function show(){
 const wanted=desktop.matches?choice.model:'',turn=++request;
 menu.hidden=!desktop.matches;menu.elements.model.value=choice.model;menu.elements.paint.value=choice.paint;
 menu.querySelector('fieldset').hidden=!choice.model;
 frame.style.setProperty('--paint',paints[choice.paint]);
 if(wanted===shown)return;
 let art='';
 if(wanted){
  try{const response=await fetch(`/native/frames/lumia-${wanted}.svg`);if(response.ok)art=await response.text()}catch{}
  if(turn!==request)return;
 }
 shown=art?wanted:'';frame.innerHTML=art;
 if(shown){root.dataset.frame=shown;layout()}else delete root.dataset.frame;
}
menu.addEventListener('change',()=>{
 choice={model:menu.elements.model.value,paint:menu.elements.paint.value};
 try{localStorage.setItem(key,JSON.stringify(choice))}catch{}
 show();
});
// Behind the phone, so the app keeps every touch.
document.body.prepend(frame);document.body.append(menu);
desktop.addEventListener('change',show);addEventListener('resize',layout);
show();
