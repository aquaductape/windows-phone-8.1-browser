import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { PNG } from "pngjs";
import type { RecordingAnalysisResult, RecordingManifest, SourceFrameRecord } from "./recording-types.js";
import { analyzeNavigation, buildNavigationArtifacts, HELD_CONTACT_GUIDANCE } from "./navigation-analysis.js";
import { recognizeRecordingScreens } from "./screen-telemetry.js";
import { summarizeRecordingResources } from "./recording-resources.js";

type Row = Record<string, unknown>;
const NS_PER_SECOND = 1_000_000_000n;
const WGC_PER_SECOND = 10_000_000n;

export function artifactPath(sessionDir: string, relative: string): string {
  const root = path.resolve(sessionDir);
  const target = path.resolve(root, relative);
  const suffix = path.relative(root, target);
  if (!suffix || suffix.startsWith("..") || path.isAbsolute(suffix)) {
    throw new Error("Recording artifact path must stay inside its session directory.");
  }
  return target;
}

function integer(value: unknown): bigint | undefined {
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  return undefined;
}

export function rationalTimestampNs(pts: string, timeBase: string): bigint {
  const match = /^(\d+)[/:](\d+)$/.exec(timeBase);
  if (!match || !/^-?\d+$/.test(pts) || BigInt(match[2]!) === 0n) throw new Error("Invalid rational frame timestamp.");
  return BigInt(pts) * BigInt(match[1]!) * NS_PER_SECOND / BigInt(match[2]!);
}

export function qpcToWgc100ns(ticks: string, frequency: string): bigint {
  if (!/^\d+$/.test(ticks) || !/^\d+$/.test(frequency) || BigInt(frequency) === 0n) throw new Error("Invalid QPC clock.");
  return BigInt(ticks) * WGC_PER_SECOND / BigInt(frequency);
}

function quantile(sorted: number[], fraction: number): number | null {
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * fraction;
  const low = Math.floor(index), high = Math.ceil(index);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (index - low);
}

export function summarizeFrameTiming(frames: Pick<SourceFrameRecord, "pts" | "timeBase">[]) {
  const times = frames.map((frame) => rationalTimestampNs(frame.pts, frame.timeBase));
  const intervals = times.slice(1).map((time, index) => Number(time - times[index]!) / 1e6);
  const positive = intervals.filter((value) => value > 0).sort((a, b) => a - b);
  const median = quantile(positive, 0.5);
  const span = times.length > 1 ? Number(times.at(-1)! - times[0]!) / 1e9 : 0;
  return {
    sampledFrames: frames.length,
    spanSeconds: span,
    observedSamplesPerSecond: span > 0 ? (frames.length - 1) / span : null,
    nonIncreasingTimestampCount: intervals.filter((value) => value <= 0).length,
    intervalMs: { min: positive[0] ?? null, p50: median, p95: quantile(positive, 0.95), max: positive.at(-1) ?? null },
    gapsAboveOneAndHalfMedian: median === null ? 0 : intervals.filter((value) => value > median * 1.5).length,
    guestDroppedFrames: null,
    explanation: "These are observed compositor samples. Interval gaps and equal pixels do not identify missing guest-generated frames.",
  };
}

export interface ClockJoin {
  method: "exact_unique_wgc_timestamp_match" | "unavailable";
  videoPtsOrigin: string;
  absoluteFirstFrameQpc: string | null;
  absoluteFirstFrameWgc100ns: string | null;
  qpcFrequency: string | null;
  matchedFrames: number;
  encodedFrames: number;
  candidateCount: number;
  explanation: string;
  [key: string]: unknown;
}

/** Match absolute compositor timestamps, never process-start or callback-receipt time. */
export function joinWgcClock(
  frames: Pick<SourceFrameRecord, "pts" | "timeBase">[],
  absoluteFrameTicks: string[],
  qpcFrequency?: string,
): ClockJoin {
  const unavailable = (explanation: string, candidateCount = 0, matchedFrames = 0): ClockJoin => ({
    method: "unavailable", videoPtsOrigin: "first-captured-frame", absoluteFirstFrameQpc: null,
    absoluteFirstFrameWgc100ns: null, qpcFrequency: qpcFrequency ?? null,
    encodedFrames: frames.length, matchedFrames, candidateCount, explanation,
  });
  if (frames.length < 12) return unavailable("At least 12 encoded samples are required to verify a clock alignment.");
  const relative = frames.map((frame) => rationalTimestampNs(frame.pts, frame.timeBase) / 100n);
  if (relative.some((value, index) => index > 0 && value <= relative[index - 1]!)) return unavailable("Source frame timestamps are not strictly increasing; no precise origin was accepted.");
  const observed = [...new Set(absoluteFrameTicks.filter((tick) => /^\d+$/.test(tick)))].map(BigInt).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  if (observed.length < frames.length) return unavailable("The absolute compositor trace is too short to verify every encoded sample.");
  const observedSet = new Set(observed.map(String));
  const probes = [...new Set([0, 1, 2, 3, Math.floor(frames.length / 4), Math.floor(frames.length / 2), frames.length - 1])];
  const candidates: bigint[] = [];
  let bestPartial = 0;
  for (const possibleFirst of observed) {
    const origin = possibleFirst - relative[0]!;
    if (origin + relative.at(-1)! > observed.at(-1)!) continue;
    if (!probes.every((index) => observedSet.has(String(origin + relative[index]!)))) continue;
    let matches = 0;
    for (const time of relative) if (observedSet.has(String(origin + time))) matches += 1;
    bestPartial = Math.max(bestPartial, matches);
    if (matches === frames.length) candidates.push(origin);
  }
  if (candidates.length !== 1) return unavailable(
    candidates.length ? "Multiple exact timestamp alignments are possible; no origin was guessed." : "No exact alignment covered every encoded frame; no origin was guessed.",
    candidates.length, bestPartial,
  );
  const origin = candidates[0]!;
  const frequency = qpcFrequency && /^\d+$/.test(qpcFrequency) && BigInt(qpcFrequency) > 0n ? BigInt(qpcFrequency) : undefined;
  return {
    method: "exact_unique_wgc_timestamp_match", videoPtsOrigin: "first-captured-frame",
    absoluteFirstFrameQpc: frequency ? String(origin * frequency / WGC_PER_SECOND) : null,
    absoluteFirstFrameWgc100ns: String(origin), qpcFrequency: qpcFrequency ?? null,
    encodedFrames: frames.length, matchedFrames: frames.length, candidateCount: 1,
    timestampResolutionNs: 100,
    inputQpcToWgcRoundingBoundNs: 100,
    wgcOriginToRawQpcRoundingBoundNs: frequency ? 1e9 / Number(frequency) : null,
    qpcConversionRoundingBoundNs: frequency ? Math.ceil(100 + 1e9 / Number(frequency)) : null,
    explanation: "Every encoded source-relative PTS plus this unique origin exactly matches an independently observed WGC compositor timestamp. This aligns host dispatch/observation times, not guest processing acknowledgements.",
  };
}

