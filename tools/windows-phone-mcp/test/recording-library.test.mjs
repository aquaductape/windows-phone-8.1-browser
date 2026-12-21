import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Script } from 'node:vm';
import { createRecordingConsole } from '../dist/recording-console.js';

const firstId = 'a'.repeat(32);
const secondId = 'b'.repeat(32);

async function libraryFixture(t, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'windows-phone-recording-library-test-'));
  const calls = [], opened = [], recycled = [], recordings = new Map();
  for (const [index, id] of [firstId, secondId].entries()) {
    const directory = path.join(root, `2026-12-10-case-${id}`);
    await mkdir(directory);
    const manifest = {
      schemaVersion: 1, recordingId: id, label: index ? 'Earlier navigation case' : 'Saved navigation case', state: 'completed',
      createdUtc: index ? '2026-12-10T08:00:00Z' : '2026-12-10T08:10:00Z',
      endedUtc: index ? '2026-12-10T08:00:30Z' : '2026-12-10T08:10:30Z',
      artifacts: { manifest: 'manifest.json', scenario: 'scenario.json', quality: 'quality.json', handoff: 'HANDOFF.md', masterVideo: 'capture.mkv' },
      progress: { capturedFrames: 20 }, quality: { preciseReferenceChecksPassed: true },
    };
    await writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest));
    await writeFile(path.join(directory, 'scenario.json'), JSON.stringify({ schemaVersion: 1, recordingId: id, title: 'Native 📱 swipe', steps: [] }));
    await writeFile(path.join(directory, 'quality.json'), JSON.stringify(manifest.quality));
    await writeFile(path.join(directory, 'HANDOFF.md'), `# Native reference\n\nRecording: ${id}\n`);
    await writeFile(path.join(directory, 'capture.mkv'), Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 1, 2, 3]));
    recordings.set(id, { recordingId: id, state: manifest.state, sessionDirectory: directory,
      manifestPath: path.join(directory, 'manifest.json'), manifest });
  }
  const controller = {
    async start(args) {
      calls.push({ method: 'start' });
      if (options.start) return options.start(args);
      throw new Error('Library checks must not record.');
    },
    async stop() { calls.push({ method: 'stop' }); throw new Error('Library checks must not stop a recording.'); },
    async status(id) {
      calls.push({ method: 'status', id });
      const recording = recordings.get(id);
      if (!recording) throw new Error('Recording not found.');
      return structuredClone(recording);
    },
    async list(limit) {
      calls.push({ method: 'list', limit });
      return { rootDirectory: root, recordings: [...recordings.values()].map(({ recordingId, state, sessionDirectory, manifestPath, manifest }) => ({
        recordingId, label: manifest.label, state, sessionDirectory, manifestPath,
        createdUtc: manifest.createdUtc, endedUtc: manifest.endedUtc, capturedFrames: manifest.progress.capturedFrames,
      })) };
    },
  };
  const panel = await createRecordingConsole(controller, {
    openFolder: async (directory) => { opened.push(directory); },
    recycleFolder: async (directory) => { recycled.push(directory); await options.recycleFolder?.(directory); },
    findDependencies: options.findDependencies ?? (() => ({ references: [], complete: true })),
  });
  t.after(async () => {
    await panel.close();
    const resolved = path.resolve(root);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.match(path.basename(resolved), /^windows-phone-recording-library-test-/);
    await rm(resolved, { recursive: true, force: true });
  });
  const html = await (await fetch(panel.url)).text();
  const token = /const token="([a-f0-9]{64})"/.exec(html)?.[1];
  assert.ok(token);
  const api = async (endpoint, body = {}, headers = {}) => {
    const response = await fetch(new URL(endpoint, panel.url), { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Recorder-Token': token, ...headers }, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  const artifactUrl = (key, id = firstId) => new URL(`/recordings/${id}/${key}`, panel.url);
  return { root, panel, html, token, api, artifactUrl, calls, opened, recycled, recordings };
}

test('saved cases remain discoverable while the fresh recorder is idle', async (t) => {
  const f = await libraryFixture(t);
  assert.match(f.html, /Saved recordings/i);
  const listed = await f.api('/api/recordings');
  assert.equal(listed.status, 200);
  assert.equal(listed.data.rootDirectory, f.root);
  assert.deepEqual(listed.data.recordings.map((entry) => entry.recordingId), [firstId, secondId]);
  assert.equal((await f.api('/api/status')).data.state, 'idle');
  assert.ok(f.calls.some((call) => call.method === 'list' && call.limit === 50));
  assert.equal(f.calls.some((call) => call.method === 'start' || call.method === 'stop'), false);
});

test('the rendered saved-recordings controls contain valid browser JavaScript', async (t) => {
  const f = await libraryFixture(t);
  const source = /<script nonce="[a-f0-9]{64}">([\s\S]*?)<\/script>/.exec(f.html)?.[1];
  assert.ok(source, 'The recorder page must include its nonce-protected control script.');
  assert.doesNotThrow(() => new Script(source, { filename: 'recording-console-inline.js' }));
  assert.equal(f.calls.some((call) => call.method === 'start' || call.method === 'stop'), false);
});

test('saved reference links return the original manifest and UTF-8 scenario', async (t) => {
  const f = await libraryFixture(t);
  const manifestResponse = await fetch(f.artifactUrl('manifest'));
  assert.equal(manifestResponse.status, 200);
  assert.match(manifestResponse.headers.get('content-type'), /application\/json/);
  assert.equal(manifestResponse.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(manifestResponse.headers.get('cache-control'), 'no-store');
  assert.equal((await manifestResponse.json()).recordingId, firstId);
  const scenarioResponse = await fetch(f.artifactUrl('scenario'));
  assert.equal(scenarioResponse.status, 200);
  assert.deepEqual(Buffer.from(await scenarioResponse.arrayBuffer()), await readFile(path.join(f.recordings.get(firstId).sessionDirectory, 'scenario.json')));
  assert.equal(f.calls.some((call) => call.method === 'start' || call.method === 'stop'), false);
});

test('the video link preserves binary bytes and downloads the native master', async (t) => {
  const f = await libraryFixture(t);
  const response = await fetch(f.artifactUrl('masterVideo'));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /attachment/i);
  assert.match(response.headers.get('content-disposition'), /capture\.mkv/i);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(path.join(f.recordings.get(firstId).sessionDirectory, 'capture.mkv')));
  assert.equal(f.calls.some((call) => call.method === 'start' || call.method === 'stop'), false);
});

test('opening a saved folder uses the recording location and rejects caller-selected paths', async (t) => {
  const f = await libraryFixture(t);
  const opened = await f.api('/api/open-folder', { recording_id: firstId });
  assert.equal(opened.status, 200);
  assert.deepEqual(f.opened, [await realpath(f.recordings.get(firstId).sessionDirectory)]);
  for (const body of [
    { path: 'C:\\unrelated' },
    { recording_id: firstId, path: 'C:\\unrelated' },
    { recording_id: '../outside' },
    { recording_id: 'c'.repeat(32) },
  ]) assert.ok((await f.api('/api/open-folder', body)).status >= 400);
  assert.equal(f.opened.length, 1);
  assert.equal(f.calls.some((call) => call.method === 'start' || call.method === 'stop'), false);
});

test('recording links cannot expose unknown artifacts, records, or path traversal targets', async (t) => {
  const f = await libraryFixture(t);
  for (const url of [
    f.artifactUrl('auth'), f.artifactUrl('scenario', 'c'.repeat(32)),
    new URL(`/recordings/${firstId}/..%2f..%2fsecret.txt`, f.panel.url),
    new URL(`/recordings/${firstId}/C%3a%5cprivate%5csecret.txt`, f.panel.url),
  ]) assert.ok((await fetch(url)).status >= 400, url.href);
  const secret = 'unrelated-private-data';
  await writeFile(path.join(f.root, 'unrelated-secret.json'), secret);
  f.recordings.get(firstId).manifest.artifacts.scenario = '../unrelated-secret.json';
  const escaped = await fetch(f.artifactUrl('scenario'));
  assert.notEqual(await escaped.text(), secret);
});

test('artifact real paths cannot escape through a directory junction', async (t) => {
  const f = await libraryFixture(t);
  const session = f.recordings.get(firstId).sessionDirectory;
  const external = path.join(f.root, 'outside-session');
  await mkdir(external);
  const secret = 'junction-target-private-data';
  await writeFile(path.join(external, 'scenario.json'), secret);
  try { await symlink(external, path.join(session, 'jump'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('This host does not permit test directory links.'); return; }
    throw error;
  }
  f.recordings.get(firstId).manifest.artifacts.scenario = 'jump/scenario.json';
  const response = await fetch(f.artifactUrl('scenario'));
  assert.notEqual(await response.text(), secret);
});

test('library operations retain the recorder origin and token checks', async (t) => {
  const f = await libraryFixture(t);
  assert.equal((await f.api('/api/recordings', {}, { Origin: 'https://unrelated.example' })).status, 403);
  assert.equal((await f.api('/api/recordings', {}, { 'X-Recorder-Token': '0'.repeat(64) })).status, 403);
  assert.equal((await f.api('/api/open-folder', { recording_id: firstId }, { Origin: 'https://unrelated.example' })).status, 403);
  const foreignRead = await fetch(f.artifactUrl('manifest'), { headers: { Origin: 'https://unrelated.example' } });
  assert.equal(foreignRead.status, 403);
  assert.equal(f.calls.length, 0);
  assert.equal(f.opened.length, 0);
});

test('deletion previews are read-only and recycling requires a one-use confirmation', async (t) => {
  const f = await libraryFixture(t);
  const session = f.recordings.get(firstId);
  const canonical = await realpath(session.sessionDirectory);
  const originalManifest = await readFile(session.manifestPath);
  const preview = await f.api('/api/delete-preview', { recording_id: firstId });
  assert.equal(preview.status, 200);
  assert.equal(preview.data.recordingId, firstId);
  assert.equal(preview.data.path, canonical);
  assert.equal(preview.data.recovery, 'Windows Recycle Bin');
  assert.equal(preview.data.requiresDependencyAcknowledgment, false);
  assert.deepEqual(preview.data.dependencies.references, []);
  assert.equal(preview.data.dependencies.complete, true);
  assert.equal(typeof preview.data.confirmationToken, 'string');
  assert.ok(preview.data.confirmationToken.length >= 32);
  assert.ok(Date.parse(preview.data.expiresUtc) > Date.now());
  assert.deepEqual(f.recycled, []);
  for (const body of [
    { recording_id: firstId },
    { recording_id: firstId, confirmation_token: 'incorrect' },
    { recording_id: secondId, confirmation_token: preview.data.confirmationToken },
  ]) assert.ok((await f.api('/api/delete-recording', body)).status >= 400);
  assert.deepEqual(f.recycled, []);
  const body = { recording_id: firstId, confirmation_token: preview.data.confirmationToken };
  const deleted = await f.api('/api/delete-recording', body);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.data.path, canonical);
  assert.equal(deleted.data.recycled, true);
  assert.equal(deleted.data.recovery, 'Windows Recycle Bin');
  assert.deepEqual(f.recycled, [canonical]);
  assert.equal((await f.api('/api/delete-recording', body)).status, 409);
  assert.equal(f.recycled.length, 1);
  assert.deepEqual(await readFile(session.manifestPath), originalManifest, 'The injected recycler must leave native evidence untouched.');
  assert.equal(f.calls.some((call) => call.method === 'start' || call.method === 'stop'), false);
});

test('referenced recordings require acknowledgement and dependency changes invalidate confirmation', async (t) => {
  let references = [{ path: 'src/reference-cases.ts', line: 8, kind: 'recording-id' }];
  const f = await libraryFixture(t, { findDependencies: () => ({ references, complete: true }) });
  const preview = await f.api('/api/delete-preview', { recording_id: firstId });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data.dependencies.references, references);
  assert.equal(preview.data.requiresDependencyAcknowledgment, true);
  const body = { recording_id: firstId, confirmation_token: preview.data.confirmationToken };
  assert.equal((await f.api('/api/delete-recording', body)).status, 409);
  assert.deepEqual(f.recycled, []);
  references = [...references, { path: 'test/another-case.ts', line: 17, kind: 'session-path' }];
  assert.equal((await f.api('/api/delete-recording', { ...body, acknowledge_dependencies: true })).status, 409);
  assert.deepEqual(f.recycled, []);
  const refreshed = await f.api('/api/delete-preview', { recording_id: firstId });
  const deleted = await f.api('/api/delete-recording', {
    recording_id: firstId, confirmation_token: refreshed.data.confirmationToken, acknowledge_dependencies: true,
  });
  assert.equal(deleted.status, 200);
  assert.deepEqual(f.recycled, [await realpath(f.recordings.get(firstId).sessionDirectory)]);
});

