import {createSignal} from 'solid-js';
// Photos shown by the Photos hub. The shell reads this to add the hub's app bar
// without loading the photo library; photo-library.js keeps it current.
export const [photoCount,setPhotoCount]=createSignal(0);
