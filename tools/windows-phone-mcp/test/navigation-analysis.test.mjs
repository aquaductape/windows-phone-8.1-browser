import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyzeNavigation, buildNavigationArtifacts, classifyScreenText, navigationEventTimeMs } from '../dist/navigation-analysis.js';

const origin = 9007199254740993123n;
const tick = ms => String(origin + BigInt(Math.round(ms * 10000)));
const manifest = (overrides = {}) => ({
  schemaVersion: 1, recordingId: 'f'.repeat(32), label: 'navigation reference', vmName: 'Windows Phone 8.1',
  mode: 'manual', state: 'finalizing', createdUtc: '2026-12-10T00:00:00Z', durationLimitMs: 10000,
  artifacts: {}, capture: { width: 480, height: 800 }, inputClock: { qpcFrequency: '10000000' },
  sourceClockAlignment: { method: 'exact_unique_wgc_timestamp_match', absoluteFirstFrameWgc100ns: String(origin), absoluteFirstFrameQpc: String(origin) },
  progress: {}, warnings: [], ...overrides,
});
const frames = () => Array.from({ length: 31 }, (_, index) => ({ frameIndex: index, sourcePts: String(index * 1000000), sourceTimeBase: '1/10000000',
  videoTimeMs: index * 100, pixelSha256: (index < 3 ? 'a' : index < 8 ? 'b' : 'c').repeat(64) }));
const mouse = (kind, at, x = 100, y = 200, extra = {}) => ({ event: 'mouse', kind, button: kind === 'move' ? null : 'left',
  observedQpcTicks: tick(at), displayX: x, displayY: y, insideDisplay: true, scope: 'display', injected: false, ...extra });
const contact = (id, start, end, from = [100, 200], to = from, extra = {}) => [
  { event: 'action_requested', action: { type: 'tap', x: from[0], y: from[1], hold_ms: end - start } },
  { event: 'action_begin', actionId: id, action: 'tap', actualQpcTicks: tick(start) },
  { event: 'gesture_dispatch', actionId: id, inputKind: 'touch', phase: 'down', x: from[0], y: from[1], ok: true, dispatchBeforeQpcTicks: tick(start), dispatchAfterQpcTicks: tick(start + 0.1) },
  { event: 'gesture_dispatch', actionId: id, inputKind: 'touch', phase: 'up', x: to[0], y: to[1], ok: true, dispatchBeforeQpcTicks: tick(end), dispatchAfterQpcTicks: tick(end + 0.1) },
  { event: 'action_end', actionId: id, action: 'tap', ok: true, actualQpcTicks: tick(end + 0.1), ...extra },
];
const analyze = (events, extra = {}) => analyzeNavigation({ manifest: manifest(), events, frames: frames(), ...extra });
const contactCheckpoints = step => step.expectedCheckpoints.filter(checkpoint => checkpoint.stage === 'during_contact');
const legacyCheckpoints = step => step.expectedCheckpoints.filter(checkpoint => ['before_input', 'first_frame_after_input', 'post_input_observation'].includes(checkpoint.stage));
const releaseCheckpoints = step => step.expectedCheckpoints.filter(checkpoint => checkpoint.stage === 'after_release');
const denseFrames = (end = 2000, step = 10) => Array.from({ length: Math.floor(end / step) + 1 }, (_, index) => ({
  frameIndex: index * 3 + 7, videoTimeMs: index * step, sourcePts: String(index * step * 10000),
  sourceTimeBase: '1/10000000', pixelSha256: 'a'.repeat(64),
}));

function assertOriginalHeldFrames(step, sourceFrames) {
  const originals = new Map(sourceFrames.map(frame => [frame.frameIndex, frame]));
  const checkpoints = contactCheckpoints(step);
  assert.equal(new Set(checkpoints.map(checkpoint => checkpoint.frameIndex)).size, checkpoints.length);
  assert.deepEqual(checkpoints.map(checkpoint => checkpoint.videoTimeMs), checkpoints.map(checkpoint => checkpoint.videoTimeMs).sort((a, b) => a - b));
  for (const checkpoint of checkpoints) {
    const frame = originals.get(checkpoint.frameIndex);
    assert.ok(frame, 'checkpoint must reference a captured frame, not an interpolated sample');
    for (const field of ['videoTimeMs', 'sourcePts', 'sourceTimeBase', 'pixelSha256']) assert.equal(checkpoint[field], frame[field], field);
    assert.ok(checkpoint.videoTimeMs > checkpoint.contactStartVideoTimeMs, 'the contact has already begun');
    assert.ok(checkpoint.videoTimeMs < checkpoint.contactEndVideoTimeMs, 'the release has not happened yet');
    assert.equal(checkpoint.contactOffsetMs, checkpoint.videoTimeMs - checkpoint.contactStartVideoTimeMs);
    assert.equal(checkpoint.pointerState.buttons, 1);
    assert.equal(checkpoint.pointerState.source, 'last_observed_contact_point');
    assert.equal(checkpoint.source, 'native_capture');
    assert.equal(checkpoint.exactPixelEqualityExpected, false);
    assert.ok(checkpoint.selectionReasons.length > 0);
    assert.deepEqual(checkpoint.exportToolArguments, { frame_index: frame.frameIndex });
  }
  return checkpoints;
}