test('an incomplete dependency check requires explicit acknowledgement', async (t) => {
  const f = await libraryFixture(t, { findDependencies: () => ({ references: [], complete: false }) });
  const preview = await f.api('/api/delete-preview', { recording_id: firstId });
  assert.equal(preview.status, 200);
  assert.equal(preview.data.dependencies.complete, false);
  assert.equal(preview.data.requiresDependencyAcknowledgment, true);
  const body = { recording_id: firstId, confirmation_token: preview.data.confirmationToken };
  assert.equal((await f.api('/api/delete-recording', body)).status, 409);
  assert.deepEqual(f.recycled, []);
  assert.equal((await f.api('/api/delete-recording', { ...body, acknowledge_dependencies: true })).status, 200);
  assert.equal(f.recycled.length, 1);
});

test('deletion rejects active recordings and a path changed after preview', async (t) => {
  const f = await libraryFixture(t);
  const session = f.recordings.get(firstId);
  const preview = await f.api('/api/delete-preview', { recording_id: firstId });
  const body = { recording_id: firstId, confirmation_token: preview.data.confirmationToken };
  session.state = session.manifest.state = 'recording';
  assert.equal((await f.api('/api/delete-preview', { recording_id: firstId })).status, 409);
  assert.equal((await f.api('/api/delete-recording', body)).status, 409);
  session.state = session.manifest.state = 'completed';
  const alternate = path.join(f.root, `replacement-${firstId}`);
  await mkdir(alternate);
  session.sessionDirectory = alternate;
  session.manifestPath = path.join(alternate, 'manifest.json');
  assert.equal((await f.api('/api/delete-recording', body)).status, 409);
  assert.deepEqual(f.recycled, []);
});

