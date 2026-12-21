import { createSignal } from 'solid-js';

// Battery Status API. Until it reports, and where it is unavailable, the phone reads as full on power.
const [battery, setBattery] = createSignal({ level: 1, charging: true });
navigator.getBattery?.().then(b => {
  const sync = b.onlevelchange = b.onchargingchange = () => setBattery({ level: b.level, charging: b.charging });
  sync();
}, () => {});

// Original SYSTRAY.BATTERY glyphs: battery-0..11 unplugged (11 = full), battery-c1..c10 charging.
// "battery" (FULL.UNPLUGGED, the emulator's full-on-power glyph) stays when charged.
export const batteryGlyph = () => {
  const { level, charging } = battery();
  return level > .99 && charging ? 'battery' : `battery-${charging ? 'c' : ''}${level > .99 ? 11 : Math.max(charging, Math.ceil(level * 10))}`;
};

// The Action Center and Settings show the same level as a whole percentage.
export const batteryPercent = () => Math.round(battery().level * 100);