test('QPC mapping preserves large absolute counters before converting a small relative interval', () => {
  assert.equal(navigationEventTimeMs(manifest(), { observedQpcTicks: tick(123.4567) }), 123.4567);
  assert.equal(navigationEventTimeMs(manifest(), { observedQpcTicks: tick(-12.5) }), -12.5);
  const wgc = 1000000000000000000n;
  const qpc = wgc * 24n / 10n;
  const alternate = manifest({ inputClock: { qpcFrequency: '24000000' }, sourceClockAlignment: {
    method: 'exact_unique_wgc_timestamp_match', absoluteFirstFrameWgc100ns: String(wgc), absoluteFirstFrameQpc: String(qpc),
  } });
  assert.equal(navigationEventTimeMs(alternate, { observedQpcTicks: String(qpc + 24000n) }), 1);
});

test('native input time remains unknown when the exact clock join is missing, regardless of relativeMs', () => {
  const unaligned = manifest({ sourceClockAlignment: { method: 'unavailable', absoluteFirstFrameQpc: null } });
  assert.equal(navigationEventTimeMs(unaligned, { observedQpcTicks: tick(100), relativeMs: 100 }), null);
  const result = analyze(contact('tap', 100, 180), { manifest: unaligned });
  assert.equal(result.events[0].startVideoTimeMs, null);
  assert.equal(result.events[0].replay.supported, false);
  assert.equal(result.events[0].browserReplay.supported, false);
  assert.match(result.warnings.join(' '), /alignment/);
});

test('conservative visual rules label landmarks and preserve unknown or conflicting screen identities', () => {
  assert.deepEqual([classifyScreenText("People Kid's Corner 8:30").app, classifyScreenText("People Kid's Corner 8:30").page], ['Shell', 'Start']);
  const appList = classifyScreenText('Alarms Battery saver Calculator Calendar Camera Cortana Data Sense');
  assert.equal(appList.page, 'App List');
  assert.equal(appList.confidence, 'heuristic');
  assert.equal(appList.guestStateConfirmed, false);
  assert.equal(classifyScreenText('SETTINGS system applications').app, 'Settings');
  for (const text of ['Settings', 'Calendar 9', 'Unrecognized app content', "Kid's corner People Office recent places"]) {
    assert.equal(classifyScreenText(text).app, null, text);
  }
});

test('actual native OCR supports paired clipped Start labels without guessing on a partial transition', () => {
  const start = classifyScreenText("8:20 ake GSM Networ Wed id's Corner");
  assert.equal(start.app, 'Shell');
  assert.equal(start.page, 'Start');
  assert.deepEqual(start.evidence, ['ake gsm networ', "id's corner"]);
  assert.equal(start.confidence, 'heuristic');
  assert.equal(classifyScreenText("id's Corner 8:20 Batte Calc Cam Cort").page, null);
  const list = classifyScreenText('8:20 Alarms Battery Saver Calculator Calendar Camera Cortana');
  assert.equal(list.page, 'App List');
});

test('scripted contact traces expose actual timing, source evidence, and native replay coordinates', () => {
  const result = analyze(contact('tap-1', 250, 330));
  const event = result.events[0];
  assert.equal(event.kind, 'tap');
  assert.equal(event.durationMs, 80.1);
  assert.equal(event.startVideoTimeMs, 250);
  assert.equal(event.endVideoTimeMs, 330.1);
  assert.equal(event.source, 'vendor_guest_input');
  assert.equal(event.guestDeliveryConfirmed, false);
  assert.equal(event.complete, true);
  assert.deepEqual(event.replay.actions[0].action, { type: 'tap', x: 100, y: 200, hold_ms: 80 });
  assert.equal(event.dispatchCount, 2);
  assert.equal(event.browserReplay.supported, true);
  assert.equal(event.browserReplay.source, 'vendor_guest_input');
  assert.equal(event.browserReplay.pointerType, 'touch');
});

test('stationary contact refresh packets retain long-press duration without inventing a swipe', () => {
  const rows = contact('hold', 200, 1700);
  rows.splice(3, 0, ...[500, 700, 1000, 1300, 1600].map(at => ({ event: 'gesture_dispatch', actionId: 'hold', inputKind: 'touch', phase: 'move', x: 100, y: 200,
    ok: true, dispatchBeforeQpcTicks: tick(at), dispatchAfterQpcTicks: tick(at + .1) })));
  const event = analyze(rows).events[0];
  assert.equal(event.kind, 'long_press');
  assert.equal(event.metrics.pathLengthPx, 0);
  assert.equal(event.path.length, 7);
  assert.equal(event.durationMs, 1500.1);
});

test('failed or interrupted scripted contacts are retained but never advertised as successful replay steps', () => {
  for (const rows of [contact('failed', 100, 180, undefined, undefined, { ok: false }), contact('missing-end', 100, 180).slice(0, -1)]) {
    const result = analyze(rows);
    assert.equal(result.events[0].kind, 'incomplete_gesture');
    assert.equal(result.events[0].complete, false);
    assert.equal(result.events[0].replay.supported, false);
    assert.match(result.warnings.join(' '), /Incomplete/);
  }
});

test('manual swipe metrics retain every point and expose direction, distance, velocity, and injected flags', () => {
  const result = analyze([mouse('down', 100, 400, 450), mouse('move', 200, 250, 450, { injected: true }), mouse('up', 400, 40, 450)]);
  const event = result.events[0];
  assert.equal(event.kind, 'swipe');
  assert.equal(event.source, 'host_observation');
  assert.equal(event.durationMs, 300);
  assert.equal(event.metrics.direction, 'left');
  assert.equal(event.metrics.displacementPx, 360);
  assert.equal(event.metrics.pathLengthPx, 360);
  assert.equal(event.metrics.averageSpeedPxPerSecond, 1200);
  assert.equal(event.metrics.peakSegmentSpeedPxPerSecond, 1500);
  assert.equal(event.injected, true);
  assert.deepEqual(event.replay.actions[0].action.points, [{ x: 400, y: 450, at_ms: 0 }, { x: 250, y: 450, at_ms: 100 }, { x: 40, y: 450, at_ms: 300 }]);
});

