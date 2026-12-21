import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeRecordingResources } from '../dist/recording-resources.js';

const manifest = (frequency = '24000000', origin = '10000000') => ({
  inputClock: { qpcFrequency: frequency },
  sourceClockAlignment: { method: 'exact_unique_wgc_timestamp_match', absoluteFirstFrameWgc100ns: origin },
});

function row({ ticks = '24000000', frequency = '24000000', kernel = '1000', user = '200', idle = '700',
  processKernel = '10000', processUser = '20000', creation = '100000000000000000', memory = String(1024 * 1024 * 1024) } = {}) {
  return {
    clock: { qpcNowTicks: ticks, qpcFrequency: frequency }, sampleDurationMs: 0.1,
    host: { logicalProcessors: 4, totalPhysicalBytes: String(8 * 1024 * 1024 * 1024), availablePhysicalBytes: memory,
      cpu: { available: true, kernel100ns: kernel, user100ns: user, idle100ns: idle, kernelIncludesIdle: true },
      memory: { available: true } },
    processes: [{ role: 'capture', pid: 77, creationTime100ns: creation, available: true, kernel100ns: processKernel, user100ns: processUser }],
  };
}

function pair() {
  return [row(), row({ ticks: '48000000', kernel: '1700', user: '500', idle: '1100', processKernel: '2010000', processUser: '8020000' })];
}

test('resource deltas subtract idle once and normalize process CPU across all logical processors', () => {
  const result = summarizeRecordingResources(pair(), manifest());
  // Kernel includes idle: total delta=(700+300), busy=(1000-400)=600.
  assert.equal(result.samples[0].hostBusyPercent, null);
  assert.equal(result.samples[1].hostBusyPercent, 60);
  assert.deepEqual(result.summary.hostBusyPercent, { samples: 1, mean: 60, max: 60 });
  // Capture used one CPU-second during one wall second on a 4-core host.
  assert.equal(result.samples[1].processCpuPercentOfAllLogicalProcessors.capture, 25);
  assert.deepEqual(result.summary.processCpuPercentOfAllLogicalProcessors.capture, { samples: 1, mean: 25, max: 25 });
  assert.deepEqual(result.samples.map((sample) => sample.videoTimeMs), [0, 1000]);
});

test('resource timeline and CPU math use the actual non-10MHz QPC frequency', () => {
  const [first, second] = pair();
  first.clock = { qpcNowTicks: '3579545', qpcFrequency: '3579545' };
  second.clock = { qpcNowTicks: '7159090', qpcFrequency: '3579545' };
  const result = summarizeRecordingResources([first, second], manifest('3579545'));
  assert.deepEqual(result.samples.map((sample) => sample.videoTimeMs), [0, 1000]);
  assert.equal(result.samples[1].processCpuPercentOfAllLogicalProcessors.capture, 25);
});

test('large decimal counters keep small deltas exact beyond JavaScript integer precision', () => {
  const base = 900719925474099600n;
  const first = row({ ticks: String(base), kernel: String(base), user: String(base), idle: String(base),
    processKernel: String(base), processUser: String(base) });
  const second = row({ ticks: String(base + 24000000n), kernel: String(base + 700n), user: String(base + 300n), idle: String(base + 400n),
    processKernel: String(base + 2000000n), processUser: String(base + 8000000n) });
  const origin = String(base * 10000000n / 24000000n);
  const result = summarizeRecordingResources([first, second], manifest('24000000', origin));
  assert.equal(result.samples[1].hostBusyPercent, 60);
  assert.equal(result.samples[1].processCpuPercentOfAllLogicalProcessors.capture, 25);
  assert.deepEqual(result.samples.map((sample) => sample.videoTimeMs), [0, 1000]);
});

test('process CPU deltas require matching PID and a valid creation identity', () => {
  for (const mutation of [
    (first, second) => { second.processes[0].pid = 78; },
    (first, second) => { second.processes[0].creationTime100ns = '100000000000000001'; },
    (first, second) => { delete first.processes[0].creationTime100ns; delete second.processes[0].creationTime100ns; },
    (first, second) => { first.processes[0].creationTime100ns = 'invalid'; second.processes[0].creationTime100ns = 'invalid'; },
  ]) {
    const samples = pair(); mutation(...samples);
    const result = summarizeRecordingResources(samples, manifest());
    assert.deepEqual(result.samples[1].processCpuPercentOfAllLogicalProcessors, {});
    assert.deepEqual(result.summary.processCpuPercentOfAllLogicalProcessors, {});
  }
});

