/**
 * Browser photo library: the camera, drag and drop, the Photos hub and the CHOOSE PICTURE page share it.
 *
 * A photo is {id, url, album, addedAt, kind, favorite, alt, blob?}.
 *  - kind 'camera' (taken with the webcam, album Camera Roll), 'dropped' (image file dropped on the phone,
 *    album Uploads) or 'mock'.
 *  - Photos added at run time (camera, drop) are stored in IndexedDB (`wp81-photos`) and survive a
 *    reload; if IndexedDB is unavailable (private mode, blocked) they stay in memory for the session.
 *    Dropped photos stored earlier in the Camera Roll are moved to Uploads when they are loaded.
 *  - The 12 generated mock photos (public/media/mock, tools/generate-mock-photos.py) are never stored.
 *    They are listed by the CHOOSE PICTURE page; the Photos hub shows them only with ?demo=photos,
 *    so Photos keeps its empty "Snap some pictures" state by default.
 *  - The 16 generated Backgrounds (public/media/backgrounds) are a separate fixed set, `backgroundPhotos`.
 *    Only the Start background picker (Photos `backgrounds`) lists them, as an album of their own.
 *
 * Reactive accessors (use inside JSX/effects): photos() what the Photos hub lists, chooserPhotos() what
 * the chooser lists, userPhotos() only run-time photos. `subscribe(fn)` is the non-Solid equivalent:
 * fn(userPhotos) is called after every change; it returns an unsubscribe function.
 */
import {createSignal} from 'solid-js';
import {setPhotoCount} from './photo-count.js';

export const mockVisible=new URLSearchParams(location.search).get('demo')==='photos';
const day=864e5,epoch=Date.UTC(2026,10,1);
// [file, album, favorite, alt]
const mock=[
 ['person-amara','People',1,'Illustration of a smiling person with curly dark hair and a yellow top'],
 ['person-liam','People',0,'Illustration of a person with short brown hair, glasses and a blue top'],
 ['person-mei','People',0,'Illustration of a person with long black hair and a red top'],
 ['person-omar','People',1,'Illustration of a bearded person with short black hair and a green top'],
 ['person-sofia','People',0,'Illustration of a person with auburn hair in a bun and a white top'],
 ['person-kenji','People',0,'Illustration of a person with black hair and a grey hoodie'],
 ['scene-mountains','Scenery',0,'Illustration of snowy mountains at sunrise'],
 ['scene-lake','Scenery',1,'Illustration of a mountain lake at dusk'],
 ['scene-skyline','Scenery',0,'Illustration of a city skyline at dusk'],
 ['scene-forest','Scenery',0,'Illustration of a misty pine forest'],
 ['scene-beach','Scenery',0,'Illustration of a palm tree on a sunny beach'],
 ['scene-meadow','Scenery',0,'Illustration of green hills and wildflowers'],
];
export const mockPhotos=mock.map(([file,album,favorite,alt],i)=>({id:'mock-'+file,url:`/media/mock/${file}.webp`,album,addedAt:epoch-i*day,kind:'mock',favorite:!!favorite,alt}));
// [file, alt]
const backgrounds=[
 ['concrete','Grey concrete wall with a long crack'],
 ['teal-fabric','Teal woven fabric'],
 ['yellow-scribble','Yellow cloth with a looping scribble pattern'],
 ['red-silk','Folds of red silk'],
 ['glass-marbles','Colourful glass marbles'],
 ['green-stalks','Bright green stalks on black'],
 ['yellow-leaf','Yellow leaves on a soft blue-grey backdrop'],
 ['orange-blades','Vertical orange blades'],
 ['purple-berries','Purple berries on a blurred green backdrop'],
 ['blue-lamp','Chrome lamp with a blue lens on rusty orange'],
 ['bronze-knocker','Bronze door knocker ring'],
 ['green-waves','Rippled green-blue water'],
 ['green-leaves','Large green leaves'],
 ['red-foliage','Red foliage on a warm grey backdrop'],
 ['orange-moon','A huge orange sphere on a dark sky'],
 ['golden-grass','Golden grass against a pale sky'],
];
export const backgroundPhotos=backgrounds.map(([file,alt])=>({id:'background-'+file,url:`/media/backgrounds/${file}.webp`,album:'Backgrounds',kind:'background',favorite:false,alt}));

