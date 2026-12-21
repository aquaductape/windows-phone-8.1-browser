import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_VM_NAME } from '../dist/bridge.js';
import { resolveVmName } from '../dist/emulator-target.js';

async function fixture(t, contents) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'windows-phone-target-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const configPath = path.join(directory, 'local-emulator.json');
  if (contents !== undefined) await writeFile(configPath, contents);
  return { env: {}, configPath };
}

test('local target binds both launch paths without changing the legacy default', async t => {
  const target = 'Emulator 8.1 WVGA 4 inch.test user';
  assert.equal(await resolveVmName(await fixture(t, JSON.stringify({ vmName: target }))), target);
  assert.equal(await resolveVmName(await fixture(t)), DEFAULT_VM_NAME);
  assert.equal(DEFAULT_VM_NAME, 'Windows Phone 8.1');
});

test('an explicit environment target overrides even a malformed local file', async t => {
  const options = await fixture(t, '{broken');
  assert.equal(await resolveVmName({ ...options, env: { WINDOWS_PHONE_VM_NAME: 'Explicit target' } }), 'Explicit target');
  for (const value of ['', ' ', 'x'.repeat(129), 'bad\nname'])
    await assert.rejects(resolveVmName({ ...options, env: { WINDOWS_PHONE_VM_NAME: value } }), /WINDOWS_PHONE_VM_NAME/);
});

test('malformed, unknown, or invalid local configuration fails instead of selecting another phone', async t => {
  for (const value of ['{broken', 'null', '[]', '{}', '{"vmName":""}', '{"vmName":34}', '{"vmName":"ok","other":true}', ' '.repeat(4097)])
    await assert.rejects(resolveVmName(await fixture(t, value)), /Invalid local emulator target/);
});

test('a present unreadable configuration is not treated as an absent target', async t => {
  const options = await fixture(t);
  await mkdir(options.configPath);
  await assert.rejects(resolveVmName(options), /local emulator target/);
});
