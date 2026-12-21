import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  artifactPath,
  joinWgcClock,
  parseFrameHash,
  parseShowInfo,
  qpcToWgc100ns,
  rationalTimestampNs,
  readClockObservations,
  summarizeFrameTiming,
  summarizeInputTraceQuality,
  verifyEncoderSourceMapping,
} from '../dist/recording-analysis.js';

const irregularTicks = [0n, 69441n, 138891n, 208319n, 277779n, 347223n, 416688n, 486102n,
  555568n, 625002n, 694477n, 763896n, 833350n, 902789n, 972251n, 1041684n];
const frames = (ticks = irregularTicks) => ticks.map((tick) => ({ pts: String(tick), timeBase: '1/10000000' }));
const origin = 9007199254740993123n;

test('rational timestamps preserve submillisecond timing beyond JavaScript integer precision', () => {
  assert.equal(rationalTimestampNs('9007199254740993123', '1/10000000'), 900719925474099312300n);
  assert.equal(rationalTimestampNs('3003', '1/90000'), 33366666n);
  assert.equal(rationalTimestampNs('-3', '1:10000000'), -300n);
  assert.equal(rationalTimestampNs('7', '1001/30000'), 233566666n);
  for (const [pts, base] of [['1.5', '1/1000'], ['3', '1/0'], ['3', 'invalid']]) {
    assert.throws(() => rationalTimestampNs(pts, base), /Invalid rational frame timestamp/);
  }
});

test('QPC conversion uses its actual frequency and integer arithmetic', () => {
  assert.equal(qpcToWgc100ns('3579545', '3579545'), 10000000n);
  assert.equal(qpcToWgc100ns('10738636', '3579545'), 30000002n);
  assert.equal(qpcToWgc100ns('9007199254740993123', '24000000'), 3752999689475413801n);
  for (const [ticks, frequency] of [['1', '0'], ['-1', '10000000'], ['1.1', '10']]) {
    assert.throws(() => qpcToWgc100ns(ticks, frequency), /Invalid QPC clock/);
  }
});

test('unique irregular compositor timestamps recover the exact video clock origin', () => {
  const observed = [origin - 123456n, ...irregularTicks.map((tick) => origin + tick), origin + 1111111n];
  const joined = joinWgcClock(frames(), observed.reverse().map(String), '24000000');
  assert.equal(joined.method, 'exact_unique_wgc_timestamp_match');
  assert.equal(joined.absoluteFirstFrameWgc100ns, String(origin));
  assert.equal(joined.absoluteFirstFrameQpc, '21617278211378383495');
  assert.equal(joined.matchedFrames, 16);
  assert.equal(joined.encodedFrames, 16);
  assert.equal(joined.candidateCount, 1);
  assert.equal(joined.qpcFrequency, '24000000');
});

test('clock alignment requires at least twelve actual samples', () => {
  const short = irregularTicks.slice(0, 11);
  const joined = joinWgcClock(frames(short), short.map((tick) => String(origin + tick)), '10000000');
  assert.equal(joined.method, 'unavailable');
  assert.equal(joined.absoluteFirstFrameWgc100ns, null);
  assert.match(joined.explanation, /12 encoded samples/);
});

test('clock alignment rejects duplicate or reversed source timestamps', () => {
  const observed = irregularTicks.map((tick) => String(origin + tick));
  for (const replacement of [irregularTicks[4], irregularTicks[4] - 1n]) {
    const damaged = [...irregularTicks];
    damaged[5] = replacement;
    const joined = joinWgcClock(frames(damaged), observed, '10000000');
    assert.equal(joined.method, 'unavailable');
    assert.equal(joined.absoluteFirstFrameWgc100ns, null);
    assert.match(joined.explanation, /not strictly increasing/);
  }
});