async function jsonLines(filename: string): Promise<Row[]> {
  try {
    const info = await stat(filename);
    if (info.size > 128 * 1024 * 1024) throw new Error("Recording journal exceeds the analysis size limit.");
    return (await readFile(filename, "utf8")).split(/\r?\n/).filter((line) => line.trim()).map((line) => JSON.parse(line) as Row);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

function nestedValues(row: unknown, names: Set<string>, result: unknown[] = [], depth = 0): unknown[] {
  if (!row || typeof row !== "object" || depth > 5) return result;
  for (const [key, value] of Object.entries(row)) {
    if (names.has(key)) result.push(value);
    if (value && typeof value === "object") nestedValues(value, names, result, depth + 1);
  }
  return result;
}

export function readClockObservations(rows: Row[]): string[] {
  const names = new Set(["systemRelativeTime100ns", "systemRelativeTicks", "systemRelativeTimeTicks", "systemRelativeTicks100ns", "wgcTicks100ns", "wgcTimestamp100ns"]);
  return rows.flatMap((row) => nestedValues(row, names)).map(integer).filter((tick): tick is bigint => tick !== undefined).map(String);
}

interface DecodedFrame { index: number; pts: string; duration: string; bytes: number; sha256: string; timeBase: string }

export function parseFrameHash(text: string): DecodedFrame[] {
  let timeBase = "1/10000000";
  const frames: DecodedFrame[] = [];
  for (const line of text.split(/\r?\n/)) {
    const header = /^#tb\s+0:\s*(\d+\/\d+)/.exec(line);
    if (header) timeBase = header[1]!;
    if (!line || line.startsWith("#")) continue;
    const values = line.split(",").map((value) => value.trim());
    if (values.length < 6 || values[0] !== "0" || !/^-?\d+$/.test(values[2]!) || !/^[a-f0-9]{64}$/i.test(values[5]!)) continue;
    frames.push({ index: frames.length, pts: values[2]!, duration: values[3]!, bytes: Number(values[4]), sha256: values[5]!, timeBase });
  }
  return frames;
}

export function parseShowInfo(text: string) {
  let timeBase: string | undefined;
  const frames: { index: number; pts: string; checksum: string; width: number; height: number; timeBase: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const base = /config in time_base:\s*(\d+\/\d+)/.exec(line);
    if (base) timeBase = base[1];
    const frame = /\bn:\s*(\d+)\s+pts:\s*(-?\d+).*?\bs:(\d+)x(\d+).*?\bchecksum:([0-9A-Fa-f]+)/.exec(line);
    if (frame) frames.push({ index: Number(frame[1]), pts: frame[2]!, width: Number(frame[3]), height: Number(frame[4]), checksum: frame[5]!, timeBase: timeBase ?? "1/10000000" });
  }
  return { timeBase, frames };
}

export async function runRecordingFfmpeg(executable: string, args: string[], timeoutMs = 600_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, shell: false, stdio: ["ignore", "ignore", "pipe"] });
    const errors: Buffer[] = [];
    let size = 0, done = false;
    const fail = (error: Error) => { if (done) return; done = true; clearTimeout(timer); child.kill(); reject(error); };
    const timer = setTimeout(() => fail(new Error("Recording export exceeded its time limit.")), timeoutMs);
    child.stderr.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 64 * 1024 * 1024) fail(new Error("Recording export diagnostic limit exceeded."));
      else errors.push(chunk);
    });
    child.once("error", fail);
    child.once("close", (code) => {
      if (done) return; done = true; clearTimeout(timer);
      const stderr = Buffer.concat(errors).toString("utf8");
      if (code !== 0) reject(new Error(`FFmpeg recording export failed (${code}): ${stderr.slice(-3000)}`));
      else resolve(stderr);
    });
  });
}

function masterPath(sessionDir: string, manifest: RecordingManifest): string {
  return artifactPath(sessionDir, manifest.artifacts.capture ?? manifest.artifacts.video ?? "capture.mkv");
}

export interface ExportedFrame { frameIndex: number; path: string; width: number; height: number; sha256: string }