test('deletion of a saved case is blocked while another case is starting', async (t) => {
  let finishStart, dependencyScans = 0;
  const pendingStart = new Promise((resolve) => { finishStart = resolve; });
  const f = await libraryFixture(t, {
    start: () => pendingStart,
    findDependencies: () => { dependencyScans++; return { references: [], complete: true }; },
  });
  try {
    const preview = await f.api('/api/delete-preview', { recording_id: firstId });
    assert.equal(preview.status, 200);
    assert.equal(dependencyScans, 1);
    const started = await f.api('/api/start', { label: 'Pending test case' });
    assert.equal(started.status, 202);
    assert.equal((await f.api('/api/status')).data.state, 'starting');
    const callsBeforeDeletion = f.calls.length;
    assert.equal((await f.api('/api/delete-preview', { recording_id: firstId })).status, 409);
    assert.equal((await f.api('/api/delete-recording', {
      recording_id: firstId, confirmation_token: preview.data.confirmationToken,
    })).status, 409);
    assert.equal(dependencyScans, 1, 'Blocked requests must not scan repository files during capture startup.');
    assert.equal(f.calls.length, callsBeforeDeletion, 'Blocked requests must not look up saved recording files.');
    assert.deepEqual(f.recycled, []);
  } finally {
    finishStart({ recordingId: secondId, state: 'completed' });
    await pendingStart;
    assert.equal((await f.api('/api/status')).data.state, 'completed');
  }
  assert.equal(f.calls.some((call) => call.method === 'stop'), false);
});