test('clock conversion reports a truthful rounding bound on lower-frequency QPC clocks', () => {
  const joined = joinWgcClock(frames(), irregularTicks.map((tick) => String(origin + tick)), '3579545');
  assert.equal(joined.method, 'exact_unique_wgc_timestamp_match');
  assert.ok(joined.wgcOriginToRawQpcRoundingBoundNs > 279);
  assert.ok(joined.qpcConversionRoundingBoundNs >= 380);
  assert.equal(joined.timestampResolutionNs, 100);
});

test('two equally exact timestamp sequences remain ambiguous', () => {
  const observed = [origin, origin + 10000000n].flatMap((offset) => irregularTicks.map((tick) => String(offset + tick)));
  const joined = joinWgcClock(frames(), observed, '10000000');
  assert.equal(joined.method, 'unavailable');
  assert.equal(joined.candidateCount, 2);
  assert.equal(joined.absoluteFirstFrameWgc100ns, null);
  assert.equal(joined.absoluteFirstFrameQpc, null);
  assert.match(joined.explanation, /Multiple exact timestamp alignments/);
});

test('a missing compositor observation prevents a partial match from becoming a clock origin', () => {
  const observed = irregularTicks.filter((_, index) => index !== 9).map((tick) => String(origin + tick));
  // Include unrelated observations so this also exercises complete-match
  // checking rather than only the insufficient-trace length guard.
  observed.push(String(origin - 1n), String(origin + 2000000n));
  const joined = joinWgcClock(frames(), observed, '10000000');
  assert.equal(joined.method, 'unavailable');
  assert.equal(joined.absoluteFirstFrameWgc100ns, null);
  assert.equal(joined.candidateCount, 0);
  assert.equal(joined.matchedFrames, 15);
});

test('cadence reports observed samples and gaps without inventing guest dropped frames', () => {
  const timing = summarizeFrameTiming(frames([0n, 100000n, 200000n, 500000n]));
  assert.equal(timing.sampledFrames, 4);
  assert.equal(timing.spanSeconds, 0.05);
  assert.equal(timing.observedSamplesPerSecond, 60);
  assert.equal(timing.intervalMs.p50, 10);
  assert.equal(timing.intervalMs.max, 30);
  assert.equal(timing.gapsAboveOneAndHalfMedian, 1);
  assert.equal(timing.guestDroppedFrames, null);
  assert.match(timing.explanation, /do not identify missing guest-generated frames/);
  const nonIncreasing = summarizeFrameTiming(frames([0n, 100000n, 100000n, 90000n]));
  assert.equal(nonIncreasing.nonIncreasingTimestampCount, 2);
  assert.equal(nonIncreasing.guestDroppedFrames, null);
  const empty = summarizeFrameTiming([]);
  assert.equal(empty.observedSamplesPerSecond, null);
  assert.equal(empty.intervalMs.p50, null);
});

test('framehash parsing keeps container time base, exact PTS, and repeated pixel hashes', () => {
  const digest = 'a'.repeat(64);
  const parsed = parseFrameHash(`#format: frame checksums\n#hash: SHA256\n#tb 0: 1/1000\n#media_type 0: video\n0, -1, -1, 7, 1536000, ${digest}\n0, 6, 6, 7, 1536000, ${digest}\n1, 7, 7, 7, 99, ${'b'.repeat(64)}\nnot a frame\n`);
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed.map((frame) => [frame.index, frame.pts, frame.duration, frame.bytes, frame.timeBase]),
    [[0, '-1', '7', 1536000, '1/1000'], [1, '6', '7', 1536000, '1/1000']]);
  assert.equal(parsed[0].sha256, parsed[1].sha256, 'static pixels remain a valid distinct timestamped sample');
});

