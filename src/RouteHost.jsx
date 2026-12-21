import {createMemo,For,onSettled,Show} from 'solid-js';
import {attachSpring} from './spring.js';
import {routeKey} from './route-memory.js';
import './route-host.css';

function Session(props){
 let root;
 // Mount an app only after its splash, then retain it until cache eviction.
 const initialized=createMemo(previous=>previous||props.active);
 onSettled(()=>attachSpring(root));
 return <div class="route-session" data-route={props.entry.key} data-active={props.active?'true':'false'} hidden={!props.active} inert={!props.active} aria-hidden={props.active?'false':'true'} ref={el=>{root=el}}><div class="scroll-surface"><Show when={initialized()}>{props.render(props.entry.route)}</Show></div></div>;
}

/** Inactive apps retain real DOM state and stop receiving input. */
export default function RouteHost(props){
 return <div class="route-host" hidden={props.hidden} inert={props.hidden} aria-hidden={props.hidden?'true':'false'}><For each={props.sessions}>{entry=><Session entry={entry} active={entry.key===routeKey(props.route)&&!props.hidden} render={props.render}/>}</For></div>;
}
