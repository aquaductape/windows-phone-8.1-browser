import data from './settings-root-entry-data.js';
import entering from './settings-entry-data.js';
import {interpolateSample} from './motion-math.js';

export const settingsRootDuration=382.1102;
export function settingsRootPose(time,index=-1){
 const phase=interpolateSample(index<0?data.header:data.rows[Math.min(index,data.rows.length-1)],time-Math.max(0,index-data.rows.length+1)*30);
 if(index<0)return[time,phase[1],...interpolateSample(entering[2].page,phase[2]).slice(2)];
 const[,a,c,e,g]=interpolateSample(data.body,phase[2]);
 return[time,phase[1],a,0,c,400*g,e,400*(1-e),g,0];
}
export function settingsRootEntrySequence(planes){
 const tracks={};let row=0,duration=settingsRootDuration;
 for(let i=0;i<planes.length;i++){
  const index=planes[i].header?-1:row++;
  tracks[i]=time=>settingsRootPose(time,index);
  duration=Math.max(duration,settingsRootDuration+Math.max(0,index-data.rows.length+1)*30);
 }
 return[0,duration,tracks,1000];
}
