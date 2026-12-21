import {createSignal} from 'solid-js';
export const [photoMode,setPhotoMode]=createSignal('all photos');
const [photoOffset,setPhotoOffset]=createSignal(0);
export {photoOffset};
export function shuffleStartPhotos(){setPhotoOffset(i=>(i+1)%9)}