/** FFmpeg's evaluator has a recursion limit: a long left-associated sum can fail even for 120 frames. */
export function buildFrameSelectExpression(indices: readonly number[]): string {
  if (!indices.length || indices.length > 120 || indices.some((index) => !Number.isSafeInteger(index) || index < 0 || index > 100_000))
    throw new Error("Request 1 to 120 valid frame indices.");
  const balanced = (start: number, end: number): string => {
    if (end - start === 1) return `eq(n,${indices[start]})`;
    const middle = Math.floor((start + end) / 2);
    return `(${balanced(start, middle)}+${balanced(middle, end)})`;
  };
  return balanced(0, indices.length);
}

/** Export original decoded pixels, with no fps filter, interpolation, or resizing. */
export async function extractRecordingFrames(sessionDir: string, manifest: RecordingManifest, requested: number[]): Promise<ExportedFrame[]> {
  if (!manifest.capture?.ffmpegPath) throw new Error("The recording does not identify its FFmpeg executable.");
  const indices = [...new Set(requested)].sort((a, b) => a - b);
  if (!indices.length || indices.length > 120 || indices.some((index) => !Number.isSafeInteger(index) || index < 0 || index > 100_000)) throw new Error("Request 1 to 120 valid frame indices.");
  const framesDir = artifactPath(sessionDir, "frames");
  await mkdir(framesDir, { recursive: true });
  const finalName = (index: number) => path.join(framesDir, `${String(index).padStart(8, "0")}.png`);
  const missing: number[] = [];
  for (const index of indices) { try { await stat(finalName(index)); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") missing.push(index); else throw error; } }
  if (missing.length) {
    const temp = path.join(framesDir, `.extract-${randomUUID()}`);
    await mkdir(temp);
    try {
      const select = buildFrameSelectExpression(missing);
      await runRecordingFfmpeg(manifest.capture.ffmpegPath, [
        "-hide_banner", "-nostdin", "-y", "-i", masterPath(sessionDir, manifest), "-map", "0:v:0", "-an",
        "-vf", `select='${select}',format=rgba`, "-fps_mode", "passthrough", "-start_number", "0", path.join(temp, "export-%05d.png"),
      ]);
      const files = (await readdir(temp)).filter((name) => /^export-\d{5}\.png$/.test(name)).sort();
      if (files.length !== missing.length) throw new Error("The recording does not contain every requested frame.");
      for (let index = 0; index < missing.length; index += 1) {
        try { await rename(path.join(temp, files[index]!), finalName(missing[index]!)); }
        catch (error) { try { await stat(finalName(missing[index]!)); } catch { throw error; } }
      }
    } finally {
      // This exact, newly-created UUID directory was resolved inside this session.
      // Never recursively remove a caller-selected or computed parent directory.
      const resolved = path.resolve(temp);
      if (path.dirname(resolved) !== path.resolve(framesDir) || !/^\.extract-[a-f0-9-]{36}$/.test(path.basename(resolved))) throw new Error("Refusing unsafe export cleanup path.");
      await rm(resolved, { recursive: true, force: true });
    }
  }
  return Promise.all(indices.map(async (frameIndex) => {
    const filename = finalName(frameIndex), bytes = await readFile(filename), png = PNG.sync.read(bytes);
    return { frameIndex, path: path.relative(sessionDir, filename).replaceAll("\\", "/"), width: png.width, height: png.height, sha256: createHash("sha256").update(bytes).digest("hex") };
  }));
}

/** Select original frames around inputs and at one-second intervals; the complete video remains authoritative. */
export function selectNavigationFrameIndices(frames: Row[], manifest: RecordingManifest, events: Row[], limit = 960): number[] {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 960) throw new Error("Navigation checkpoint limit must be between 1 and 960.");
  if (!frames.length) return [];
  const valid = frames.filter((frame) => Number.isSafeInteger(frame.frameIndex) && Number(frame.frameIndex) >= 0
    && typeof frame.videoTimeMs === "number" && Number.isFinite(frame.videoTimeMs) && frame.videoTimeMs >= 0)
    .sort((a, b) => Number(a.videoTimeMs) - Number(b.videoTimeMs));
  if (!valid.length) return [];
  if (Number(valid.at(-1)!.videoTimeMs) > 190_000) throw new Error("Navigation frame timestamps exceed the three-minute recording bound.");
  const wanted = new Set<number>([Number(valid[0]!.frameIndex), Number(valid.at(-1)!.frameIndex)]);
  const at = (time: number, before = false) => {
    let low = 0, high = valid.length - 1;
    while (low < high) { const mid = Math.floor((low + high) / 2); if (Number(valid[mid]!.videoTimeMs) < time) low = mid + 1; else high = mid; }
    const index = before && Number(valid[low]!.videoTimeMs) > time ? Math.max(0, low - 1) : low;
    wanted.add(Number(valid[index]!.frameIndex));
  };
  const navigation = analyzeNavigation({ manifest, frames: valid, events });
  for (const step of navigation.scenario.steps) {
    for (const checkpoint of step.expectedCheckpoints) if (typeof checkpoint.frameIndex === "number") wanted.add(checkpoint.frameIndex);
    const start = step.input.startVideoTimeMs, end = step.input.endVideoTimeMs;
    if (start !== null) at(start - 50, true);
    if (end !== null) for (const offset of [0, 150, 400, 1000]) at(end + offset);
  }
  const important = [...wanted].sort((a, b) => a - b);
  for (let time = 0; time <= Number(valid.at(-1)!.videoTimeMs); time += 1000) at(time);
  const all = [...wanted].sort((a, b) => a - b);
  if (all.length <= limit) return all;
  const selected = new Set(important.slice(0, limit - 1));
  selected.add(Number(valid.at(-1)!.frameIndex));
  for (const index of all) { if (selected.size >= limit) break; selected.add(index); }
  return [...selected].sort((a, b) => a - b);
}

/** Adds automatic navigation evidence after capture; no OCR or image analysis runs in the capture loop. */
export async function enrichNavigationRecording(sessionDir: string, manifest: RecordingManifest) {
  const frames = await jsonLines(artifactPath(sessionDir, manifest.artifacts.frameIndex ?? "frame-index.jsonl"));
  const events = await jsonLines(artifactPath(sessionDir, manifest.artifacts.events ?? "events.jsonl"));
  const selected = selectNavigationFrameIndices(frames, manifest, events);
  const exports: ExportedFrame[] = [];
  for (let offset = 0; offset < selected.length; offset += 120) exports.push(...await extractRecordingFrames(sessionDir, manifest, selected.slice(offset, offset + 120)));
  const byIndex = new Map(frames.map((frame) => [Number(frame.frameIndex), frame]));
  // Identical native pixels have identical OCR. Reuse results while preserving every checkpoint's timing and path.
  const unique = new Map<string, { frameIndex: number; videoTimeMs: number; path: string }>();
  const cacheKeys = new Map<number, string>();
  for (const frame of exports) {
    const indexed = byIndex.get(frame.frameIndex)!;
    const key = String(indexed.pixelSha256 ?? frame.sha256);
    cacheKeys.set(frame.frameIndex, key);
    if (!unique.has(key)) unique.set(key, { frameIndex: frame.frameIndex, videoTimeMs: Number(indexed.videoTimeMs), path: frame.path });
  }
  const ocr = await recognizeRecordingScreens(sessionDir, [...unique.values()]);
  const recognized = new Map(ocr.rows.map((row) => [cacheKeys.get(row.frameIndex), row]));
  const screens = exports.map((frame) => ({ ...recognized.get(cacheKeys.get(frame.frameIndex)), frameIndex: frame.frameIndex,
    videoTimeMs: Number(byIndex.get(frame.frameIndex)!.videoTimeMs), path: frame.path, pngSha256: frame.sha256,
    pixelSha256: byIndex.get(frame.frameIndex)!.pixelSha256, ocrReusedFromIdenticalPixels: unique.get(cacheKeys.get(frame.frameIndex)!)!.frameIndex !== frame.frameIndex }));
  await writeFile(artifactPath(sessionDir, "screen-telemetry.jsonl"), screens.map((row) => JSON.stringify(row)).join("\n") + (screens.length ? "\n" : ""));
  const navigation = await buildNavigationArtifacts(sessionDir, manifest, { screens });
  const summary = { ...navigation.summary, checkpointFrames: screens.length, distinctOcrFrames: unique.size,
    ocrAvailableFrames: screens.filter((row) => row.available === true).length,
    labelTiming: "offline_after_capture", directGuestAppPageTelemetryAvailable: false };
  return { artifacts: { ...navigation.artifacts, screenTelemetry: "screen-telemetry.jsonl" }, summary,
    warnings: [...ocr.warnings, ...navigation.warnings] };
}

const DIGITS: Record<string, string[]> = {
  "0": ["111", "101", "101", "101", "111"], "1": ["010", "110", "010", "010", "111"],
  "2": ["111", "001", "111", "100", "111"], "3": ["111", "001", "111", "001", "111"],
  "4": ["101", "101", "111", "001", "001"], "5": ["111", "100", "111", "001", "111"],
  "6": ["111", "100", "111", "101", "111"], "7": ["111", "001", "010", "010", "010"],
  "8": ["111", "101", "111", "101", "111"], "9": ["111", "101", "111", "001", "111"],
  "F": ["111", "100", "110", "100", "100"], "M": ["101", "111", "111", "101", "101"],
  "S": ["111", "100", "111", "001", "111"], ".": ["000", "000", "000", "000", "010"],
  "-": ["000", "000", "111", "000", "000"], " ": ["000", "000", "000", "000", "000"],
};

function label(png: PNG, text: string, x: number, y: number) {
  for (const character of text.toUpperCase()) {
    const glyph = DIGITS[character] ?? DIGITS[" "]!;
    for (let gy = 0; gy < glyph.length; gy += 1) for (let gx = 0; gx < 3; gx += 1) if (glyph[gy]![gx] === "1") {
      const index = ((y + gy) * png.width + x + gx) * 4;
      png.data[index] = png.data[index + 1] = png.data[index + 2] = 235; png.data[index + 3] = 255;
    }
    x += 4;
  }
}

async function contactSheet(sessionDir: string, manifest: RecordingManifest, frames: SourceFrameRecord[], count: number): Promise<string | undefined> {
  if (!count) return undefined;
  const sampleCount = Math.min(24, count);
  const selected = [...new Set(Array.from({ length: sampleCount }, (_, index) => Math.round(index * (count - 1) / Math.max(1, sampleCount - 1))))];
  const exported = await extractRecordingFrames(sessionDir, manifest, selected);
  const thumbWidth = 120, thumbHeight = Math.round(thumbWidth * exported[0]!.height / exported[0]!.width), columns = 4;
  const cellHeight = thumbHeight + 21, rows = Math.ceil(selected.length / columns);
  const png = new PNG({ width: columns * thumbWidth, height: rows * cellHeight });
  for (let index = 0; index < png.data.length; index += 4) { png.data[index] = png.data[index + 1] = png.data[index + 2] = 20; png.data[index + 3] = 255; }
  for (let item = 0; item < exported.length; item += 1) {
    const frame = exported[item]!, source = PNG.sync.read(await readFile(artifactPath(sessionDir, frame.path)));
    const ox = item % columns * thumbWidth, oy = Math.floor(item / columns) * cellHeight;
    for (let y = 0; y < thumbHeight; y += 1) for (let x = 0; x < thumbWidth; x += 1) {
      const from = (Math.floor(y * source.height / thumbHeight) * source.width + Math.floor(x * source.width / thumbWidth)) * 4;
      source.data.copy(png.data, ((oy + y) * png.width + ox + x) * 4, from, from + 4);
    }
    label(png, `F${String(frame.frameIndex).padStart(6, "0")}`, ox + 3, oy + thumbHeight + 3);
    const sourceFrame = frames[frame.frameIndex];
    const ms = sourceFrame ? Number(rationalTimestampNs(sourceFrame.pts, sourceFrame.timeBase)) / 1e6 : 0;
    label(png, `${ms.toFixed(3)}MS`, ox + 3, oy + thumbHeight + 11);
  }
  const relative = "contact-sheet.png";
  await writeFile(artifactPath(sessionDir, relative), PNG.sync.write(png));
  return relative;
}

function alignedEvent(row: Row, alignment: ClockJoin, frequency: string | undefined) {
  const timings: Record<string, number> = {};
  if (!alignment.absoluteFirstFrameWgc100ns || !frequency) return { event: row, videoTimesMs: timings };
  const origin = BigInt(alignment.absoluteFirstFrameWgc100ns);
  const visit = (value: unknown, prefix: string, depth: number) => {
    if (!value || typeof value !== "object" || depth > 6) return;
    for (const [key, item] of Object.entries(value)) {
      const field = prefix ? `${prefix}.${key}` : key;
      if (/qpc/i.test(key) && !/frequency|freq/i.test(key) && integer(item) !== undefined) {
        const raw = integer(item)!;
        if (raw >= 0n) timings[field] = Number(qpcToWgc100ns(String(raw), frequency) - origin) / 10_000;
      }
      if (item && typeof item === "object") visit(item, field, depth + 1);
    }
  };
  visit(row, "", 0);
  return { event: row, videoTimesMs: timings, guestDeliveryConfirmed: false };
}

function eventPackets(rows: Row[]): Row[] {
  const packets: Row[] = [];
  const visit = (value: unknown, depth: number) => {
    if (!value || typeof value !== "object" || depth > 6) return;
    if (!Array.isArray(value) && typeof (value as Row).event === "string") { packets.push(value as Row); return; }
    for (const child of Object.values(value)) if (child && typeof child === "object") visit(child, depth + 1);
  };
  for (const row of rows) visit(row, 0);
  return packets;
}

export function summarizeInputTraceQuality(rows: Row[]) {
  const packets = eventPackets(rows);
  const dispatches = packets.filter((packet) => packet.event === "gesture_dispatch");
  const lateness = dispatches.map((packet) => Number(packet.latenessMs)).filter(Number.isFinite).sort((a, b) => a - b);
  const counters = ["eventsDropped", "unreleasedTouches", "unreleasedKeys", "manualActiveDrags"];
  const stopped = packets.filter((packet) => packet.event === "stopped" && packet.source !== "wgc_clock_observer"
    && typeof packet.cleanupTimedOut === "boolean" && counters.every((name) => typeof packet[name] === "number"
      && Number.isSafeInteger(packet[name]) && Number(packet[name]) >= 0));
  const maxCounter = (name: string) => Math.max(0, ...stopped.map((packet) => Number(packet[name])));
  const ends = (event: string, key: string) => new Set(packets.filter((packet) => packet.event === event).map((packet) => packet[key]));
  const dispatchEnds = ends("gesture_dispatch", "dispatchId"), actionEnds = ends("action_end", "actionId");
  const dispatchesWithoutResult = packets.filter((packet) => packet.event === "input_dispatch_begin" && !dispatchEnds.has(packet.dispatchId)).length;
  const actionsWithoutResult = packets.filter((packet) => packet.event === "action_begin" && !actionEnds.has(packet.actionId)).length;
  const failedDispatchCount = dispatches.filter((packet) => packet.ok !== true).length;
  const failedActionCount = packets.filter((packet) => packet.event === "action_end" && packet.ok !== true).length;
  const releaseFailureCount = packets.filter((packet) => packet.event === "release_failed").length;
  return {
    scriptedPacketCount: dispatches.length, manualObservationCount: packets.filter((packet) => packet.event === "mouse").length,
    inputCleanupSummaryCount: stopped.length, failedDispatchCount, failedActionCount, dispatchesWithoutResult, actionsWithoutResult, releaseFailureCount,
    dispatchLatenessMs: { p50: quantile(lateness, 0.5), p95: quantile(lateness, 0.95), max: lateness.at(-1) ?? null },
    eventsDropped: maxCounter("eventsDropped"), unreleasedTouches: maxCounter("unreleasedTouches"), unreleasedKeys: maxCounter("unreleasedKeys"),
    manualDragsStillActiveAtStop: maxCounter("manualActiveDrags"),
    tracesComplete: stopped.length > 0 && counters.every((name) => maxCounter(name) === 0)
      && !stopped.some((packet) => packet.cleanupTimedOut === true) && failedDispatchCount === 0 && failedActionCount === 0
      && dispatchesWithoutResult === 0 && actionsWithoutResult === 0 && releaseFailureCount === 0,
  };
}

export function verifyEncoderSourceMapping(text: string, frames: Pick<SourceFrameRecord, "pts" | "timeBase">[]) {
  const entries = text.split(/\r?\n/).filter((line) => line.trim()).map((line) => /^(\d+)\s+(-?\d+)\s+(\d+\/\d+)\s+\S+\s*$/.exec(line));
  const valid = entries.every((entry) => entry !== null);
  const countMatches = entries.length === frames.length;
  const sourceSequenceMatches = valid && countMatches && entries.every((entry, index) => Number(entry![1]) === index
    && rationalTimestampNs(entry![2]!, entry![3]!) === rationalTimestampNs(frames[index]!.pts, frames[index]!.timeBase));
  return { passed: entries.length > 0 && sourceSequenceMatches, encoderFrames: entries.length, sourceFrames: frames.length,
    validJournal: valid, countMatches, sourceSequenceMatches,
    explanation: "The encoder input journal must match every original source sample in order. This checks for frame removal or insertion before encoding, including static identical frames." };
}

async function fileIntegrity(filename: string) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(filename)) { bytes += chunk.length; hash.update(chunk); }
  return { bytes, sha256: hash.digest("hex") };
}

