export const routeKey=route=>`${route.name}:${typeof route.detail==='object'?JSON.stringify(route.detail):route.detail??''}`;
// The contact picker retains People ownership pending a caller-specific native capture.
const taskOwners={compose:'messages',thread:'messages','message-attach':'messages','message-picture':'messages','message-drafts':'messages','message-search':'messages',person:'people',addcontacts:'people',filtercontacts:'people',newcontact:'people',editcontact:'people',familyroom:'people','contact-search':'people','pick-contact':'people',dialer:'phone',call:'phone',nowplaying:'music',photo:'photos',photoalbum:'photos'};
export const taskAppName=name=>taskOwners[name]||name;

/** Bounded live app sessions; reusing an entry retains its component and DOM. */
export function retainRoute(sessions,route,limit=8){
 if(route.name==='start'||route.name==='apps')return sessions;
 const key=routeKey(route),existing=sessions.find(entry=>entry.key===key);
 const entry=existing||{key,route:{name:route.name,detail:route.detail}};
 return [...sessions.filter(item=>item!==existing),entry].slice(-limit);
}

export function createSuspendedApps(limit=8){
 let apps=[];
 return {
  suspend(route,history){
   const key=routeKey(route);
   apps=[...apps.filter(app=>routeKey(app.route)!==key),{route:{...route},history:history.map(item=>({...item}))}].slice(-limit);
  },
  resume(){return apps.pop()},
  discard(route){const key=routeKey(route);apps=apps.filter(app=>routeKey(app.route)!==key)},
  discardApp(name,owner=taskAppName){const key=owner(name);apps=apps.filter(app=>owner(app.route.name)!==key)},
  get size(){return apps.length}
 };
}