test('deletion refuses unknown IDs, caller-selected paths and paths outside the recording root', async (t) => {
  const f = await libraryFixture(t);
  for (const body of [
    { recording_id: '../outside' },
    { recording_id: 'c'.repeat(32) },
    { recording_id: firstId, path: 'C:\\unrelated' },
  ]) assert.ok((await f.api('/api/delete-preview', body)).status >= 400);
  const session = f.recordings.get(firstId);
  const preview = await f.api('/api/delete-preview', { recording_id: firstId });
  session.sessionDirectory = path.join(path.dirname(f.root), `outside-${firstId}`);
  assert.equal((await f.api('/api/delete-preview', { recording_id: firstId })).status, 403);
  assert.equal((await f.api('/api/delete-recording', {
    recording_id: firstId, confirmation_token: preview.data.confirmationToken,
  })).status, 403);
  assert.deepEqual(f.recycled, []);
});

test('deletion cannot recycle through a session directory junction', async (t) => {
  const f = await libraryFixture(t);
  const junction = path.join(f.root, `linked-${firstId}`);
  try { await symlink(f.recordings.get(secondId).sessionDirectory, junction, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('This host does not permit test directory links.'); return; }
    throw error;
  }
  const preview = await f.api('/api/delete-preview', { recording_id: firstId });
  f.recordings.get(firstId).sessionDirectory = junction;
  assert.equal((await f.api('/api/delete-preview', { recording_id: firstId })).status, 403);
  assert.equal((await f.api('/api/delete-recording', {
    recording_id: firstId, confirmation_token: preview.data.confirmationToken,
  })).status, 403);
  assert.deepEqual(f.recycled, []);
  assert.equal((await readFile(f.recordings.get(secondId).manifestPath, 'utf8')).includes(secondId), true);
});

test('a recycle failure leaves the original evidence in place without a permanent-delete fallback', async (t) => {
  const f = await libraryFixture(t, { recycleFolder: () => { throw new Error('Simulated recycle failure'); } });
  const manifestPath = f.recordings.get(firstId).manifestPath;
  const originalManifest = await readFile(manifestPath);
  const preview = await f.api('/api/delete-preview', { recording_id: firstId });
  const deleted = await f.api('/api/delete-recording', {
    recording_id: firstId, confirmation_token: preview.data.confirmationToken,
  });
  assert.equal(deleted.status, 500);
  assert.equal(f.recycled.length, 1);
  assert.deepEqual(await readFile(manifestPath), originalManifest);
});

test('deletion routes check origin and session token before previewing or recycling', async (t) => {
  const f = await libraryFixture(t);
  for (const endpoint of ['/api/delete-preview', '/api/delete-recording']) {
    const body = { recording_id: firstId };
    assert.equal((await f.api(endpoint, body, { Origin: 'https://unrelated.example' })).status, 403);
    assert.equal((await f.api(endpoint, body, { 'X-Recorder-Token': '0'.repeat(64) })).status, 403);
  }
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.recycled, []);
});