export async function finalizeRecording(sessionDir: string, manifest: RecordingManifest): Promise<RecordingAnalysisResult> {
  const capture = manifest.capture;
  if (!capture) return { warnings: ["No capture metadata was available for analysis."] };
  const warnings: string[] = [];
  const rawRows = await jsonLines(artifactPath(sessionDir, manifest.artifacts.sourceFrames ?? "frames.jsonl"));
  let frames = rawRows.filter((row) => typeof row.pts === "string" && typeof row.timeBase === "string") as unknown as SourceFrameRecord[];
  const captureLog = await readFile(artifactPath(sessionDir, manifest.artifacts.ffmpegLog ?? "ffmpeg.log"), "utf8").catch(() => "");
  const originalInfo = parseShowInfo(captureLog);
  if (!frames.length && originalInfo.frames.length) frames = originalInfo.frames.map((frame) => ({ frameIndex: frame.index, pts: frame.pts, ptsTimeSeconds: String(Number(rationalTimestampNs(frame.pts, frame.timeBase)) / 1e9), timeBase: frame.timeBase, width: frame.width, height: frame.height, observedAtUtc: "unknown" }));
  const framehashPath = "decoded-framehash.txt";
  const decodeLog = await runRecordingFfmpeg(capture.ffmpegPath, [
    "-hide_banner", "-nostdin", "-y", "-i", masterPath(sessionDir, manifest), "-map", "0:v:0", "-an",
    "-vf", "format=bgra,showinfo", "-c:v", "rawvideo", "-pix_fmt", "bgra", "-enc_time_base", "1:10000000",
    "-fps_mode", "passthrough", "-f", "framehash", "-hash", "sha256", artifactPath(sessionDir, framehashPath),
  ]);
  await writeFile(artifactPath(sessionDir, "decode.log"), decodeLog);
  const decoded = parseFrameHash(await readFile(artifactPath(sessionDir, framehashPath), "utf8"));
  const decodedInfo = parseShowInfo(decodeLog);
  const encodedFrames = decoded.length;
  const prefetchFrames = Math.max(0, frames.length - encodedFrames);
  if (frames.length < encodedFrames) warnings.push("Some encoded frames have no original source timestamp; precise timing is incomplete.");
  frames = frames.slice(0, encodedFrames);
  const encoderSourceMapping = verifyEncoderSourceMapping(await readFile(artifactPath(sessionDir, manifest.artifacts.encoderFrames ?? "encoder-frames.txt"), "utf8").catch(() => ""), frames);
  if (!encoderSourceMapping.passed) warnings.push("The encoder input journal did not match the original source frame sequence; no complete timing/pixel reference was certified.");
  const clocks = await jsonLines(artifactPath(sessionDir, manifest.artifacts.clockFrames ?? "clock-frames.jsonl"));
  const absolute = readClockObservations(clocks);
  const frequency = manifest.inputClock?.qpcFrequency;
  const alignment = joinWgcClock(frames, absolute, frequency);
  if (alignment.method === "unavailable") warnings.push(alignment.explanation);
  const observedTimes = [...new Set(absolute)].map(BigInt);
  const encodedTimes = alignment.absoluteFirstFrameWgc100ns
    ? frames.map((frame) => BigInt(alignment.absoluteFirstFrameWgc100ns!) + rationalTimestampNs(frame.pts, frame.timeBase) / 100n) : [];
  const encodedTimeSet = new Set(encodedTimes.map(String));
  const intervalObservations = encodedTimes.length
    ? observedTimes.filter((time) => time >= encodedTimes[0]! && time <= encodedTimes.at(-1)!) : [];
  const observerSamplesNotEncoded = encodedTimes.length ? intervalObservations.filter((time) => !encodedTimeSet.has(String(time))).length : null;
  if (observerSamplesNotEncoded) warnings.push(`${observerSamplesNotEncoded} independently observed compositor samples inside the encoded interval were not present in the master. This measures capture coverage, not guest-generated frame loss.`);
  let repeated = 0, checksumMismatches = 0;
  const frameRows = decoded.map((frame, index) => {
    const source = frames[index];
    const equal = index > 0 && frame.sha256 === decoded[index - 1]!.sha256;
    if (equal) repeated += 1;
    const sourceChecksum = originalInfo.frames[index]?.checksum, decodedChecksum = decodedInfo.frames[index]?.checksum;
    if (sourceChecksum && decodedChecksum && sourceChecksum !== decodedChecksum) checksumMismatches += 1;
    const wgc = source && alignment.absoluteFirstFrameWgc100ns
      ? String(BigInt(alignment.absoluteFirstFrameWgc100ns) + rationalTimestampNs(source.pts, source.timeBase) / 100n) : null;
    return { frameIndex: index, sourcePts: source?.pts ?? null, sourceTimeBase: source?.timeBase ?? null,
      videoTimeMs: source ? Number(rationalTimestampNs(source.pts, source.timeBase)) / 1e6 : null,
      compositorTime100ns: wgc, containerPts: frame.pts, containerTimeBase: frame.timeBase,
      pixelSha256: frame.sha256, samePixelsAsPrevious: equal, sourceChecksum, decodedChecksum };
  });
  if (checksumMismatches) warnings.push(`${checksumMismatches} decoded frames differ from their pre-encoder pixel checksums.`);
  const journalPath = "frame-index.jsonl";
  await writeFile(artifactPath(sessionDir, journalPath), frameRows.map((row) => JSON.stringify(row)).join("\n") + (frameRows.length ? "\n" : ""));
  const events = await jsonLines(artifactPath(sessionDir, manifest.artifacts.events ?? "events.jsonl"));
  await writeFile(artifactPath(sessionDir, "events-aligned.jsonl"), events.map((row) => JSON.stringify(alignedEvent(row, alignment, frequency))).join("\n") + (events.length ? "\n" : ""));
  const checksumsCompared = Math.min(originalInfo.frames.length, decodedInfo.frames.length, encodedFrames);
  const nativeSizeMatches = capture.width === capture.target.nativeWidth && capture.height === capture.target.nativeHeight
    && capture.target.displayBounds.width === capture.target.nativeWidth && capture.target.displayBounds.height === capture.target.nativeHeight
    && frames.every((frame) => frame.width === capture.width && frame.height === capture.height);
  const timing = summarizeFrameTiming(frames);
  if (timing.gapsAboveOneAndHalfMedian > 0) warnings.push(`${timing.gapsAboveOneAndHalfMedian} compositor intervals exceeded 1.5 times the median sampling interval. Inspect original PTS around those gaps; their cause and guest-frame impact are unknown.`);
  const rateCapEnforced = timing.observedSamplesPerSecond === null || timing.observedSamplesPerSecond <= capture.requestedMaxFps * 1.1;
  if (!rateCapEnforced) warnings.push("The platform did not enforce the requested capture-rate cap. All observed samples and their original timestamps were preserved; no artificial frame-rate conversion was applied.");
  if (!nativeSizeMatches) warnings.push("Capture dimensions do not match the native guest dimensions.");
  const containerErrors = frames.map((frame, index) => Math.abs(Number(rationalTimestampNs(frame.pts, frame.timeBase) - rationalTimestampNs(decoded[index]!.pts, decoded[index]!.timeBase))) / 1e6);
  const input = summarizeInputTraceQuality(events);
  if (!input.tracesComplete) warnings.push("Input dispatch success, cleanup, or trace completeness was not fully verified; inspect the stopped summary and raw events before replaying this reference.");
  const observerHealth = eventPackets(events).filter((packet) => packet.event === "stopped" && packet.manualObserver).at(-1)?.manualObserver ?? null;
  const observedNavigationInput = manifest.mode !== "manual" || input.manualObservationCount > 0 || input.scriptedPacketCount > 0;
  if (!observedNavigationInput) warnings.push("No navigation input was observed in this manual case. The saved video remains available, but gesture replay and a complete input reference are unverified.");
  const quality: Record<string, unknown> = {
    encodedFrames, sourceTimestampFrames: frames.length, unencodedTrailingSourceObservations: prefetchFrames,
    masterVideo: { path: manifest.artifacts.masterVideo ?? manifest.artifacts.capture ?? "capture.mkv", ...await fileIntegrity(masterPath(sessionDir, manifest)) },
    timing, captureCadenceHasNoLargeGaps: timing.gapsAboveOneAndHalfMedian === 0, requestedRateCapEnforced: rateCapEnforced, clockAlignment: alignment, encoderSourceMapping,
    compositorCoverage: { independentSamplesInEncodedInterval: encodedTimes.length ? intervalObservations.length : null,
      encodedSamplesMatched: alignment.matchedFrames, independentlyObservedSamplesNotEncoded: observerSamplesNotEncoded,
      allObservedSamplesInIntervalEncoded: observerSamplesNotEncoded === 0,
      explanation: "Coverage compares two independent window-capture streams over the encoded interval. It does not reveal frames the guest generated between compositor samples." },
    containerTimestampQuantizationMaxMs: containerErrors.length ? Math.max(...containerErrors) : null,
    pixelFidelity: { codec: capture.codec, pixelFormat: capture.pixelFormat, nativeWidth: capture.width, nativeHeight: capture.height,
      nativeSizeMatches, decodedChecksumsCompared: checksumsCompared, decodedChecksumMismatches: checksumMismatches,
      identicalPixelSamples: repeated, observedPixelChanges: Math.max(0, encodedFrames - 1 - repeated),
      explanation: "Identical pixels may be genuine static compositor samples. They are not evidence of duplicate insertion or missing guest frames." },
    guestFrameGenerationObserved: false, guestInputProcessingAcknowledged: false,
    input: { ...input, observerHealth, observedNavigationInput },
    preciseReferenceChecksPassed: encodedFrames >= 12 && frames.length === encodedFrames && nativeSizeMatches && checksumsCompared === encodedFrames
      && checksumMismatches === 0 && timing.nonIncreasingTimestampCount === 0 && alignment.method !== "unavailable" && observerSamplesNotEncoded === 0 && input.tracesComplete && observedNavigationInput && encoderSourceMapping.passed,
  };
  let sheet: string | undefined;
  try { sheet = await contactSheet(sessionDir, manifest, frames, encodedFrames); }
  catch (error) { warnings.push(`Contact sheet could not be created: ${error instanceof Error ? error.message : String(error)}`); }
  const resourceReport = summarizeRecordingResources(await jsonLines(artifactPath(sessionDir, manifest.artifacts.resourceTelemetry ?? "resources.jsonl")), {
    ...manifest, sourceClockAlignment: alignment,
  });
  quality.captureLoad = resourceReport.summary;
  warnings.push(...resourceReport.warnings);
  await writeFile(artifactPath(sessionDir, "resources-aligned.jsonl"), resourceReport.samples.map((sample) => JSON.stringify(sample)).join("\n") + (resourceReport.samples.length ? "\n" : ""));
  let navigationArtifacts: Record<string, string> = {};
  try {
    const navigation = await enrichNavigationRecording(sessionDir, { ...manifest, quality, sourceClockAlignment: alignment,
      artifacts: { ...manifest.artifacts, frameIndex: journalPath } });
    navigationArtifacts = navigation.artifacts;
    quality.navigation = navigation.summary;
    warnings.push(...navigation.warnings);
  } catch (cause) {
    quality.navigation = { available: false, error: cause instanceof Error ? cause.message : String(cause) };
    warnings.push("Automatic navigation analysis did not complete. Native video, frame index and raw input remain the authoritative evidence.");
  }
  const evidenceFiles: { path: string; bytes: number; sha256: string }[] = [];
  for (const relative of [manifest.artifacts.sourceFrames ?? "frames.jsonl", manifest.artifacts.events ?? "events.jsonl",
    manifest.artifacts.clockFrames ?? "clock-frames.jsonl", manifest.artifacts.resourceTelemetry ?? "resources.jsonl", manifest.artifacts.plan ?? "plan.json"]) {
    const filename = artifactPath(sessionDir, relative);
    try { evidenceFiles.push({ path: relative, ...await fileIntegrity(filename) }); }
    catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause; }
  }
  await writeFile(artifactPath(sessionDir, "evidence-index.json"), JSON.stringify({ schemaVersion: 1, recordingId: manifest.recordingId,
    masterVideo: quality.masterVideo, rawJournals: evidenceFiles, explanation: "Hashes bind the original observations. OCR, gesture classification and scenario artifacts are derived evidence." }, null, 2) + "\n");
  await writeFile(artifactPath(sessionDir, "quality.json"), JSON.stringify({ ...quality, warnings }, null, 2) + "\n");
  const handoff = `# Native animation reference: ${manifest.label}\n\nRecording ID: \`${manifest.recordingId}\`\n\n- Original pixels: \`capture.mkv\` (FFV1 BGRA, native ${capture.width}×${capture.height}; no resizing or YUV420 conversion).\n- Original pre-encoder timing: \`frames.jsonl\`. Use these rational PTS values, not quantized container timestamps.\n- Indexed decoded pixels/timing: \`frame-index.jsonl\`.\n- Raw input observations/dispatches: \`events.jsonl\`; aligned host timestamps: \`events-aligned.jsonl\`.\n- Quality report: \`quality.json\`. ${sheet ? "Thumbnail overview: `contact-sheet.png`." : ""}\n\nClock alignment: **${alignment.method}**. ${alignment.explanation}\n\n## Recreation workflow\n\n1. Read the manifest and quality report before measuring. An incomplete or ambiguous clock join is not a precise reference.\n2. Export original frames by frame index using the recording frame/export MCP tools. Contact-sheet thumbnails are for navigation, not pixel measurements.\n3. Measure native geometry from full-resolution PNGs. Use original PTS differences for animation duration, not frameIndex/requestedFPS.\n4. Scripted timestamps bracket host pipe dispatch. Manual mouse timestamps are host observations, not confirmed guest touch packets. Neither proves when the guest processed input.\n5. Match the visible states and timing in the minimal web implementation; do not place reference PNGs/videos in its UI to imitate the animation.\n\nWarnings:\n${warnings.length ? warnings.map((warning) => `- ${warning}`).join("\n") : "- None recorded by the automated checks."}\n`;
  await writeFile(artifactPath(sessionDir, "HANDOFF.md"), handoff);
  await writeFile(artifactPath(sessionDir, "HANDOFF.md"), "\n## Automatic navigation reference\n\nRead `scenario.json` for timed input steps and expected native-frame checkpoints, `navigation-events.jsonl` for gesture paths/duration/velocity, `screen-states.jsonl` for app/page candidates and `screen-telemetry.jsonl` for original OCR evidence and word boxes. App/page labels are visual inferences; unknown states stay unknown. No bug notes or manually authored behavior assertions are required. The master and raw journals are the source of truth.\n\nOCR and page analysis run only after capture stops. `resources.jsonl` and `resources-aligned.jsonl` record host CPU/memory/capture-process counters during capture; `quality.captureLoad` summarizes pressure. These counters do not prove unaffected guest animation. Compare the recreation against the original frames and paths, accounting for dynamic clock/live-tile content.\n", { flag: "a" });
  await writeFile(artifactPath(sessionDir, "HANDOFF.md"), "\n## Held contact checkpoints\n\n" + HELD_CONTACT_GUIDANCE + "\n", { flag: "a" });
  return { artifacts: { frameIndex: journalPath, decodedFramehash: framehashPath, alignedEvents: "events-aligned.jsonl", alignedResources: "resources-aligned.jsonl", ...navigationArtifacts,
    evidenceIndex: "evidence-index.json", quality: "quality.json", handoff: "HANDOFF.md", ...(sheet ? { contactSheet: sheet } : {}) }, quality, warnings, sourceClockAlignment: alignment } as RecordingAnalysisResult;
}
