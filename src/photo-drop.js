// Dropping image files anywhere on the page adds them to the Uploads album (photo-library.js, loaded on the first drop).
// Text fields keep the browser's own handling. Non-image files are ignored, and any file drop is stopped from
// navigating the tab away from the phone. The cue is a thin accent outline around the display while images are over it.
const files=e=>!!e.dataTransfer?.types?.includes('Files');
const images=e=>[...(e.dataTransfer?.items||[])].some(item=>item.kind==='file'&&(!item.type||item.type.startsWith('image/')));
const field=e=>e.target instanceof Element&&!!e.target.closest('input,textarea,[contenteditable="true"]');

export function attachPhotoDrop(phone){
 let depth=0,cue;
 const show=on=>{
  if(on===!!cue)return;
  if(on){cue=document.createElement('i');cue.className='photo-drop-cue';cue.style.cssText='position:absolute;inset:0;z-index:40;box-sizing:border-box;border:.416667cqw solid var(--accent);pointer-events:none';phone.append(cue)}
  else{cue.remove();cue=null}
 };
 const enter=e=>{if(files(e)&&!field(e)){depth++;show(images(e))}};
 const over=e=>{if(files(e)&&!field(e)){e.preventDefault();e.dataTransfer.dropEffect=images(e)?'copy':'none'}};
 const leave=e=>{if(files(e)){depth=Math.max(0,depth-1);if(!depth)show(false)}};
 const drop=e=>{
  if(!files(e)||field(e))return;
  e.preventDefault();depth=0;show(false);
  const added=[...e.dataTransfer.files].filter(file=>file.type.startsWith('image/'));
  if(added.length)import('./photo-library.js').then(library=>library.addPhotos(added));
 };
 const events={dragenter:enter,dragover:over,dragleave:leave,drop};
 for(const [name,handler] of Object.entries(events))document.addEventListener(name,handler);
 return ()=>{for(const [name,handler] of Object.entries(events))document.removeEventListener(name,handler);show(false)};
}