test('manual contacts that leave the display preserve out-of-bounds evidence and reject SDK replay hints', () => {
  const event = analyze([mouse('down', 100, 450, 450), mouse('move', 200, 490, 450, { insideDisplay: false, scope: 'active_drag' }),
    mouse('up', 300, 600, 450, { insideDisplay: false, scope: 'active_drag' })]).events[0];
  assert.equal(event.path.at(-1).x, 600);
  assert.equal(event.complete, true);
  assert.equal(event.replay.supported, false);
  assert.match(event.replay.reason, /left the native display/);
  assert.equal(event.browserReplay.supported, true);
  assert.equal(event.browserReplay.includesOutsideDisplay, true);
  assert.equal(event.browserReplay.coordinateMapping.clampCoordinates, false);
  assert.deepEqual(event.browserReplay.points, [{ x: 450, y: 450, at_ms: 0 }, { x: 490, y: 450, at_ms: 100 }, { x: 600, y: 450, at_ms: 200 }]);
});

test('browser fixtures preserve the recorded leftward release outside the display without rounding or clamping', () => {
  const event = analyze([mouse('down', 100.1234, 470, 681), mouse('move', 500.25, 215.5, 650.25),
    mouse('up', 1038.3596, -133, 629, { insideDisplay: false, scope: 'active_drag' })]).events[0];
  assert.equal(event.kind, 'swipe');
  assert.equal(event.replay.supported, false, 'native SDK limits remain unchanged');
  const fixture = event.browserReplay;
  assert.equal(fixture.supported, true);
  assert.equal(fixture.kind, 'pointer_path');
  assert.equal(fixture.source, 'host_observation');
  assert.equal(fixture.pointerType, 'mouse');
  assert.equal(fixture.button, 'left');
  assert.equal(fixture.guestDeliveryConfirmed, false);
  assert.deepEqual(fixture.nativeViewport, { width: 480, height: 800 });
  assert.deepEqual(fixture.points, [
    { x: 470, y: 681, at_ms: 0 }, { x: 215.5, y: 650.25, at_ms: 400.1266 }, { x: -133, y: 629, at_ms: 938.2362 },
  ]);
  assert.equal(fixture.includesOutsideDisplay, true);
  assert.equal(fixture.coordinateMapping.target, 'rendered_device_display_content_rect');
  assert.equal(fixture.coordinateMapping.pageX, 'element.left + x * (element.width / nativeViewport.width)');
});

test('manual skin-frame clicks remain frame interactions rather than fabricated guest hardware buttons', () => {
  const event = analyze([mouse('down', 100, 80, 850, { insideDisplay: false, scope: 'emulator_frame' }),
    mouse('up', 200, 80, 850, { insideDisplay: false, scope: 'emulator_frame' })]).events[0];
  assert.equal(event.kind, 'frame_interaction');
  assert.equal(event.replay.supported, false);
  assert.match(event.replay.reason, /identity was not observed/);
  assert.equal(event.button, undefined);
  assert.equal(event.browserReplay.supported, false);
});

test('overlapping mouse buttons and unfinished drags are not silently converted into clean touch replays', () => {
  const result = analyze([mouse('down', 100), mouse('down', 110, 101, 201, { button: 'right' }), mouse('move', 120, 200, 300),
    mouse('up', 180, 210, 310, { button: 'right' })]);
  assert.equal(result.events.length, 2);
  assert.equal(result.events.find(event => event.mouseButton === 'left').complete, false);
  assert.equal(result.events.find(event => event.mouseButton === 'right').simultaneousButtons, true);
  assert.ok(result.events.every(event => event.replay.supported === false));
  assert.ok(result.events.every(event => event.browserReplay.supported === false));
});

test('a completed but overlapping mouse contact never becomes a clean browser fixture', () => {
  const result = analyze([mouse('down', 100), mouse('down', 110, 101, 201, { button: 'right' }),
    mouse('up', 180, 101, 201, { button: 'right' }), mouse('up', 200)]);
  assert.ok(result.events.every(event => event.complete === true));
  assert.ok(result.events.every(event => event.browserReplay.supported === false));
});

test('double tap retains two separate contact paths and the actual inter-contact gap', () => {
  const result = analyze([mouse('down', 100), mouse('up', 180), mouse('down', 350, 105, 203), mouse('up', 430, 105, 203)]);
  const event = result.events[0];
  assert.equal(result.events.length, 1);
  assert.equal(event.kind, 'double_tap');
  assert.equal(event.interTapGapMs, 170);
  assert.equal(event.contacts.length, 2);
  assert.equal(event.durationMs, 330);
  assert.deepEqual(event.replay.actions.map(action => action.at_ms), [0, 250]);
  assert.equal(event.browserReplay.supported, true);
  assert.equal(event.browserReplay.kind, 'pointer_sequence');
  assert.deepEqual(event.browserReplay.contacts.map(contact => contact.at_ms), [0, 250]);
  assert.deepEqual(event.browserReplay.contacts[1].points, [{ x: 105, y: 203, at_ms: 0 }, { x: 105, y: 203, at_ms: 80 }]);
});

test('wheel observations do not fabricate native guest touch trajectories', () => {
  const event = analyze([mouse('horizontal_wheel', 500, 240, 400, { button: null, wheelDelta: -120 })]).events[0];
  assert.equal(event.kind, 'wheel');
  assert.equal(event.axis, 'x');
  assert.equal(event.wheelDelta, -120);
  assert.equal(event.replay.supported, false);
});

