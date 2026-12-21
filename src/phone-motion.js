import {playNativeSequence} from './motion-player.js';
import sharedEntry from './settings-entry-data.js';
import source from './phone-entry-data.js';

const translate=rows=>rows.map(([time,y])=>[time,1,1,0,0,0,1,y,0,0]);
export const phoneEntrySequence=[0,430.6555,{
 body:source.body.map(([time,index])=>[time,1,...(index<0?source.first:sharedEntry[2].page[index].slice(2))]),
 bar:translate(source.bar),commands:translate(source.commands)
},1000];

export const phoneSelector=name=>({body:'.native-phone>header,.native-phone-empty',bar:'.native-phone>footer',commands:'.native-phone>footer>div'})[name];

/** Phone shares the native positive body swivel; bar and circles enter separately. */
export function playPhoneEntry(root,options={}){
 return playNativeSequence(phoneEntrySequence,phoneSelector,{...options,root});
}
