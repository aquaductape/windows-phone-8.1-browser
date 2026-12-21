import {createTransitionScope} from './transition-scope.js';

export const startHoldDelay=1000,startPresentationLead=56.54,startResizeLead=70;
export function createStartPresentation(clock=globalThis){
 const scope=createTransitionScope(clock);
 const remaining=(stamp,wait,fallback=wait)=>{const now=clock.performance?.now();return Number.isFinite(stamp)&&stamp>=0&&Number.isFinite(now)&&stamp<=now?Math.max(0,stamp+wait-now):fallback};
 return{cancel:scope.cancel,queue(show,pressedAt,threshold=startHoldDelay,lead=startPresentationLead){scope.begin().delay(show,remaining(pressedAt,threshold+lead,lead))},steps(rows,stamp){const owner=scope.begin();for(const[wait,show]of rows)owner.delay(show,remaining(stamp,wait))}};
}