test('literal scripted text and hardware button identities remain available for reproducing the observed action', () => {
  const content = '📱 literal $(Get-Process) `text`';
  const rows = [
    { event: 'action_requested', action: { type: 'text', text: content } },
    { event: 'action_begin', actionId: 'text', action: 'text', actualQpcTicks: tick(100) },
    { event: 'gesture_dispatch', actionId: 'text', inputKind: 'text', phase: 'text', characters: content.length, ok: true, dispatchBeforeQpcTicks: tick(100), dispatchAfterQpcTicks: tick(110) },
    { event: 'action_end', actionId: 'text', ok: true, actualQpcTicks: tick(110) },
    { event: 'action_begin', actionId: 'start', action: 'button', actualQpcTicks: tick(1000) },
    { event: 'gesture_dispatch', actionId: 'start', inputKind: 'button', phase: 'press', button: 'Start', ok: true, dispatchBeforeQpcTicks: tick(1000), dispatchAfterQpcTicks: tick(1001) },
    { event: 'action_end', actionId: 'start', ok: true, actualQpcTicks: tick(1001) },
  ];
  const result = analyze(rows);
  assert.equal(result.events[0].text, content);
  assert.equal(result.events[0].replay.actions[0].action.text, content);
  assert.equal(result.events[1].kind, 'hardware_button');
  assert.deepEqual(result.events[1].replay.actions[0].action, { type: 'button', button: 'Start' });
});

test('a rejected action request cannot supply the literal replay data for a later successful action', () => {
  const result = analyze([
    { event: 'action_requested', action: { type: 'text', text: 'rejected earlier text' } },
    { id: 'rejected', ok: false, error: { code: 'INVALID_ARGUMENT' } },
    { event: 'action_requested', action: { type: 'text', text: 'actual later text' } },
    { event: 'action_begin', actionId: 'later', action: 'text', actualQpcTicks: tick(100) },
    { event: 'gesture_dispatch', actionId: 'later', inputKind: 'text', phase: 'text', ok: true, dispatchBeforeQpcTicks: tick(100), dispatchAfterQpcTicks: tick(110) },
    { event: 'action_end', actionId: 'later', ok: true, actualQpcTicks: tick(110) },
  ]);
  assert.equal(result.events[0].text, 'actual later text');
  assert.equal(result.events[0].replay.actions[0].action.text, 'actual later text');
});

test('automatic scenario checkpoints point at original frames and never invent manually expected behavior', () => {
  const result = analyze(contact('tap', 250, 330));
  const step = result.scenario.steps[0];
  assert.equal(step.beforeFrame.frameIndex, 2);
  assert.equal(step.firstFrameAfterInput.frameIndex, 4);
  assert.equal(step.observationFrame.frameIndex, 10);
  assert.deepEqual(legacyCheckpoints(step).map(check => check.frameIndex), [2, 4, 10]);
  assert.ok(step.expectedCheckpoints.every(check => check.source === 'native_capture' && check.exactPixelEqualityExpected === false));
  assert.equal(step.expectedAssertions, undefined);
  assert.equal(step.bugNotes, undefined);
  assert.equal(step.beforeScreen.classification.app, null);
});

test('stationary holds include original frames throughout the press, before the release', () => {
  const sourceFrames = denseFrames(1600);
  const step = analyze([mouse('down', 100, 35, 302), mouse('up', 1400, 35, 302)], { frames: sourceFrames }).scenario.steps[0];
  const checkpoints = assertOriginalHeldFrames(step, sourceFrames);
  assert.ok(checkpoints.length >= 10, 'a long stationary hold needs checks while the tile remains pressed');
  assert.ok(checkpoints[0].videoTimeMs <= 120, 'include the first visible pressed state');
  assert.ok(checkpoints.at(-1).videoTimeMs >= 1380, 'include the held state just before release');
  for (let index = 1; index < checkpoints.length; index++) assert.ok(checkpoints[index].videoTimeMs - checkpoints[index - 1].videoTimeMs <= 110);
  assert.ok(checkpoints.every(checkpoint => checkpoint.contactIndex === 0 && checkpoint.pointerState.x === 35 && checkpoint.pointerState.y === 302));
  assert.equal(step.input.path.length, 2, 'checkpoints must not invent extra input samples');
  const coverage = step.heldContactCoverage;
  assert.equal(coverage.targetIntervalMs, 100);
  assert.equal(coverage.maxCheckpointsPerContact, 64);
  assert.equal(coverage.totalCheckpoints, checkpoints.length);
  assert.equal(coverage.contacts[0].selectedCheckpoints, checkpoints.length);
  assert.equal(coverage.contacts[0].truncated, false);
  assert.ok(coverage.contacts[0].maxGapMs <= 110);
});