test('showinfo parsing preserves original time base, native dimensions, and negative PTS', () => {
  const parsed = parseShowInfo(`[Parsed_showinfo_3 @ 000001] config in time_base: 1/10000000, frame_rate: 60/1\n[Parsed_showinfo_3 @ 000001] n:   0 pts:   -5 pts_time:-0.0000005 duration:0 fmt:bgra cl:unspecified sar:0/1 s:480x800 i:P iskey:1 type:I checksum:12AB34CD plane_checksum:[12AB34CD] mean:[46] stdev:[85.2]\nnoise\n[Parsed_showinfo_3 @ 000001] n:   1 pts:69441 pts_time:0.0069441 duration:0 fmt:bgra sar:0/1 s:480x800 i:P iskey:1 type:I checksum:89ABCDEF\n`);
  assert.equal(parsed.timeBase, '1/10000000');
  assert.deepEqual(parsed.frames, [
    { index: 0, pts: '-5', width: 480, height: 800, checksum: '12AB34CD', timeBase: '1/10000000' },
    { index: 1, pts: '69441', width: 480, height: 800, checksum: '89ABCDEF', timeBase: '1/10000000' },
  ]);
});

test('clock journals read real observer packets and nested legacy fields without rounding', () => {
  assert.deepEqual(readClockObservations([
    { event: 'frameClock', systemRelativeTicks: String(origin), observedQpcTicks: '123' },
    { payload: { systemRelativeTime100ns: '12345678901234567890' } },
    { systemRelativeTimeTicks: 12345 },
    { systemRelativeTicks: 9007199254740992 },
    { systemRelativeTicks: '1.5' },
  ]), [String(origin), '12345678901234567890', '12345']);
});

test('artifact paths stay within their recording session', () => {
  const session = path.resolve('test-recording-session');
  assert.equal(artifactPath(session, 'frames/00000002.png'), path.join(session, 'frames', '00000002.png'));
  for (const escaped of ['', '.', '../capture.mkv', 'frames/../../capture.mkv', path.resolve('other-session', 'capture.mkv')]) {
    assert.throws(() => artifactPath(session, escaped), /inside its session directory/);
  }
});

const cleanInputStop = () => ({
  event: 'stopped', reason: 'requested', eventsDropped: 0, unreleasedTouches: 0,
  unreleasedKeys: 0, manualActiveDrags: 0, cleanupTimedOut: false,
});

test('input trace quality certifies paired dispatches and actual worker cleanup summaries', () => {
  const quality = summarizeInputTraceQuality([
    { event: 'action_begin', actionId: 'tap-1' },
    { event: 'input_dispatch_begin', dispatchId: 1, actionId: 'tap-1' },
    { event: 'gesture_dispatch', dispatchId: 1, actionId: 'tap-1', ok: true, latenessMs: 0.2 },
    { event: 'input_dispatch_begin', dispatchId: 2, actionId: 'tap-1' },
    { event: 'gesture_dispatch', dispatchId: 2, actionId: 'tap-1', ok: true, latenessMs: 0.4 },
    { event: 'action_end', actionId: 'tap-1', ok: true },
    { event: 'mouse', observedQpcTicks: '100' },
    { source: 'wgc_clock_observer', event: 'stopped', frameCount: 100 },
    cleanInputStop(),
  ]);
  assert.equal(quality.tracesComplete, true);
  assert.equal(quality.inputCleanupSummaryCount, 1);
  assert.equal(quality.scriptedPacketCount, 2);
  assert.equal(quality.manualObservationCount, 1);
  assert.equal(quality.failedDispatchCount, 0);
  assert.equal(quality.dispatchesWithoutResult, 0);
  assert.equal(quality.actionsWithoutResult, 0);
  assert.equal(quality.dispatchLatenessMs.max, 0.4);
});

test('a clock observer stopped event cannot certify guest input cleanup', () => {
  for (const rows of [
    [],
    [{ source: 'wgc_clock_observer', event: 'stopped', frameCount: 100 }],
    [{ ...cleanInputStop(), source: 'wgc_clock_observer' }],
  ]) {
    const quality = summarizeInputTraceQuality(rows);
    assert.equal(quality.tracesComplete, false);
    assert.equal(quality.inputCleanupSummaryCount, 0);
  }
});

