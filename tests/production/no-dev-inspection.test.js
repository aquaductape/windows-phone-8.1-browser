import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

// `?inspect=` poses are development-only (src/dev-inspection.js). Vite must fold
// their props, markers and scene names away, or every download pays for them.
test('production scripts carry no development inspection poses',async()=>{
  const dir=fileURLToPath(new URL('../../dist/assets/',import.meta.url));
  const names=(await readdir(dir)).filter(name=>name.endsWith('.js'));
  assert.ok(names.length,'build first: dist/assets has no scripts');
  const leaked=/inspectFrame|inspectCategory|inspectView|entryMode|people-entry|start-exit|calendar-launch|apps-launch|forward-entry|start-native|music-artists/;
  for(const name of names)assert.doesNotMatch(await readFile(dir+name,'utf8'),leaked,name);
});