test('held emulator-skin contacts get original display evidence without inventing hardware or touch replay', () => {
  const sourceFrames = denseFrames(2000);
  const rows = [mouse('down', 100, 59, 853, { insideDisplay: false, scope: 'emulator_frame' }),
    mouse('move', 500, 60, 851, { insideDisplay: false, scope: 'active_drag' }),
    mouse('up', 1200, 60, 851, { insideDisplay: false, scope: 'emulator_frame' })];
  const result = analyze(rows, { frames: sourceFrames }), step = result.scenario.steps[0];
  const checkpoints = step.expectedCheckpoints.filter(checkpoint => checkpoint.stage === 'during_frame_contact');
  assert.ok(checkpoints.length >= 10, 'the visual response while a skin press remains held must be sampled');
  assert.equal(contactCheckpoints(step).length, 0, 'skin presses must not become display contacts');
  assert.equal(step.input.kind, 'frame_interaction');
  assert.equal(step.input.button, undefined);
  assert.equal(step.input.replay.supported, false);
  assert.equal(step.input.browserReplay.supported, false);
  assert.deepEqual(step.input.path.map(point => [point.x, point.y, point.atMs]), [[59, 853, 0], [60, 851, 400], [60, 851, 1100]]);
  for (const checkpoint of checkpoints) {
    const original = sourceFrames.find(frame => frame.frameIndex === checkpoint.frameIndex);
    assert.ok(original);
    assert.equal(checkpoint.contactScope, 'emulator_frame');
    assert.equal(checkpoint.coordinateSpace, 'native_display_relative_emulator_skin_pixels');
    assert.ok(checkpoint.videoTimeMs > 100 && checkpoint.videoTimeMs < 1200);
    for (const field of ['videoTimeMs', 'sourcePts', 'sourceTimeBase', 'pixelSha256']) assert.equal(checkpoint[field], original[field]);
    assert.equal(checkpoint.pointerState.y, checkpoint.videoTimeMs < 500 ? 853 : 851);
    assert.equal(checkpoint.pointerState.buttons, 1);
    assert.equal(checkpoint.button, undefined);
  }
  assert.equal(result.summary.duringFrameContactCheckpoints, checkpoints.length);
  assert.equal(step.heldContactCoverage.contacts[0].contactScope, 'emulator_frame');
});

test('post-release checkpoints expose transient continuing motion hidden by legacy endpoints', () => {
  const sourceFrames = denseFrames(2000).map(frame => ({ ...frame,
    pixelSha256: (frame.videoTimeMs >= 600 && frame.videoTimeMs <= 700 ? 'b' : 'a').repeat(64),
  }));
  const step = analyze([mouse('down', 100), mouse('up', 400)], { frames: sourceFrames }).scenario.steps[0];
  const checkpoints = releaseCheckpoints(step);
  assert.ok(checkpoints.some(checkpoint => checkpoint.pixelSha256 === 'b'.repeat(64)), 'compare the native visual effect after release, not just its endpoints');
  assert.ok(legacyCheckpoints(step).every(checkpoint => checkpoint.pixelSha256 === 'a'.repeat(64)));
  assert.equal(step.observationFrame.videoTimeMs, 1150, 'the legacy observation window remains unchanged');
  assert.equal(new Set(checkpoints.map(checkpoint => checkpoint.frameIndex)).size, checkpoints.length);
  for (const checkpoint of checkpoints) {
    const original = sourceFrames.find(frame => frame.frameIndex === checkpoint.frameIndex);
    assert.ok(original);
    assert.ok(checkpoint.videoTimeMs > 400 && checkpoint.videoTimeMs < 2000);
    assert.equal(checkpoint.releaseVideoTimeMs, 400);
    assert.equal(checkpoint.releaseOffsetMs, checkpoint.videoTimeMs - 400);
    assert.equal(checkpoint.observationEndVideoTimeMs, 2000);
    for (const field of ['videoTimeMs', 'sourcePts', 'sourceTimeBase', 'pixelSha256']) assert.equal(checkpoint[field], original[field]);
    assert.equal(checkpoint.pointerState, undefined, 'post-release visual evidence must not manufacture a pointer observation');
    assert.equal(checkpoint.animationCompleted, undefined);
  }
  assert.equal(step.postReleaseCoverage.targetIntervalMs, 50);
  assert.equal(step.postReleaseCoverage.maxCheckpoints, 32);
  assert.equal(step.postReleaseCoverage.selectedCheckpoints, checkpoints.length);
});

test('late post-release visual changes remain indexed beyond the legacy 750ms window', () => {
  const sourceFrames = denseFrames(4000).map(frame => ({ ...frame,
    pixelSha256: (frame.videoTimeMs >= 1600 && frame.videoTimeMs <= 2200 ? 'b' : 'a').repeat(64),
  }));
  const step = analyze([mouse('down', 100), mouse('up', 400)], { frames: sourceFrames }).scenario.steps[0];
  assert.ok(legacyCheckpoints(step).every(checkpoint => checkpoint.pixelSha256 === 'a'.repeat(64)));
  const checkpoints = releaseCheckpoints(step);
  assert.ok(checkpoints.some(checkpoint => checkpoint.videoTimeMs > 1150 && checkpoint.pixelSha256 === 'b'.repeat(64)));
  assert.ok(checkpoints.some(checkpoint => checkpoint.selectionReasons.includes('pixel_change_started')));
  assert.ok(checkpoints.every(checkpoint => checkpoint.videoTimeMs < 3400));
  assert.equal(step.postReleaseCoverage.observationEndVideoTimeMs, 3400);
  assert.equal(step.visiblePixelChanges.windowEndMs, 1150, 'observed change-window semantics stay compatible');
});

test('post-release sampling stops strictly before the next contact and retains truthful sparse coverage', () => {
  const sourceFrames = denseFrames(3000);
  const result = analyze([mouse('down', 100, 20, 200), mouse('up', 300, 20, 200),
    mouse('down', 900, 400, 200), mouse('up', 1000, 400, 200)], { frames: sourceFrames });
  const first = result.scenario.steps[0], checkpoints = releaseCheckpoints(first);
  assert.ok(checkpoints.length > 0);
  assert.ok(checkpoints.every(checkpoint => checkpoint.videoTimeMs > 300 && checkpoint.videoTimeMs < 900));
  assert.equal(first.postReleaseCoverage.observationEndVideoTimeMs, 900);
  const sparse = analyze([mouse('down', 100), mouse('up', 300)], { frames: [
    { frameIndex: 5, videoTimeMs: 0 }, { frameIndex: 6, videoTimeMs: 300 },
    { frameIndex: 40, videoTimeMs: 500 }, { frameIndex: 90, videoTimeMs: 2000 }, { frameIndex: 100, videoTimeMs: 3300 },
  ] }).scenario.steps[0];
  assert.deepEqual(releaseCheckpoints(sparse).map(checkpoint => checkpoint.frameIndex), [40, 90]);
  assert.equal(sparse.postReleaseCoverage.sourceFrames, 2);
  assert.equal(sparse.postReleaseCoverage.maxGapMs, 1500);
});

