import { Show } from 'solid-js';
import { batteryGlyph } from './battery.js';
import './native-icons.css';

// Original Windows Phone 8.1 WVGA resources; source hashes live in reference-assets.
const native = new Set('phone people camera calendar alarm photos messages music store mail browser settings games office onenote plus search check manage send attach microphone dialpad voicemail contactcard edit heart previous next play pause repeat shuffle battery signal save delete backspace volume wifi airplane bluetooth rotation sharing location project quiet vpn tab close paste copy pin link'.split(' '));
const commands = new Set('phone people calendar alarm previous next play shuffle'.split(' '));
const mask = name => `url("/native/icons/${name}.svg")`;

// Vector fallbacks are retained only for glyphs absent from the selected resources.
const fill = {
  windows: 'M5 10 22 7v16H5zm19-3 19-3v19H24zM5 25h17v16L5 38zm19 0h19v19l-19-3z',
  bing: 'M7 2 18 6v24l13-7-8-4 10-4 10 7v13L18 48 7 42z',
  onedrive: 'M15 19C14 4 36 2 39 16c12 0 12 20 1 20H11C-2 36-1 18 11 18z',
};

// Round app-bar command shared by the shell, Messaging and Alarms.
export const appCommand=(icon,label,action,pressed,disabled)=><button class="app-command" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={action}><span><Icon name={icon}/></span><small>{label}</small></button>;

export default function Icon(props) {
  return <Show when={native.has(props.name)} fallback={<svg class={['icon', props.class]} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path d={fill[props.name]} fill="currentColor" fill-rule="evenodd" />
  </svg>}><Show when={['office','onenote','signal','battery'].includes(props.name)} fallback={<span
    class={['icon', 'native-icon', props.class]} data-id={props.name} aria-hidden="true"
    style={{ '--native-icon': mask(props.name), '--native-command-icon': mask(commands.has(props.name) ? props.name+'-command' : props.name) }} />
  }><img class={['icon', 'native-raster', props.class]} data-id={props.name} aria-hidden="true" alt="" draggable="false" src={`/native/icons/${props.name === 'battery' ? batteryGlyph() : props.name}.svg`} /></Show></Show>;
}
