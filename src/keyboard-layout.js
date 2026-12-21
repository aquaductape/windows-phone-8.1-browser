// Keyboard rules that need no DOM. `mode` selects the layout: the default is text, plus recipient, music-search,
// message-search, `plain` (text without the emoji key, for single-line fields such as Calendar's Subject and Location)
// and the contact-form modes name, phone, email, url and street.
// Layouts without a suggestion strip: the keys start one key gap below the keyboard top.
export const bareModes = {name: 1, phone: 1, email: 1, url: 1, street: 1};
// Keys left of the space bar (the default is the emoji key and a comma).
export const sides = {recipient: [';', '@'], plain: [','], name: [','], street: [','], email: ['.com', '@'], url: ['.com']};
export const sideNames = {';': 'Semicolon', '@': 'At sign', ',': 'Comma', '.com': 'Dot com'};
// The phone keypad, row by row: [digit, letters], or the name of a special key.
export const padKeys = [['1'], ['2','ABC'], ['3','DEF'], 'Backspace', ['4','GHI'], ['5','JKL'], ['6','MNO'], 'Space', ['7','PQRS'], ['8','TUV'], ['9','WXYZ'], '-', ['*'], ['0','+'], ['#'], '.'];
export const startLayout = mode => mode === 'street' ? 1 : 0;
// Whether the next letter is capitalised. `capitalize` is 'words', 'none', or unset for sentence case.
export const capsAt = (mode, capitalize, text) => !['music-search', 'message-search', 'email', 'url', 'phone'].includes(mode) && capitalize !== 'none' &&
  (capitalize === 'words' ? !text || /\s$/.test(text) : !text.trim() || /[.!?][\s"'’”)]*\s$/.test(text));
// A finger that lifts within this fraction of the keyboard width of where it landed types the key under the release point;
// further away it is a swipe and types the key it started on (calendar3 step 9 moved 14 px and typed the release key,
// calendar2 step 7 moved 37 px and typed the first).
export const releaseSlop = 25 / 480;
// The key a touch resolves to. `keys` are {left, top, right, bottom} in DOM order. Native gives every key the gap to its
// right and below: calendar2 step 5 (x 360-362, between j and k) typed j, calendar2 step 6 (x 309-311) typed b and
// calendar3 step 8 (y 476, between rows) typed the key above. Padding past the last key goes to the nearest one.
export function nearestKey(keys, x, y, gap) {
  let best = -1, nearest = Infinity;
  keys.forEach((key, index) => {
    const distance = Math.hypot(Math.max(key.left - x, 0, x - key.right - gap), Math.max(key.top - y, 0, y - key.bottom - gap));
    if (distance < nearest) { best = index; nearest = distance; }
  });
  return best;
}
