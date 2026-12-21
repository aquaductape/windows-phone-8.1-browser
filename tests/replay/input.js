import {mapPoint,latenessSummary} from './plan.js';

// CDP uses seconds since the Unix epoch; DOM event.timeStamp uses the page's
// monotonic origin. Original event time and observed delivery time stay separate.
export function recordedMouseEvent(event,display,nativeViewport,epochOrigin){
 return{type:event.type,...mapPoint(event.point,display,nativeViewport),
  button:event.button,buttons:event.type==='mouseReleased'?0:1,clickCount:1,pointerType:'mouse',
  timestamp:(epochOrigin+event.atMs)/1000};
}

export function contactTimingSummary(fixture,dispatches,receivedEvents){
 const contacts=fixture.steps.filter(step=>step.points.length).map(step=>{
  const issued=dispatches.filter(event=>event.stepId===step.id);
  // Match recorded event timestamps, not arrival order or semantic app labels.
  // A missing event remains missing instead of shifting all later assignments.
  const down=receivedEvents.find(event=>event.type==='pointerdown'&&Math.abs(event.eventReplayTimeMs-step.startMs)<.5);
  const up=receivedEvents.find(event=>event.type==='pointerup'&&(!down||event.pointerId===down.pointerId)&&Math.abs(event.eventReplayTimeMs-step.endMs)<.5);
  const sourceSpanMs=step.endMs-step.startMs;
  const issuedSpanMs=issued.length>1?issued.at(-1).dispatchedAtMs-issued[0].dispatchedAtMs:null;
  const eventSpanMs=down&&up?up.eventTimeStamp-down.eventTimeStamp:null;
  const receiptSpanMs=down&&up?up.receiptTimeStamp-down.receiptTimeStamp:null;
  return{stepId:step.id,sourceSpanMs,issuedSpanMs,eventSpanMs,receiptSpanMs,
   receivedDown:!!down,receivedUp:!!up,
   issuedSpanErrorMs:issuedSpanMs===null?null:issuedSpanMs-sourceSpanMs,
   eventSpanErrorMs:eventSpanMs===null?null:eventSpanMs-sourceSpanMs,
   receiptSpanErrorMs:receiptSpanMs===null?null:receiptSpanMs-sourceSpanMs};
 });
 const summarize=key=>latenessSummary(contacts.map(contact=>contact[key]).filter(value=>value!==null));
 return{contacts,missingDowns:contacts.filter(contact=>!contact.receivedDown).length,missingUps:contacts.filter(contact=>!contact.receivedUp).length,
  sourceSpan:summarize('sourceSpanMs'),issuedSpan:summarize('issuedSpanMs'),eventSpan:summarize('eventSpanMs'),receiptSpan:summarize('receiptSpanMs'),
  issuedSpanError:summarize('issuedSpanErrorMs'),eventSpanError:summarize('eventSpanErrorMs'),receiptSpanError:summarize('receiptSpanErrorMs')};
}