test('unknown, incomplete and overlapping contacts cannot claim post-release checkpoints', () => {
  const results = [
    analyze([mouse('down', 100), mouse('up', 600)], { manifest: manifest({ sourceClockAlignment: { method: 'unavailable' } }) }),
    analyze([mouse('down', 100), mouse('move', 300, 200, 200)]),
    analyze([mouse('down', 100), mouse('down', 110, 100, 200, { button: 'right' }),
      mouse('up', 500, 100, 200, { button: 'right' }), mouse('up', 600)]),
  ];
  for (const result of results) assert.ok(result.scenario.steps.every(step => releaseCheckpoints(step).length === 0));
});

test('dense post-release change bursts stay bounded, deterministic and explicit about sampling limits', () => {
  const sourceFrames = denseFrames(4000).map(frame => ({ ...frame,
    pixelSha256: frame.videoTimeMs > 300 && frame.videoTimeMs < 3300 && frame.videoTimeMs % 80 < 20 ? 'b'.repeat(64) : 'a'.repeat(64),
  }));
  const rows = [mouse('down', 100), mouse('up', 300)];
  const first = analyze(rows, { frames: sourceFrames }), second = analyze(rows, { frames: sourceFrames });
  const step = first.scenario.steps[0], checkpoints = releaseCheckpoints(step);
  assert.ok(checkpoints.length <= 32);
  assert.deepEqual(checkpoints, releaseCheckpoints(second.scenario.steps[0]));
  assert.ok(step.postReleaseCoverage.candidateCheckpoints > checkpoints.length);
  assert.equal(step.postReleaseCoverage.truncated, true);
  assert.equal(step.postReleaseCoverage.selectedCheckpoints, checkpoints.length);
  assert.ok(step.postReleaseCoverage.maxGapMs > 0);
  assert.equal(step.input.path.length, rows.length, 'visual checkpoints must not add input packets');
  assert.match(first.warnings.join(' '), /post-release windows exceed/);
});

test('moving edge presses expose a held-only tilt that before/after checkpoints miss', () => {
  const sourceFrames = denseFrames(1600).map(frame => ({ ...frame, pixelSha256: (frame.videoTimeMs >= 250 && frame.videoTimeMs <= 450 ? 'b' : 'a').repeat(64) }));
  const rows = [mouse('down', 100, 100, 200), mouse('move', 300, 20, 200), mouse('move', 550, 100, 80),
    mouse('move', 800, 220, 200), mouse('up', 1000, 100, 200)];
  const result = analyze(rows, { frames: sourceFrames });
  const step = result.scenario.steps[0], checkpoints = assertOriginalHeldFrames(step, sourceFrames);
  assert.ok(checkpoints.some(checkpoint => checkpoint.pixelSha256 === 'b'.repeat(64)), 'a transient held appearance must become test evidence');
  assert.ok(step.expectedCheckpoints.filter(checkpoint => checkpoint.stage !== 'during_contact').every(checkpoint => checkpoint.pixelSha256 === 'a'.repeat(64)));
  for (const checkpoint of checkpoints) {
    const observed = step.input.path.filter(point => point.videoTimeMs <= checkpoint.videoTimeMs).at(-1);
    assert.deepEqual([checkpoint.pointerState.x, checkpoint.pointerState.y], [observed.x, observed.y], 'pointer state uses an observed coordinate without interpolating the trajectory');
  }
  assert.deepEqual(step.input.browserReplay.points, [
    { x: 100, y: 200, at_ms: 0 }, { x: 20, y: 200, at_ms: 200 }, { x: 100, y: 80, at_ms: 450 },
    { x: 220, y: 200, at_ms: 700 }, { x: 100, y: 200, at_ms: 900 },
  ], 'adding checkpoints must preserve the complete original contact path');
});

test('double taps keep held checkpoints inside each separate contact and out of the button-up gap', () => {
  const sourceFrames = denseFrames(1000);
  const step = analyze([mouse('down', 100), mouse('up', 180), mouse('down', 350, 105, 203), mouse('up', 430, 105, 203)], { frames: sourceFrames }).scenario.steps[0];
  assert.equal(step.input.kind, 'double_tap');
  const checkpoints = assertOriginalHeldFrames(step, sourceFrames);
  assert.ok(checkpoints.some(checkpoint => checkpoint.contactIndex === 0));
  assert.ok(checkpoints.some(checkpoint => checkpoint.contactIndex === 1));
  assert.ok(checkpoints.every(checkpoint => checkpoint.videoTimeMs > 100 && checkpoint.videoTimeMs < 180 || checkpoint.videoTimeMs > 350 && checkpoint.videoTimeMs < 430));
  for (const checkpoint of checkpoints) {
    assert.deepEqual([checkpoint.contactStartVideoTimeMs, checkpoint.contactEndVideoTimeMs], checkpoint.contactIndex === 0 ? [100, 180] : [350, 430]);
  }
});