test('cleanup summaries require all counters with safe numeric values and an explicit boolean timeout', () => {
  const missingCounter = cleanInputStop();
  delete missingCounter.eventsDropped;
  for (const stopped of [
    missingCounter,
    { ...cleanInputStop(), eventsDropped: '0' },
    { ...cleanInputStop(), eventsDropped: -1 },
    { ...cleanInputStop(), eventsDropped: 0.5 },
    { ...cleanInputStop(), eventsDropped: Number.NaN },
    { ...cleanInputStop(), eventsDropped: Number.MAX_SAFE_INTEGER + 1 },
    { ...cleanInputStop(), cleanupTimedOut: 'false' },
  ]) {
    const quality = summarizeInputTraceQuality([stopped]);
    assert.equal(quality.tracesComplete, false, JSON.stringify(stopped));
    assert.equal(quality.inputCleanupSummaryCount, 0);
  }
});

test('failed, dangling, or unreleased input traces remain incomplete despite a clean stop summary', () => {
  for (const [extra, expectedCounter] of [
    [{ event: 'gesture_dispatch', dispatchId: 1, ok: false }, 'failedDispatchCount'],
    [{ event: 'action_end', actionId: 'a', ok: false }, 'failedActionCount'],
    [{ event: 'input_dispatch_begin', dispatchId: 99 }, 'dispatchesWithoutResult'],
    [{ event: 'action_begin', actionId: 'b' }, 'actionsWithoutResult'],
    [{ event: 'release_failed' }, 'releaseFailureCount'],
  ]) {
    const quality = summarizeInputTraceQuality([extra, cleanInputStop()]);
    assert.equal(quality.tracesComplete, false, expectedCounter);
    assert.equal(quality[expectedCounter], 1);
  }
  for (const field of ['eventsDropped', 'unreleasedTouches', 'unreleasedKeys', 'manualActiveDrags']) {
    assert.equal(summarizeInputTraceQuality([{ ...cleanInputStop(), [field]: 1 }]).tracesComplete, false, field);
  }
  assert.equal(summarizeInputTraceQuality([{ ...cleanInputStop(), cleanupTimedOut: true }]).tracesComplete, false);
});

const encoderJournal = (source = frames()) => source.map((frame, index) => `${index} ${frame.pts} ${frame.timeBase} 0.0`).join('\n') + '\n';

test('encoder journal verifies every source timestamp in sequence, including identical-pixel samples', () => {
  const result = verifyEncoderSourceMapping(encoderJournal(), frames());
  assert.equal(result.passed, true);
  assert.equal(result.encoderFrames, 16);
  assert.equal(result.countMatches, true);
  assert.equal(result.sourceSequenceMatches, true);
  assert.equal(verifyEncoderSourceMapping('0 9007199254740993123 1/10000000 0\n',
    [{ pts: '9007199254740993123', timeBase: '1/10000000' }]).passed, true);
});

test('encoder journal rejects missing, inserted, changed, and out-of-order samples', () => {
  const source = frames();
  const missing = source.filter((_, index) => index !== 7);
  const inserted = [...source.slice(0, 7), source[6], ...source.slice(7)];
  const changed = source.map((frame, index) => index === 7 ? { ...frame, pts: String(BigInt(frame.pts) + 1n) } : frame);
  const reordered = [...source];
  [reordered[6], reordered[7]] = [reordered[7], reordered[6]];
  for (const rows of [missing, inserted, changed, reordered]) {
    const result = verifyEncoderSourceMapping(encoderJournal(rows), source);
    assert.equal(result.passed, false);
    assert.equal(result.sourceSequenceMatches, false);
  }
});

test('malformed or empty encoder journals never certify source coverage', () => {
  for (const journal of ['', 'not an encoder frame\n', encoderJournal().replace(/^0 /, '1 ')]) {
    assert.equal(verifyEncoderSourceMapping(journal, frames()).passed, false);
  }
});
