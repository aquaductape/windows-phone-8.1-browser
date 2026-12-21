import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { buildRecordingCaptureArgs, RecordingManager, recordingActionRequest, validateRecordingTarget } from '../dist/recording.js';

const realTargetGeometry = () => ({
  pid: 6332, mainHwnd: '2558056', displayHwnd: '123', orientation: 'Portrait', zoom: 100,
  mainBounds: { x: 1058, y: 146, width: 550, height: 982 },
  displayBounds: { x: 1084, y: 224, width: 480, height: 800 },
  nativeWidth: 480, nativeHeight: 800,
});

test('capture target validation requires portrait, native pixel scale, and display containment', () => {
  assert.deepEqual(validateRecordingTarget(realTargetGeometry()), realTargetGeometry());
  for (const [change, code] of [
    [{ orientation: 'LandscapeLeft' }, 'RECORDING_REQUIRES_PORTRAIT'],
    [{ displayBounds: { x: 1084, y: 224, width: 240, height: 400 } }, 'RECORDING_REQUIRES_NATIVE_SCALE'],
    [{ displayBounds: { x: 1050, y: 224, width: 480, height: 800 } }, 'INVALID_CAPTURE_GEOMETRY'],
    [{ displayBounds: { x: 1084, y: 330, width: 480, height: 800 } }, 'INVALID_CAPTURE_GEOMETRY'],
    [{ mainHwnd: '0' }, 'INVALID_CAPTURE_TARGET'],
    [{ mainBounds: { x: 1058.5, y: 146, width: 550, height: 982 } }, 'INVALID_CAPTURE_GEOMETRY'],
  ]) {
    assert.throws(() => validateRecordingTarget({ ...realTargetGeometry(), ...change }), (error) => error.code === code);
  }
});

test('archive capture uses the measured native ROI and preserves lossless source timing', () => {
  const directory = path.resolve('recording-fixture');
  const { args, capture } = buildRecordingCaptureArgs(validateRecordingTarget(realTargetGeometry()), directory, 60);
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /gfxcapture=hwnd=2558056:capture_cursor=0:max_framerate=60:output_fmt=bgra/);
  assert.match(graph, /crop_left=26:crop_top=78:crop_right=44:crop_bottom=104/);
  assert.match(graph, /hwdownload,format=bgra,showinfo\[capture\]$/);
  assert.doesNotMatch(graph, /(?:^|,)fps=|scale=|capture_border|display_border/);
  assert.deepEqual(capture.roi, { left: 26, top: 78, right: 44, bottom: 104 });
  assert.equal(capture.width, 480);
  assert.equal(capture.height, 800);
  const option = (name) => args[args.indexOf(name) + 1];
  assert.equal(option('-c:v'), 'ffv1');
  assert.equal(option('-pix_fmt'), 'bgra');
  assert.equal(option('-fps_mode'), 'passthrough');
  assert.equal(option('-enc_time_base'), '1:10000000');
  assert.equal(option('-stats_enc_pre'), path.join(directory, 'encoder-frames.txt'));
  assert.equal(args.at(-1), path.join(directory, 'capture.mkv'));
  assert.equal(args.includes('-r'), false);
  assert.equal(capture.cursorIncluded, false);
});

test('swipe plans preserve exact endpoints and contact-relative timing separately from scheduling', () => {
  const request = recordingActionRequest({
    type: 'swipe', from_x: 11, from_y: 601, to_x: 404, to_y: 120, duration_ms: 525, steps: 3,
  }, 1000);
  assert.equal(request.action, 'touchPath');
  assert.equal(request.atMs, 1000);
  assert.deepEqual(request.points, [
    { x: 11, y: 601, atMs: 0 },
    { x: 142, y: 441, atMs: 175 },
    { x: 273, y: 280, atMs: 350 },
    { x: 404, y: 120, atMs: 525 },
  ]);
});

test('recorded touch paths and literal text retain their coordinates, delays, and content', () => {
  const points = [{ x: 90, y: 300, at_ms: 0 }, { x: 140, y: 290, at_ms: 137 }, { x: 220, y: 230, at_ms: 401 }];
  assert.deepEqual(recordingActionRequest({ type: 'touch_path', points }), {
    action: 'touchPath', points: [{ x: 90, y: 300, atMs: 0 }, { x: 140, y: 290, atMs: 137 }, { x: 220, y: 230, atMs: 401 }],
  });
  const text = '📱 literal $(Get-Process) `backticks` "quotes"\nnext';
  assert.deepEqual(recordingActionRequest({ type: 'text', text }), { action: 'text', text });
  assert.deepEqual(recordingActionRequest({ type: 'key', keys: ['ControlKey', 'A'] }), { action: 'key', keys: ['ControlKey', 'A'] });
  assert.deepEqual(recordingActionRequest({ type: 'tap', x: 47, y: 201 }, 250), { action: 'tap', x: 47, y: 201, holdMs: 80, atMs: 250 });
});

