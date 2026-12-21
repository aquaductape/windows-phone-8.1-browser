import {createSignal} from 'solid-js';

// The Start background chosen in Settings > start+theme: the 480x960 JPEG (1:2 crop) of a picture, kept in
// localStorage as a data URL and shared as a short blob: URL by the preview and every Start tile window.
const key='phone.startBackground';
let saved;try{saved=localStorage.getItem(key)}catch{}
const blob=data=>{try{return URL.createObjectURL(new Blob([Uint8Array.from(atob(data.slice(data.indexOf(',')+1)),c=>c.charCodeAt(0))],{type:'image/jpeg'}))}catch{}};
const [url,setUrl]=createSignal(saved&&blob(saved));
export const startBackground=url;
/** Sets the background from a JPEG data: URL, or clears it with a falsy value. */
export function setStartBackground(data){
 setUrl(data&&blob(data));
 try{data?localStorage.setItem(key,data):localStorage.removeItem(key)}catch{}
}
/**
 * Parallax: while Start is scrolled by `scroll` px the photo layer moves up by a third of it, never beyond the
 * scroll range `range` (overscroll and spring do not move it further). Returns that upward move in px.
 */
export const photoShift=(scroll,range)=>Math.max(0,Math.min(range,scroll))/3;