const [user,setUser]=createSignal([]);
const listeners=new Set();
let items=[];
export const userPhotos=user;
export const photos=()=>mockVisible?[...user(),...mockPhotos]:user();
export const chooserPhotos=()=>[...user(),...mockPhotos];
export const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn)};
function publish(){
 const next=items.slice();
 setUser(next);setPhotoCount(next.length+(mockVisible?mockPhotos.length:0));
 listeners.forEach(fn=>fn(next));
}

// IndexedDB is best-effort: every failure falls back to the in-memory list.
let opened;
const open=()=>opened||=new Promise((ok,fail)=>{
 if(!globalThis.indexedDB)return fail(new Error('IndexedDB unavailable'));
 const request=indexedDB.open('wp81-photos',1);
 request.onupgradeneeded=()=>request.result.createObjectStore('photos',{keyPath:'id'});
 request.onsuccess=()=>ok(request.result);request.onerror=()=>fail(request.error);
});
const run=(mode,job)=>open().then(db=>new Promise((ok,fail)=>{
 const tx=db.transaction('photos',mode),request=job(tx.objectStore('photos'));
 tx.oncomplete=()=>ok(request.result);tx.onerror=tx.onabort=()=>fail(tx.error);
})).catch(()=>undefined);
const record=p=>({id:p.id,blob:p.blob,album:p.album,addedAt:p.addedAt,kind:p.kind,favorite:p.favorite,alt:p.alt});
const revive=r=>({...r,url:URL.createObjectURL(r.blob)});

/** Resolves once photos stored by earlier visits are listed. */
export const ready=run('readonly',store=>store.getAll()).then(rows=>{
 const known=new Set(items.map(p=>p.id));
 const stored=(rows||[]).filter(r=>r.blob&&!known.has(r.id)).map(revive);
 if(!stored.length)return;
 // Drops used to land in the Camera Roll: move them to Uploads and store them again.
 for(const p of stored)if(p.kind==='dropped'&&p.album==='Camera Roll'){p.album='Uploads';run('readwrite',store=>store.put(record(p)))}
 items=[...items,...stored].sort((a,b)=>b.addedAt-a.addedAt);publish();
});

// Largest side kept for stored photos; also proves that the browser can decode the file.
const limit=1600;
async function normalize(source){
 const blob=typeof source==='string'?await (await fetch(source)).blob():source;
 const bitmap=await createImageBitmap(blob);
 try{
  const side=Math.max(bitmap.width,bitmap.height);
  if(side<=limit&&/^image\/(jpeg|png|webp|gif)$/.test(blob.type))return blob;
  const scale=Math.min(1,limit/side),canvas=document.createElement('canvas');
  canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
  const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  return await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(new Error('Could not encode the photo')),'image/jpeg',.9));
 }finally{bitmap.close()}
}

/** Adds an image Blob/File or URL to the library (newest first) and resolves to the new photo. Rejects when the image cannot be decoded. */
export async function addPhoto(source,{album='Camera Roll',kind='camera',alt=kind==='camera'?'Photo from the camera':'Photo'}={}){
 const blob=await normalize(source);
 const photo={id:Date.now().toString(36)+Math.random().toString(36).slice(2,8),url:URL.createObjectURL(blob),album,addedAt:Date.now(),kind,favorite:false,alt,blob};
 items=[photo,...items];publish();
 run('readwrite',store=>store.put(record(photo)));
 return photo;
}
/** Adds every decodable image in a FileList/array to the Uploads album; other files are ignored. Resolves to the photos that were added. */
export async function addPhotos(files,options={kind:'dropped',album:'Uploads'}){
 const added=await Promise.allSettled([...files].filter(f=>f.type?.startsWith('image/')).map(f=>addPhoto(f,{alt:f.name,...options})));
 return added.filter(r=>r.status==='fulfilled').map(r=>r.value);
}
export function removePhoto(id){
 const photo=items.find(p=>p.id===id);if(!photo)return;
 items=items.filter(p=>p!==photo);URL.revokeObjectURL(photo.url);publish();
 run('readwrite',store=>store.delete(id));
}
export function setFavorite(id,favorite=true){
 const index=items.findIndex(p=>p.id===id);if(index<0)return;
 items=items.map((p,i)=>i===index?{...p,favorite}:p);publish();
 run('readwrite',store=>store.put(record(items[index])));
}
