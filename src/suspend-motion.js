import {playNativeSequence} from './motion-player.js';
import exit from './suspend-exit-data.js';
export {suspendExitTiming} from './suspend-exit-data.js';

/** The Start button suspends the complete Theme page as one native plane. */
export function playSuspendExit(root=document,options={}){
 return playNativeSequence(exit,()=>options.selector||'.native-setting-theme',{...options,root});
}