const captureTicks = [0, 69441, 138891, 208319, 277779, 347223, 416688, 486102,
  555568, 625002, 694477, 763896, 833350, 902789, 972251, 1041684];
const captureOrigin = 1234500000;
const startOptions = () => ({ vmName: 'Windows Phone 8.1', label: 'lifecycle fixture', maxDurationMs: 20_000, maxFps: 60, manualGestures: false });

async function managerFixture(t, { pendingAction = false, failFirstCapture = false, analysisDelayMs = 0 } = {}) {
  const rootDirectory = await mkdtemp(path.join(os.tmpdir(), 'windows-phone-recording-test-'));
  const commands = [], workers = [], observers = [], captures = [], finalized = [];
  let guard;
  const bridge = {
    setRecordingGuard(value) { guard = value; },
    async waitForIdle() {},
    async getExecutable() { return 'fake-native-bridge.exe'; },
  };
  let captureCount = 0;
  const manager = new RecordingManager(bridge, {
    rootDirectory,
    ffmpegPath: process.execPath,
    ensureObserverBuilt: async () => 'fake-clock-observer.exe',
    workerFactory: () => {
      let resolveExit;
      const outstanding = [];
      const worker = {
        alive: true,
        exited: new Promise((resolve) => { resolveExit = resolve; }),
        async request(command, args = {}, timeoutMs) {
          commands.push({ command, args, timeoutMs });
          if (command === 'init') return { target: realTargetGeometry(), clock: { qpcFrequency: '10000000' } };
          if (command === 'track_process') return { tracked: true, pid: args.pid };
          if (command === 'start_clock') return { clock: { qpcFrequency: '10000000', originQpcTicks: args.originQpcTicks } };
          if (command === 'action') {
            if (pendingAction) return new Promise((resolve, reject) => outstanding.push({ resolve, reject }));
            return { dispatched: true };
          }
          if (command === 'stop') {
            for (const pending of outstanding.splice(0)) pending.reject(Object.assign(new Error('Stopped before completion.'), { code: 'RECORD_WORKER_STOPPED' }));
            return { unreleasedTouches: 0, unreleasedKeys: 0, cleanupTimedOut: false };
          }
          throw new Error(`Unexpected fixture command ${command}`);
        },
        closeInput() { worker.alive = false; resolveExit({ code: 0, signal: null }); },
        kill() { worker.alive = false; resolveExit({ code: 1, signal: null }); },
      };
      workers.push(worker);
      return worker;
    },
    observerFactory: (_executable, hwnd, _duration, callbacks) => {
      let resolveReady, resolveExit, stopped = false;
      const observer = {
        pid: 100,
        ready: new Promise((resolve) => { resolveReady = resolve; }),
        exited: new Promise((resolve) => { resolveExit = resolve; }),
        stop() { stopped = true; resolveExit({ code: 0, signal: null }); },
        kill() { stopped = true; resolveExit({ code: 1, signal: null }); },
      };
      observers.push(observer);
      queueMicrotask(() => {
        if (stopped) return;
        for (const [sequence, pts] of captureTicks.entries()) {
          const packet = { event: 'frameClock', sequence, systemRelativeTicks: String(captureOrigin + pts), observedQpcTicks: String(captureOrigin + pts), qpcFrequency: '10000000', width: 550, height: 982, hwnd };
          callbacks.packet(packet);
          if (sequence === 0) resolveReady({ ...packet, event: 'ready' });
        }
      });
      return observer;
    },
    captureLauncher: (_command, _args, cwd) => {
      const capture = new EventEmitter();
      capture.pid = 200;
      capture.stdin = new PassThrough(); capture.stdout = new PassThrough(); capture.stderr = new PassThrough();
      capture.closed = false;
      const close = (code) => {
        if (capture.closed) return;
        capture.closed = true;
        capture.stdout.end(); capture.stderr.end();
        queueMicrotask(() => capture.emit('close', code, null));
      };
      capture.kill = () => { close(1); return true; };
      capture.stdin.once('finish', () => close(0));
      captures.push(capture);
      const shouldFail = failFirstCapture && captureCount++ === 0;
      writeFileSync(path.join(cwd, 'capture.mkv'), 'fake container, never decoded');
      queueMicrotask(() => {
        if (shouldFail) { close(1); return; }
        capture.stderr.write('[showinfo] config in time_base: 1/10000000, frame_rate: 60/1\n');
        for (const [index, pts] of captureTicks.entries()) {
          capture.stderr.write(`[showinfo] n: ${index} pts: ${pts} pts_time: ${pts / 10000000} fmt:bgra s:480x800 checksum:01234567\n`);
        }
      });
      return capture;
    },
    finalize: async (directory, manifest) => {
      if (analysisDelayMs) await new Promise((resolve) => setTimeout(resolve, analysisDelayMs));
      finalized.push({ directory, manifest });
      const source = (await readFile(path.join(directory, 'frames.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
      assert.equal(source.length, captureTicks.length, 'journals must drain before analysis');
      return { quality: { fixtureAnalysisCompleted: true } };
    },
  });
  t.after(async () => {
    await manager.shutdown();
    const resolved = path.resolve(rootDirectory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.match(path.basename(resolved), /^windows-phone-recording-test-/);
    await rm(resolved, { recursive: true, force: true });
  });
  return { manager, rootDirectory, commands, workers, observers, captures, finalized, guard: (...args) => guard(...args) };
}

async function terminalStatus(manager, id) {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const status = await manager.status(id);
    if (['completed', 'failed', 'interrupted'].includes(status.state)) return status;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail('Recording did not reach a terminal state.');
}

test('recording manager waits for real clock samples, guards guest changes, and finalizes drained artifacts', { timeout: 10_000 }, async (t) => {
  const fixture = await managerFixture(t);
  const started = await fixture.manager.start(startOptions());
  assert.equal(started.state, 'recording');
  assert.equal(fixture.commands.find((entry) => entry.command === 'start_clock')?.args.originQpcTicks, String(captureOrigin));
  assert.equal(started.manifest.sourceClockAlignment.method, 'exact_unique_wgc_timestamp_match');
  assert.throws(() => fixture.guard('tap', 'WINDOWS PHONE 8.1'), (error) => error.code === 'RECORDING_ACTIVE');
  assert.doesNotThrow(() => fixture.guard('status', 'Windows Phone 8.1'));
  assert.throws(() => fixture.guard('screenshot', 'Windows Phone 8.1'), (error) => error.code === 'RECORDING_ACTIVE');
  await assert.rejects(fixture.manager.start(startOptions()), (error) => error.code === 'RECORDING_ACTIVE');
  const action = await fixture.manager.action(started.recordingId, { type: 'tap', x: 12, y: 34 }, 600);
  assert.equal(action.result.dispatched, true);
  assert.deepEqual(fixture.commands.find((entry) => entry.command === 'action')?.args,
    { action: 'tap', x: 12, y: 34, holdMs: 80, atMs: 600 });
  await fixture.manager.stop(started.recordingId);
  const completed = await terminalStatus(fixture.manager, started.recordingId);
  assert.equal(completed.state, 'completed');
  assert.equal(completed.manifest.quality.fixtureAnalysisCompleted, true);
  assert.equal(completed.manifest.inputCleanup.unreleasedTouches, 0);
  assert.equal(fixture.finalized.length, 1);
  assert.equal(fixture.workers.every((worker) => !worker.alive), true);
  assert.equal(fixture.captures.every((capture) => capture.closed), true);
  assert.doesNotThrow(() => fixture.guard('tap', 'Windows Phone 8.1'));
  const stored = JSON.parse(await readFile(completed.manifestPath, 'utf8'));
  assert.equal(stored.state, 'completed');
  assert.equal(stored.recordingId, started.recordingId);
  assert.equal(completed.ownedByThisServer, true);
  // Offline analysis can update a completed manifest while the same MCP server stays open.
  stored.quality.navigation = { inputEvents: 3 };
  writeFileSync(completed.manifestPath, JSON.stringify(stored));
  assert.deepEqual((await fixture.manager.status(started.recordingId)).manifest.quality, stored.quality);
  await assert.rejects(fixture.manager.action(started.recordingId, { type: 'button', button: 'Back' }),
    (error) => error.code === 'RECORDING_NOT_ACTIVE');
  assert.equal((await readdir(completed.sessionDirectory)).some((name) => name.includes('.tmp-')), false);
  const reopened = new RecordingManager({ setRecordingGuard() {} }, { rootDirectory: fixture.rootDirectory });
  const persisted = await reopened.status(started.recordingId);
  assert.equal(persisted.state, 'completed');
  assert.equal(persisted.ownedByThisServer, false);
  assert.equal(persisted.manifest.recordingId, started.recordingId);
  await assert.rejects(reopened.status('../escape'), (error) => error.code === 'INVALID_RECORDING_ID');
});

test('saved recording duration freezes at capture exit and excludes analysis and later status polling', { timeout: 10_000 }, async (t) => {
  const fixture = await managerFixture(t, { analysisDelayMs: 60 });
  const started = await fixture.manager.start(startOptions());
  await fixture.manager.stop(started.recordingId);
  const completed = await terminalStatus(fixture.manager, started.recordingId);
  const stored = JSON.parse(await readFile(completed.manifestPath, 'utf8'));
  assert.ok(stored.captureEndedUtc);
  assert.ok(stored.progress.finalizationElapsedMs >= 50);
  assert.equal(completed.manifest.progress.elapsedHostMs, stored.progress.elapsedHostMs);
  await new Promise((resolve) => setTimeout(resolve, 30));
  const later = await fixture.manager.status(started.recordingId);
  assert.equal(later.manifest.progress.elapsedHostMs, stored.progress.elapsedHostMs);
  assert.equal(later.manifest.progress.finalizationElapsedMs, stored.progress.finalizationElapsedMs);
});

test('recording stop releases the worker while a timed action is pending', { timeout: 10_000 }, async (t) => {
  const fixture = await managerFixture(t, { pendingAction: true });
  const started = await fixture.manager.start(startOptions());
  const action = fixture.manager.action(started.recordingId, { type: 'tap', x: 1, y: 2 }, 10_000).catch((error) => error);
  while (!fixture.commands.some((entry) => entry.command === 'action')) await new Promise((resolve) => setImmediate(resolve));
  await fixture.manager.stop(started.recordingId);
  const completed = await terminalStatus(fixture.manager, started.recordingId);
  assert.equal(completed.state, 'completed');
  assert.equal((await action).code, 'RECORD_WORKER_STOPPED');
  assert.equal(fixture.commands.some((entry) => entry.command === 'stop'), true);
  assert.equal(fixture.workers[0].alive, false);
});

test('a three-minute script can schedule an action past the old 65-second worker timeout', async (t) => {
  const fixture = await managerFixture(t);
  const result = await fixture.manager.sequence({ ...startOptions(), maxDurationMs: 180_000,
    preRollMs: 0, postRollMs: 0, actions: [{ at_ms: 160_000, action: { type: 'button', button: 'Back' } }] });
  assert.equal((await terminalStatus(fixture.manager, result.recordingId)).state, 'completed');
  const action = fixture.commands.find((entry) => entry.command === 'action');
  assert.equal(action.args.atMs, 160_000);
  assert.ok(action.timeoutMs > 160_000, 'worker timeout must include the scheduled wait');
});

test('capture startup failure retains a failed manifest and releases the VM for a later recording', { timeout: 10_000 }, async (t) => {
  const fixture = await managerFixture(t, { failFirstCapture: true });
  await assert.rejects(fixture.manager.start(startOptions()), (error) => ['CAPTURE_EXITED_EARLY', 'CAPTURE_ENDED_EARLY'].includes(error.code));
  const [firstFolder] = await readdir(fixture.rootDirectory);
  const failed = JSON.parse(await readFile(path.join(fixture.rootDirectory, firstFolder, 'manifest.json'), 'utf8'));
  assert.equal(failed.state, 'failed');
  assert.ok(failed.error?.code);
  assert.equal(fixture.workers[0].alive, false);
  const retried = await fixture.manager.start(startOptions());
  assert.equal(retried.state, 'recording');
  await fixture.manager.stop(retried.recordingId);
  assert.equal((await terminalStatus(fixture.manager, retried.recordingId)).state, 'completed');
});

test('unexpected capture termination retains artifacts and releases observers with a failed result', { timeout: 10_000 }, async (t) => {
  const fixture = await managerFixture(t);
  const started = await fixture.manager.start(startOptions());
  fixture.captures[0].kill();
  const stopped = await terminalStatus(fixture.manager, started.recordingId);
  assert.equal(stopped.state, 'failed');
  assert.equal(stopped.manifest.error.code, 'CAPTURE_ENDED_EARLY');
  assert.equal(stopped.manifest.quality.fixtureAnalysisCompleted, true);
  assert.equal(fixture.workers[0].alive, false);
  assert.doesNotThrow(() => fixture.guard('tap', 'Windows Phone 8.1'));
  const stored = JSON.parse(await readFile(stopped.manifestPath, 'utf8'));
  assert.equal(stored.state, 'failed');
  assert.equal(stored.error.code, 'CAPTURE_ENDED_EARLY');
});