test('an isolated tap followed by an overlapping-button tap never becomes a clean double tap', () => {
  const result = analyze([mouse('down', 100), mouse('up', 180), mouse('down', 350, 105, 203),
    mouse('down', 360, 105, 203, { button: 'right' }), mouse('up', 420, 105, 203, { button: 'right' }),
    mouse('up', 430, 105, 203)], { frames: denseFrames(1000) });
  assert.equal(result.events.length, 3, 'the first isolated contact must remain separate from both ambiguous contacts');
  assert.ok(result.events.every(event => event.kind !== 'double_tap'));
  const isolated = result.scenario.steps.find(step => step.input.startVideoTimeMs === 100);
  assert.ok(contactCheckpoints(isolated).length > 0);
  const ambiguous = result.scenario.steps.filter(step => step.input.simultaneousButtons === true);
  assert.equal(ambiguous.length, 2);
  for (const step of ambiguous) {
    assert.equal(step.input.complete, true, 'the down/up evidence is still retained');
    assert.equal(step.input.browserReplay.supported, false);
    assert.equal(contactCheckpoints(step).length, 0, 'overlapping buttons cannot claim a single held-pointer state');
  }
});

test('a continuous animated hold gets useful bounded checkpoints instead of a screenshot per visual update', () => {
  const sourceFrames = denseFrames(3000).map(frame => ({ ...frame,
    pixelSha256: frame.videoTimeMs > 100 && frame.videoTimeMs < 2100
      ? Math.floor((frame.videoTimeMs - 100) / 40).toString(16).padStart(64, '0') : 'a'.repeat(64),
  }));
  const step = analyze([mouse('down', 100, 35, 302), mouse('up', 2100, 35, 302)], { frames: sourceFrames }).scenario.steps[0];
  const checkpoints = assertOriginalHeldFrames(step, sourceFrames);
  assert.ok(checkpoints.length >= 15 && checkpoints.length <= 30, 'periodic checks cover the hold without following each 40ms visual update');
  assert.ok(step.expectedCheckpoints.filter(checkpoint => checkpoint.stage !== 'during_contact').every(checkpoint => checkpoint.pixelSha256 === 'a'.repeat(64)));
  assert.ok(checkpoints.every(checkpoint => checkpoint.pixelSha256 !== 'a'.repeat(64)), 'the held-only visual changes remain visible to the tests');
  assert.ok(checkpoints[0].videoTimeMs <= 120);
  assert.ok(checkpoints.at(-1).videoTimeMs >= 2080);
  assert.equal(step.heldContactCoverage.contacts[0].truncated, false, 'continuous animation should not exhaust the checkpoint cap');
});

test('missing clock alignment, unfinished contacts and intervals without captured interior frames never fabricate held checkpoints', () => {
  const unknownClock = manifest({ sourceClockAlignment: { method: 'unavailable' } });
  const cases = [
    analyze([mouse('down', 100), mouse('up', 600)], { manifest: unknownClock }),
    analyze([mouse('down', 100), mouse('move', 300, 200, 200)]),
    analyze([mouse('down', 100), mouse('up', 101)], { frames: [{ frameIndex: 7, videoTimeMs: 100 }, { frameIndex: 9, videoTimeMs: 101 }] }),
  ];
  for (const result of cases) assert.ok(result.scenario.steps.every(step => contactCheckpoints(step).length === 0));
});

test('noncontact input never claims a pressed pointer checkpoint', () => {
  const rows = [mouse('horizontal_wheel', 500, 240, 400, { button: null, wheelDelta: -120 }),
    { event: 'action_requested', action: { type: 'text', text: 'literal' } },
    { event: 'action_begin', actionId: 'text', action: 'text', actualQpcTicks: tick(1000) },
    { event: 'gesture_dispatch', actionId: 'text', inputKind: 'text', phase: 'text', ok: true, dispatchBeforeQpcTicks: tick(1000), dispatchAfterQpcTicks: tick(1100) },
    { event: 'action_end', actionId: 'text', ok: true, actualQpcTicks: tick(1100) }];
  const result = analyze(rows, { frames: denseFrames() });
  assert.ok(result.scenario.steps.length > 0);
  assert.ok(result.scenario.steps.every(step => contactCheckpoints(step).length === 0));
});

test('dense long contacts have a deterministic bounded held checkpoint set without truncating input', () => {
  const sourceFrames = denseFrames(180000, 100);
  const rows = [mouse('down', 100, 50, 200), ...Array.from({ length: 1000 }, (_, index) => mouse('move', 200 + index * 179, 50 + index % 300, 200 + index % 70)), mouse('up', 179900, 200, 250)];
  const first = analyze(rows, { frames: sourceFrames }), second = analyze(rows, { frames: sourceFrames });
  const step = first.scenario.steps[0], checkpoints = assertOriginalHeldFrames(step, sourceFrames);
  assert.ok(checkpoints.length > 0 && checkpoints.length <= 64, 'recording duration and dense motion must not create unbounded replay checks');
  assert.deepEqual(checkpoints, contactCheckpoints(second.scenario.steps[0]), 'selection must remain reproducible');
  assert.equal(step.input.path.length, rows.length);
  assert.equal(step.input.browserReplay.points.length, rows.length);
  const coverage = step.heldContactCoverage.contacts[0];
  assert.equal(coverage.selectedCheckpoints, checkpoints.length);
  assert.ok(coverage.sourceFramesDuringContact > checkpoints.length);
  assert.ok(coverage.candidateCheckpoints > coverage.selectedCheckpoints);
  assert.equal(coverage.truncated, true, 'a bounded subset must not pretend to exhaustively check a long hold');
  assert.ok(coverage.maxGapMs > step.heldContactCoverage.targetIntervalMs);
});

