import test from 'node:test';
import assert from 'node:assert/strict';
import {bareModes, capsAt, nearestKey, padKeys, sideNames, sides, startLayout} from '../../src/keyboard-layout.js';

test('contact-form keyboards have no suggestion strip; Messaging and search keyboards keep it', () => {
  assert.deepEqual(Object.keys(bareModes), ['name', 'phone', 'email', 'url', 'street']);
  for (const mode of ['text', 'recipient', 'music-search', 'message-search']) assert.equal(bareModes[mode], undefined);
});

test('the symbols page opens first only for the multi-line street field', () => {
  assert.deepEqual(['name', 'phone', 'email', 'url', 'text', 'recipient', undefined].map(startLayout), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(startLayout('street'), 1);
});

test('keys beside the space bar follow the native layouts (screenshots 07, 16, 27, 31)', () => {
  assert.deepEqual(sides, {recipient: [';', '@'], plain: [','], name: [','], street: [','], email: ['.com', '@'], url: ['.com']});
  assert.equal(bareModes.plain, undefined, 'plain keeps the suggestion strip, only the emoji key goes');
  assert.equal(sides.name.includes('@'), false, 'name keyboards have no @');
  for (const key of Object.values(sides).flat()) assert.ok(sideNames[key], key);
});

test('the phone keypad is a 4 x 4 grid with the native letters', () => {
  assert.equal(padKeys.length, 16);
  const rows = [0, 4, 8, 12].map(i => padKeys.slice(i, i + 4).map(key => Array.isArray(key) ? key.join('') : key));
  assert.deepEqual(rows, [['1', '2ABC', '3DEF', 'Backspace'], ['4GHI', '5JKL', '6MNO', 'Space'], ['7PQRS', '8TUV', '9WXYZ', '-'], ['*', '0+', '#', '.']]);
});

test('capitalisation: sentence case by default, per word for names, never for company, email, URL or numbers', () => {
  assert.equal(capsAt('text', undefined, ''), true);
  assert.equal(capsAt('text', undefined, 'Hello. '), true);
  assert.equal(capsAt('text', undefined, 'Hello, '), false);
  assert.equal(capsAt('name', 'words', ''), true);
  assert.equal(capsAt('name', 'words', 'Avery'), false);
  assert.equal(capsAt('name', 'words', 'Avery '), true);
  assert.equal(capsAt('name', 'none', ''), false, 'an empty Company field starts lowercase (screenshot 08)');
  assert.equal(capsAt('text', 'none', ''), false);
  for (const mode of ['email', 'url', 'phone', 'music-search', 'message-search']) assert.equal(capsAt(mode, 'words', ''), false, mode);
});

// The native QWERTY key rectangles (480 x 800 frames, keys 42 x 78 with 6 px gaps; row tops 395, 479, 563, 647).
const rect = (key, left, top, width) => ({key, left, top, right: left + width, bottom: top + 78});
const native = [
  ...[...'qwertyuiop'].map((key, i) => rect(key, 3 + 48 * i, 395, 42)),
  ...[...'asdfghjkl'].map((key, i) => rect(key, 27 + 48 * i, 479, 42)),
  rect('shift', 3, 563, 66), ...[...'zxcvbnm'].map((key, i) => rect(key, 75 + 48 * i, 563, 42)), rect('backspace', 411, 563, 66),
  rect('symbols', 3, 647, 66), rect(',', 75, 647, 42), rect('space', 123, 647, 234), rect('.', 363, 647, 42), rect('enter', 411, 647, 66),
];
const resolve = (x, y) => native[nearestKey(native, x, y, 6)].key;

test('a touch in a gap types the key that owns the gap, as in the calendar recordings', () => {
  assert.equal(resolve(360, 503), 'j', 'calendar2 step 5 pressed at x 360 between j and k');
  assert.equal(resolve(362, 503), 'j', 'and released at x 362, one pixel from k');
  assert.equal(resolve(309, 585), 'b', 'calendar2 step 6 between b and n');
  assert.equal(resolve(311, 586), 'b');
  assert.equal(resolve(298, 476), 'u', 'calendar3 step 8 between the first and second rows');
  assert.equal(resolve(269, 476), 'y', 'calendar3 step 9 landed between y and h and pressed y');
  assert.equal(resolve(261, 487), 'g', 'and was released between g and h');
});

test('a touch inside a key or in the keyboard padding resolves to the nearest key', () => {
  assert.equal(resolve(191, 517), 'f');
  assert.equal(resolve(1, 400), 'q');
  assert.equal(resolve(479, 400), 'p');
  assert.equal(resolve(10, 500), 'a', 'left of the inset second row');
  assert.equal(resolve(470, 500), 'l', 'right of the inset second row');
  assert.equal(resolve(240, 727), 'space', 'bottom padding');
  assert.equal(resolve(60, 727), 'symbols');
  assert.equal(nearestKey([], 10, 10, 6), -1);
});