test('explicit unavailable counters are not revived by retained numeric fields', () => {
  for (const which of [0, 1]) {
    const samples = pair();
    samples[which].host.cpu.available = false;
    samples[which].processes[0].available = false;
    const result = summarizeRecordingResources(samples, manifest());
    assert.equal(result.samples[1].hostBusyPercent, null);
    assert.equal(result.summary.hostBusyPercent.samples, 0);
    assert.deepEqual(result.summary.processCpuPercentOfAllLogicalProcessors, {});
  }
});

test('counter resets or negative/malformed values do not produce fictitious load', () => {
  for (const field of ['kernel100ns', 'user100ns', 'idle100ns']) {
    const samples = pair();
    samples[1].host.cpu[field] = String(BigInt(samples[0].host.cpu[field]) - 1n);
    const result = summarizeRecordingResources(samples, manifest());
    assert.equal(result.samples[1].hostBusyPercent, null, field);
  }
  for (const value of ['-1', 'NaN', '1.5', 1000]) {
    const samples = pair();
    samples[1].host.cpu.kernel100ns = value;
    samples[1].processes[0].kernel100ns = value;
    const result = summarizeRecordingResources(samples, manifest());
    assert.equal(result.summary.hostBusyPercent.samples, 0, String(value));
    assert.deepEqual(result.summary.processCpuPercentOfAllLogicalProcessors, {});
  }
  for (const field of ['kernel100ns', 'user100ns']) {
    const samples = pair();
    samples[1].processes[0][field] = String(BigInt(samples[0].processes[0][field]) - 1n);
    assert.deepEqual(summarizeRecordingResources(samples, manifest()).summary.processCpuPercentOfAllLogicalProcessors, {});
  }
});

test('non-increasing QPC clocks and changed frequencies do not form valid counter pairs', () => {
  for (const mutate of [
    (first, second) => { second.clock.qpcNowTicks = first.clock.qpcNowTicks; },
    (first, second) => { second.clock.qpcNowTicks = '23999999'; },
    (first, second) => { second.clock.qpcFrequency = '12000000'; },
  ]) {
    const samples = pair(); mutate(...samples);
    const result = summarizeRecordingResources(samples, manifest());
    assert.equal(result.summary.hostBusyPercent.samples, 0);
    assert.deepEqual(result.summary.processCpuPercentOfAllLogicalProcessors, {});
  }
});

test('host pressure produces warnings without certifying unaffected guest animation', () => {
  const samples = pair();
  samples[1].host.cpu.idle100ns = '750'; // 50 idle / 1000 total = 95% busy.
  samples[1].host.availablePhysicalBytes = String(128 * 1024 * 1024);
  samples[0].sampleDurationMs = 0.4; samples[1].sampleDurationMs = 0.2;
  const result = summarizeRecordingResources(samples, manifest());
  assert.equal(result.summary.hostBusyPercent.max, 95);
  assert.equal(result.summary.minimumAvailablePhysicalBytes, 128 * 1024 * 1024);
  assert.ok(result.warnings.some((warning) => /90%/.test(warning)));
  assert.ok(result.warnings.some((warning) => /256 MiB/.test(warning)));
  assert.equal(result.summary.counterSamplingCostMs.samples, 2);
  assert.ok(Math.abs(result.summary.counterSamplingCostMs.mean - 0.3) < 1e-12);
  assert.equal(result.summary.guestPerformanceObserved, false);
  assert.equal(result.summary.gpuLoadObserved, false);
  assert.equal(result.summary.diskLatencyObserved, false);
  assert.equal(result.summary.guestAnimationUnaffected, null);
});

test('empty or sparse resource journals preserve unknowns and report inadequate sample coverage', () => {
  for (const samples of [[], [row()], [{ clock: { qpcNowTicks: 'not-a-clock' } }]]) {
    const result = summarizeRecordingResources(samples, manifest());
    assert.equal(result.summary.hostBusyPercent.mean, null);
    assert.equal(result.summary.hostBusyPercent.max, null);
    assert.deepEqual(result.summary.processCpuPercentOfAllLogicalProcessors, {});
    assert.equal(result.summary.guestAnimationUnaffected, null);
    assert.ok(result.warnings.some((warning) => /too few/.test(warning)));
  }
});
