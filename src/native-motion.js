import {start,people,splash} from './native-motion-data.js';
import launches from './launch-motion-data.js';
import {playNativeSequence as play} from './motion-player.js';
import {playStartFeather} from './start-feather.js';

/** Start tile feather. options.frame freezes an absolute source-video frame. */
export function playStart(kind, options={}) {
  if(!import.meta.env.DEV||options.frame===undefined)return playStartFeather(kind,options);
  let sequence=launches[kind] || start[kind] || start.people;
  if(launches[kind]){
    const [first,last,tracks]=sequence;
    const [a,b,reference]=start.people;
    // The new launches were captured with these two tiles entirely above the
    // screen. Keep their previously measured turns when launching unscrolled.
    sequence=[first,last,{...tracks,...Object.fromEntries(['messages','browser'].map(name=>[name,reference[name].map(row=>[first+(row[0]-a)/(b-a)*(last-first),...row.slice(1)])]))}];
  }
  return play(sequence,
    name => name==='all-apps'?'.native-all-apps':`.native-start-tile.native-start-${name}`, options);
}

/** Independent panorama title/body, transient Rooms, and measured command bounce. */
export function playPeople(kind, options) {
  return play(people[kind] || people.entry, name => ({
    title:'.people-title-motion',body:'.people-body-motion',commands:'.people-commands',
    room:'.people-intro-room',roomLabel:'.people-intro-room-label'
  })[name], options);
}

/** Native full-screen Music splash unfurl; retain the last pose until canceled. */
export function playMusicSplash(options) {
  return play(splash, () => '.native-music-splash,.music-splash,.splash.app-music', options);
}
