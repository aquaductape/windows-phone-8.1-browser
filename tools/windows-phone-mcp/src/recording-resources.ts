import type { RecordingManifest } from "./recording-types.js";
type Row = Record<string, unknown>;
function obj(value: unknown): Row { return value && typeof value === "object" && !Array.isArray(value) ? value as Row : {}; }
function counter(value: unknown): bigint | undefined { return typeof value === "string" && /^\d+$/.test(value) ? BigInt(value) : undefined; }
function range(values: number[]) { return { samples: values.length, mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
  max: values.length ? Math.max(...values) : null }; }

/** Counter deltas indicate host load; they cannot establish unchanged guest animation speed. */
export function summarizeRecordingResources(rows: Row[], manifest: RecordingManifest) {
  const usable = rows.filter((row) => counter(obj(row.clock).qpcNowTicks) !== undefined);
  const hostBusy: number[] = [], memoryAvailable: number[] = [], sampleCosts: number[] = [];
  const processCpu = new Map<string, number[]>();
  const alignedSamples: Row[] = [];
  for (let index = 0; index < usable.length; index++) {
    const row = usable[index]!, clock = obj(row.clock), host = obj(row.host), before = index ? usable[index - 1] : undefined;
    const now = counter(clock.qpcNowTicks)!, frequency = counter(clock.qpcFrequency) ?? counter(manifest.inputClock?.qpcFrequency);
    const origin = counter(manifest.sourceClockAlignment.absoluteFirstFrameWgc100ns);
    const memory = counter(host.availablePhysicalBytes);
    if (obj(host.memory).available === true && memory !== undefined && memory <= BigInt(Number.MAX_SAFE_INTEGER)) memoryAvailable.push(Number(memory));
    if (typeof row.sampleDurationMs === "number" && Number.isFinite(row.sampleDurationMs) && row.sampleDurationMs >= 0) sampleCosts.push(row.sampleDurationMs);
    let busy: number | null = null;
    const processPercent: Row = {};
    if (before && frequency && frequency > 0n) {
      const previousClock = obj(before.clock), oldNow = counter(previousClock.qpcNowTicks);
      const oldFrequency = counter(previousClock.qpcFrequency) ?? counter(manifest.inputClock?.qpcFrequency);
      const validClockPair = oldNow !== undefined && now > oldNow && oldFrequency === frequency;
      const previousHost = obj(before.host), cpu = obj(host.cpu), oldCpu = obj(previousHost.cpu);
      const k = counter(cpu.kernel100ns), u = counter(cpu.user100ns), idle = counter(cpu.idle100ns);
      const oldK = counter(oldCpu.kernel100ns), oldU = counter(oldCpu.user100ns), oldIdle = counter(oldCpu.idle100ns);
      if (validClockPair && cpu.available === true && oldCpu.available === true && k !== undefined && u !== undefined && idle !== undefined
        && oldK !== undefined && oldU !== undefined && oldIdle !== undefined && k >= oldK && u >= oldU && idle >= oldIdle) {
        const total = k + u - oldK - oldU, idleDelta = idle - oldIdle;
        if (total > 0n && idleDelta >= 0n && idleDelta <= total) { busy = 100 * Number(total - idleDelta) / Number(total); hostBusy.push(busy); }
      }
      const processors = Number(host.logicalProcessors);
      if (validClockPair && Number.isSafeInteger(processors) && processors > 0 && previousHost.logicalProcessors === host.logicalProcessors) {
        const wall100ns = Number((now - oldNow!) * 10_000_000n) / Number(frequency);
        const previousProcesses = Array.isArray(before.processes) ? before.processes.map(obj) : [];
        for (const process of Array.isArray(row.processes) ? row.processes.map(obj) : []) {
          const created = counter(process.creationTime100ns);
          if (created === undefined) continue;
          const old = previousProcesses.find((previous) => previous.role === process.role && previous.pid === process.pid && counter(previous.creationTime100ns) === created);
          if (!old || process.available !== true || old.available !== true) continue;
          const pk = counter(process.kernel100ns), pu = counter(process.user100ns), ok = counter(old.kernel100ns), ou = counter(old.user100ns);
          if (pk === undefined || pu === undefined || ok === undefined || ou === undefined || pk < ok || pu < ou) continue;
          const percent = 100 * Number(pk + pu - ok - ou) / wall100ns / processors, role = String(process.role);
          processPercent[role] = percent;
          const samples = processCpu.get(role) ?? []; samples.push(percent); processCpu.set(role, samples);
        }
      }
    }
    alignedSamples.push({ videoTimeMs: frequency && frequency > 0n && origin !== undefined ? Number(now * 10_000_000n / frequency - origin) / 10_000 : null,
      hostBusyPercent: busy, processCpuPercentOfAllLogicalProcessors: processPercent, availablePhysicalBytes: obj(host.memory).available === true && memory !== undefined ? String(memory) : null,
      sampleDurationMs: row.sampleDurationMs ?? null, masterBytes: row.masterBytes ?? null, capturedFrames: row.capturedFrames ?? null });
  }
  const warnings: string[] = [];
  if (hostBusy.some((value) => value >= 90)) warnings.push("Host CPU load reached 90% during capture. Inspect the aligned resource timeline and frame cadence before assuming unaffected animation.");
  if (memoryAvailable.some((value) => value < 256 * 1024 * 1024)) warnings.push("Available physical memory fell below 256 MiB during capture.");
  if (usable.length < 2) warnings.push("There were too few host resource samples to estimate capture load.");
  else if (!hostBusy.length) warnings.push("No valid host CPU counter pair was available; capture load could not be estimated.");
  return { samples: alignedSamples, summary: { sampledPackets: rows.length, usableSamples: usable.length,
    hostBusyPercent: range(hostBusy), processCpuPercentOfAllLogicalProcessors: Object.fromEntries([...processCpu].map(([role, samples]) => [role, range(samples)])),
    minimumAvailablePhysicalBytes: memoryAvailable.length ? Math.min(...memoryAvailable) : null,
    counterSamplingCostMs: range(sampleCosts), guestPerformanceObserved: false, gpuLoadObserved: false, diskLatencyObserved: false,
    guestAnimationUnaffected: null, explanation: "XDE is the host emulator UI process. Host counters, frame coverage and cadence can flag pressure; they do not measure guest render time or prove that capture had no effect." }, warnings };
}
