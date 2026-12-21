import {Show} from 'solid-js';
import {Portal} from '@solidjs/web';
import './photo-layer.css';

/**
 * Full-height black page shared by Camera, PhotoCrop and ChoosePicture.
 *  - default: fills its parent page (the parent needs `.page:has(>.pf)`, see photo-layer.css)
 *  - `overlay`: renders into the phone's `.display`, above the host page, so a form or list that
 *    scrolls can show it without moving (z-index 5: Notice dialogs, Recents and the Action center stay above).
 *  - `full` (overlay only): also covers the status tray; otherwise the tray stays visible above it.
 */
export default function PhotoLayer(props){
 const page=()=><section class={['pf',props.class]} data-overlay={props.overlay?'':undefined} data-full={props.full?'':undefined} data-nested={props.nested?'':undefined} aria-label={props.label}>{props.children}</section>;
 return <Show when={props.overlay} fallback={page()}><Portal mount={document.querySelector('.display')}>{page()}</Portal></Show>;
}