test('sparse source frames expose the actual during-contact coverage gap', () => {
  const sourceFrames = [0, 100, 200, 1000, 1100, 1500].map((videoTimeMs, frameIndex) => ({
    frameIndex: frameIndex + 20, videoTimeMs, sourcePts: String(videoTimeMs * 10000), sourceTimeBase: '1/10000000', pixelSha256: 'a'.repeat(64),
  }));
  const step = analyze([mouse('down', 100), mouse('up', 1100)], { frames: sourceFrames }).scenario.steps[0];
  const checkpoints = assertOriginalHeldFrames(step, sourceFrames);
  assert.deepEqual(checkpoints.map(checkpoint => checkpoint.videoTimeMs), [200, 1000]);
  const coverage = step.heldContactCoverage.contacts[0];
  assert.equal(coverage.sourceFramesDuringContact, 2);
  assert.equal(coverage.selectedCheckpoints, 2);
  assert.equal(coverage.truncated, false);
  assert.equal(coverage.maxGapMs, 800, 'coverage reports observed timestamp gaps rather than the nominal sample interval');
});

test('pixel changes and quiet sample intervals remain observations without causal animation claims', () => {
  const step = analyze(contact('tap', 250, 330)).scenario.steps[0];
  assert.equal(step.visiblePixelChanges.changedSampleCount, 2);
  assert.equal(step.visiblePixelChanges.firstObservedChangeMs, 300);
  assert.equal(step.visiblePixelChanges.lastObservedChangeMs, 800);
  assert.equal(step.visiblePixelChanges.causalAttributionConfirmed, false);
  assert.ok(step.observedQuietIntervals.some(interval => interval.startVideoTimeMs === 300 && interval.endVideoTimeMs === 700 && interval.sampledFrames === 5));
  assert.equal(step.animationCompleted, undefined);
});

test('OCR text, word geometry, and explicit heuristic labels remain available as evidence', () => {
  const boxes = [{ text: 'SETTINGS', words: [{ text: 'SETTINGS', x: 20, y: 50, width: 130, height: 30 }] }];
  const result = analyze(contact('tap', 250, 330), { screens: [{ frameIndex: 2, videoTimeMs: 200, path: 'frames/00000002.png', text: 'SETTINGS system applications', lines: boxes, source: 'windows_media_ocr', confidence: null }] });
  assert.equal(result.states[0].classification.app, 'Settings');
  assert.equal(result.states[0].classification.source, 'visual_heuristic');
  assert.equal(result.states[0].textConfidence, null);
  assert.deepEqual(result.states[0].lines, boxes);
  assert.equal(result.scenario.steps[0].beforeScreen.classification.guestStateConfirmed, false);
});

test('OCR checkpoints use original indexed frame timing and expose mismatched reported timestamps', () => {
  const result = analyze([], { screens: [{ frameIndex: 2, videoTimeMs: 999, text: 'SETTINGS system applications' },
    { frameIndex: 9999, videoTimeMs: 200, text: 'OFFICE recent places' },
    { frameIndex: -1, videoTimeMs: 200, text: 'OFFICE recent places' }] });
  assert.equal(result.states.length, 1);
  assert.equal(result.states[0].videoTimeMs, 200);
  assert.equal(result.states[0].reportedVideoTimeMs, 999);
  assert.equal(result.states[0].timestampMismatch, true);
  assert.equal(result.states[0].timestampSource, 'source_frame_index');
});

test('a stale screen label becomes unknown rather than claiming the guest stayed in that app', () => {
  const result = analyze(contact('late', 6000, 6080), { frames: [...frames(), { frameIndex: 99, videoTimeMs: 7000 }],
    screens: [{ frameIndex: 0, videoTimeMs: 0, text: 'OFFICE recent places' }] });
  assert.equal(result.scenario.steps[0].beforeScreen.stale, true);
  assert.equal(result.scenario.steps[0].beforeScreen.classification.app, null);
});

test('visible navigation without any manual mouse observations cannot certify a complete input event log', () => {
  const result = analyze([]);
  assert.equal(result.scenario.inputCoverage.rawManualObservations, 0);
  assert.equal(result.scenario.inputCoverage.manualGestureCoverage, 'not_verified');
  assert.equal(result.scenario.inputCoverage.completeGuestInputLogClaimed, false);
  assert.match(result.warnings.join(' '), /No manual mouse observations.*visible pixels changed/);
});

test('artifact builder writes an automatic reusable scenario and rejects journal paths outside the session', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'phone-navigation-analysis-'));
  t.after(async () => { assert.equal(path.dirname(directory), os.tmpdir()); await rm(directory, { recursive: true, force: true }); });
  await Promise.all([
    writeFile(path.join(directory, 'events.jsonl'), contact('tap', 250, 330).map(row => JSON.stringify(row)).join('\n')),
    writeFile(path.join(directory, 'frame-index.jsonl'), frames().map(row => JSON.stringify(row)).join('\n')),
    writeFile(path.join(directory, 'screen-telemetry.jsonl'), JSON.stringify({ frameIndex: 2, videoTimeMs: 200, text: 'SETTINGS system applications' }) + '\n'),
  ]);
  const built = await buildNavigationArtifacts(directory, manifest());
  assert.equal(built.summary.inputEvents, 1);
  const scenario = JSON.parse(await readFile(path.join(directory, built.artifacts.scenario), 'utf8'));
  assert.equal(scenario.schemaVersion, 1);
  assert.equal(scenario.recordingId, 'f'.repeat(32));
  assert.equal(scenario.steps[0].beforeScreen.classification.app, 'Settings');
  const journal = (await readFile(path.join(directory, built.artifacts.navigationEvents), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(journal[0].kind, 'tap');
  await assert.rejects(buildNavigationArtifacts(directory, manifest({ artifacts: { events: '../outside.jsonl' } })), /inside its session/);
});
