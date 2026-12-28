import {createSignal} from 'solid-js';

const key='wp81.browser.ui',link=document.querySelector('link[rel="icon"]'),original=link?.href;
const roomy=matchMedia('(min-width:900px) and (hover:hover) and (pointer:fine)');
export const [desktop,setDesktop]=createSignal(roomy.matches);
roomy.addEventListener('change',()=>setDesktop(roomy.matches));
function stored(){try{return JSON.parse(localStorage.getItem(key))}catch{}}
/** Settings > browser: whether the tab icon and the browser's own bars follow the accent. */
export const [browserUi,setBrowserUi]=createSignal({icon:true,bars:false,...stored()});
export function toggleBrowserUi(name){
  const next={...browserUi(),[name]:!browserUi()[name]};
  setBrowserUi(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{}
}
let source,wanted;
export function tintBrowser([accent,{icon,bars}]){
  document.documentElement.style.setProperty('--phone-accent',accent);
  document.querySelector('meta[name="theme-color"]').content=bars?accent:'#000000';
  if(!link)return;
  wanted=icon&&accent;
  if(!icon){link.href=original;return}
  // The tab icon is the flying flag on a circle; recolour the circle with the picked accent.
  (source??=fetch(original).then(r=>r.text())).then(svg=>{
    if(wanted===accent)link.href='data:image/svg+xml,'+encodeURIComponent(svg.replace(/(<circle[^>]*fill=")[^"]*/,`$1${accent}`));
  },()=>{});
}
