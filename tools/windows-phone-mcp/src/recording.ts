import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createWriteStream, type WriteStream } from "node:fs";
import { access, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { BridgeError, NativeEmulatorBridge, PACKAGE_ROOT } from "./bridge.js";
import { NativeRecordingWorker, type RecordingWorker, type RecordingWorkerFactory, type WorkerExit } from "./recording-worker.js";
import { ensureClockObserverBuilt, NativeClockObserver, type ClockObserver, type ClockObserverFactory } from "./wgc-clock.js";
import type {
  RecordingAction, RecordingAnalysisResult, RecordingCapture, RecordingManifest, RecordingRect,
  RecordingSequenceOptions, RecordingStartOptions, RecordingTarget,
  SourceFrameRecord,
} from "./recording-types.js";

const MAX_BYTES = 4 * 1024 * 1024 * 1024;
const READ_ONLY_ACTIONS = new Set(["discover", "status"]);
const TERMINAL_STATES = new Set(["completed", "failed", "interrupted"]);

export interface RecordingController {
  start(options: RecordingStartOptions): Promise<Record<string, unknown>>;
  sequence(options: RecordingSequenceOptions): Promise<Record<string, unknown>>;
  status(recordingId: string): Promise<Record<string, unknown>>;
  action(recordingId: string, action: RecordingAction, atMs?: number): Promise<Record<string, unknown>>;
  stop(recordingId: string): Promise<Record<string, unknown>>;
  list(limit?: number): Promise<Record<string, unknown>>;
  extract(recordingId: string, frameIndices: number[]): Promise<Record<string, unknown>>;
  frame(recordingId: string, frameIndex: number): Promise<Record<string, unknown>>;
}

export interface RecordingManagerOptions {
  rootDirectory?: string;
  packageRoot?: string;
  ffmpegPath?: string;
  sdkDirectory?: string;
  workerFactory?: RecordingWorkerFactory;
  observerFactory?: ClockObserverFactory;
  ensureObserverBuilt?: () => Promise<string>;
  captureLauncher?: (command: string, args: string[], cwd: string) => ChildProcessWithoutNullStreams;
  finalize?: (sessionDir: string, manifest: RecordingManifest) => Promise<RecordingAnalysisResult>;
}

interface Job {
  id: string;
  directory: string;
  manifest: RecordingManifest;
  worker?: RecordingWorker;
  observer?: ClockObserver;
  capture?: ChildProcessWithoutNullStreams;
  captureExit?: Promise<WorkerExit>;
  events?: WriteStream;
  frames?: WriteStream;
  clockFrames?: WriteStream;
  log?: WriteStream;
  workerLog?: WriteStream;
  observerLog?: WriteStream;
  resources?: WriteStream;
  resourceTimer?: ReturnType<typeof setInterval>;
  resourcePending?: Promise<void>;
  ready: Promise<void>;
  resolveReady(): void;
  rejectReady(error: Error): void;
  readySettled: boolean;
  captureStartNs?: bigint;
  captureEndNs?: bigint;
  finalizationStartNs?: bigint;
  timer?: ReturnType<typeof setTimeout>;
  snapshotTimer?: ReturnType<typeof setInterval>;
  snapshotTail: Promise<void>;
  actionTail: Promise<void>;
  finishing?: Promise<void>;
  stopReason?: string;
  sourceFrameSamples: SourceFrameRecord[];
  absoluteClockSamples: string[];
}

function vmKey(name: string): string { return name.toLowerCase(); }
function sleep(ms: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, ms)); }
function failure(error: unknown): { code: string; message: string } {
  return { code: error instanceof BridgeError ? error.code : "RECORDING_FAILED", message: error instanceof Error ? error.message : String(error) };
}
function plain(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function elapsedMsSince(start?: bigint, end?: bigint): number { return start === undefined ? 0 : Number((end ?? process.hrtime.bigint()) - start) / 1e6; }
async function exists(filename: string): Promise<boolean> { try { await access(filename); return true; } catch { return false; } }

export async function writeRecordingJsonAtomic(filename: string, value: unknown, io: {
  rename?: typeof rename;
  sleep?: (ms: number) => Promise<void>;
} = {}): Promise<void> {
  const temporary = filename + ".tmp-" + randomUUID();
  const body = JSON.stringify(value, null, 2) + "\n";
  try {
    await writeFile(temporary, body, { encoding: "utf8", flag: "wx" });
    // Windows indexers/antivirus can briefly hold the destination open. Keep
    // the old atomic manifest intact while retrying only sharing/lock errors.
    for (let attempt = 0; ; attempt++) {
      try { await (io.rename ?? rename)(temporary, filename); break; }
      catch (error) {
        if (attempt >= 5 || !["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
        await (io.sleep ?? sleep)(20 * 2 ** attempt);
      }
    }
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

function rect(value: unknown, name: string): RecordingRect {
  const raw = plain(value);
  const result = { x: Number(raw.x), y: Number(raw.y), width: Number(raw.width), height: Number(raw.height) };
  if (Object.values(result).some((part) => !Number.isInteger(part)) || result.width <= 0 || result.height <= 0) {
    throw new BridgeError("INVALID_CAPTURE_GEOMETRY", `The worker did not return valid ${name}.`);
  }
  return result;
}

export function validateRecordingTarget(value: unknown): RecordingTarget {
  const raw = plain(value);
  const mainBounds = rect(raw.mainBounds, "mainBounds");
  const displayBounds = rect(raw.displayBounds, "displayBounds");
  const nativeWidth = Number(raw.nativeWidth), nativeHeight = Number(raw.nativeHeight);
  const hwnd = String(raw.mainHwnd ?? "");
  if (!/^\d+$/.test(hwnd) || BigInt(hwnd) <= 0n || !Number.isInteger(nativeWidth) || !Number.isInteger(nativeHeight)
    || nativeWidth <= 0 || nativeHeight <= 0) throw new BridgeError("INVALID_CAPTURE_TARGET", "The worker did not return a native display target.");
  if (raw.orientation !== "Portrait") throw new BridgeError("RECORDING_REQUIRES_PORTRAIT", "Recording currently requires Portrait orientation.");
  if (displayBounds.width !== nativeWidth || displayBounds.height !== nativeHeight) {
    throw new BridgeError("RECORDING_REQUIRES_NATIVE_SCALE", "The displayed phone must be at native 1:1 pixel size; recording will not silently rescale it.", {
      nativeWidth, nativeHeight, displayBounds,
    });
  }
  if (displayBounds.x < mainBounds.x || displayBounds.y < mainBounds.y
    || displayBounds.x + nativeWidth > mainBounds.x + mainBounds.width
    || displayBounds.y + nativeHeight > mainBounds.y + mainBounds.height) {
    throw new BridgeError("INVALID_CAPTURE_GEOMETRY", "The phone display lies outside the capture window.");
  }
  return { ...raw, pid: Number(raw.pid), mainHwnd: hwnd, mainBounds, displayBounds, nativeWidth, nativeHeight, orientation: "Portrait" } as RecordingTarget;
}

export function buildRecordingCaptureArgs(target: RecordingTarget, directory: string, maxFps: number): { args: string[]; capture: RecordingCapture } {
  const left = target.displayBounds.x - target.mainBounds.x;
  const top = target.displayBounds.y - target.mainBounds.y;
  const right = target.mainBounds.width - left - target.nativeWidth;
  const bottom = target.mainBounds.height - top - target.nativeHeight;
  const graph = `gfxcapture=hwnd=${target.mainHwnd}:capture_cursor=0:max_framerate=${maxFps}:output_fmt=bgra:crop_left=${left}:crop_top=${top}:crop_right=${right}:crop_bottom=${bottom},hwdownload,format=bgra,showinfo[capture]`;
  const args = [
    "-hide_banner", "-y", "-loglevel", "info", "-nostats", "-stats_period", "0.25",
    "-filter_complex", graph, "-map", "[capture]", "-an", "-c:v", "ffv1", "-level", "3", "-pix_fmt", "bgra",
    "-g", "1", "-slicecrc", "1", "-fps_mode", "passthrough", "-enc_time_base", "1:10000000",
    "-stats_enc_pre", path.join(directory, "encoder-frames.txt"), "-stats_enc_pre_fmt", "{n} {pts} {tb} {t}",
    "-progress", "pipe:1", "-fs", String(MAX_BYTES), path.join(directory, "capture.mkv"),
  ];
  return { args, capture: {
    backend: "ffmpeg-gfxcapture", ffmpegPath: "", args, target, roi: { left, top, right, bottom },
    width: target.nativeWidth, height: target.nativeHeight, codec: "ffv1", pixelFormat: "bgra",
    requestedMaxFps: maxFps, sourceTimeBase: "1/10000000", encoderTimeBase: "1/10000000", fpsMode: "passthrough", cursorIncluded: false,
  } };
}

export function recordingActionRequest(action: RecordingAction, atMs?: number): Record<string, unknown> {
  const schedule = atMs === undefined ? {} : { atMs };
  if (action.type === "tap") return { ...schedule, action: "tap", x: action.x, y: action.y, holdMs: action.hold_ms ?? 80 };
  if (action.type === "swipe") {
    const duration = action.duration_ms ?? 400, steps = action.steps ?? 20;
    return { ...schedule, action: "touchPath", points: Array.from({ length: steps + 1 }, (_, index) => ({
      x: Math.round(action.from_x + (action.to_x - action.from_x) * index / steps),
      y: Math.round(action.from_y + (action.to_y - action.from_y) * index / steps), atMs: duration * index / steps,
    })) };
  }
  if (action.type === "touch_path") return { ...schedule, action: "touchPath", points: action.points.map((point) => ({ x: point.x, y: point.y, atMs: point.at_ms })) };
  if (action.type === "button") return { ...schedule, action: "button", button: action.button };
  if (action.type === "text") return { ...schedule, action: "text", text: action.text };
  return { ...schedule, action: "key", keys: action.keys };
}

async function deadline<T>(promise: Promise<T>, timeoutMs: number, code: string, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new BridgeError(code, message)), timeoutMs); })]);
  } finally { if (timer) clearTimeout(timer); }
}

export class RecordingManager implements RecordingController {
  private readonly jobs = new Map<string, Job>();
  private readonly savedByThisServer = new Set<string>();
  private readonly activeVms = new Map<string, Job>();
  readonly rootDirectory: string;
  private readonly options: RecordingManagerOptions;

  constructor(private readonly bridge: NativeEmulatorBridge, options: RecordingManagerOptions = {}) {
    this.options = options;
    this.rootDirectory = path.resolve(options.rootDirectory ?? path.join(PACKAGE_ROOT, "..", "..", "reference-assets", "emulator-recordings"));
    bridge.setRecordingGuard((action, name) => {
      const job = this.activeVms.get(vmKey(name));
      if (job && !READ_ONLY_ACTIONS.has(action)) throw new BridgeError("RECORDING_ACTIVE", "This VM is recording. Use emulator_recording_action so input timing is logged, or stop the recording first.", { recordingId: job.id });
    });
  }

  async start(options: RecordingStartOptions): Promise<Record<string, unknown>> { return this.create(options); }

  async sequence(options: RecordingSequenceOptions): Promise<Record<string, unknown>> {
    const result = await this.create(options, options);
    const job = this.jobs.get(String(result.recordingId));
    if (job) void this.performSequence(job, options).catch((error) => this.finish(job, "sequence_error", error));
    return result;
  }

  async status(recordingId: string): Promise<Record<string, unknown>> {
    const job = this.jobs.get(recordingId);
    if (job) return this.view(job);
    const directory = await this.findSession(recordingId);
    const filename = await exists(path.join(directory, "manifest.json")) ? "manifest.json" : "manifest.partial.json";
    const manifest = JSON.parse(await readFile(path.join(directory, filename), "utf8")) as RecordingManifest;
    if (manifest.recordingId !== recordingId) throw new BridgeError("INVALID_RECORDING_MANIFEST", "The saved manifest does not match this recording.");
    return { recordingId, state: manifest.state, sessionDirectory: directory, manifestPath: path.join(directory, filename), manifest, ownedByThisServer: this.savedByThisServer.has(recordingId) };
  }

  async action(recordingId: string, action: RecordingAction, atMs?: number): Promise<Record<string, unknown>> {
    const job = this.jobs.get(recordingId);
    if (!job && this.savedByThisServer.has(recordingId)) throw new BridgeError("RECORDING_NOT_ACTIVE", "The recording is not accepting input.");
    if (!job) throw new BridgeError("RECORDING_NOT_OWNED", "This server does not own the active recording; use the server that started it for timed actions.");
    if (job.manifest.state !== "recording" || !job.worker) throw new BridgeError("RECORDING_NOT_ACTIVE", "The recording is not accepting input.");
    const operation = job.actionTail.then(async () => {
      if (job.manifest.state !== "recording" || !job.worker) throw new BridgeError("RECORDING_NOT_ACTIVE", "The recording stopped before the action was dispatched.");
      const request = recordingActionRequest(action, atMs);
      this.event(job, { event: "action_requested", action, requestedAtMs: atMs ?? null, receivedAtUtc: new Date().toISOString() });
      // The worker waits for the scheduled offset before it begins the action.
      const scheduledWaitMs = Math.max(0, (atMs ?? 0) - elapsedMsSince(job.captureStartNs));
      const result = await job.worker.request("action", request, Math.ceil(scheduledWaitMs) + 65_000);
      job.manifest.progress.dispatchedActions++;
      return { recordingId, result };
    });
    job.actionTail = operation.then(() => undefined, () => undefined);
    return operation;
  }

  async stop(recordingId: string): Promise<Record<string, unknown>> {
    const job = this.jobs.get(recordingId);
    if (job) {
      void this.finish(job, "user_stop");
      return this.view(job);
    }
    const directory = await this.findSession(recordingId);
    if (await exists(path.join(directory, "manifest.json"))) return this.status(recordingId);
    await writeRecordingJsonAtomic(path.join(directory, "stop.request.json"), { requestedAtUtc: new Date().toISOString(), reason: "external_stop" });
    return { recordingId, state: "stop_requested", sessionDirectory: directory };
  }

  async list(limit = 50): Promise<Record<string, unknown>> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new BridgeError("INVALID_ARGUMENT", "List limit must be between 1 and 100.");
    const entries = await readdir(this.rootDirectory, { withFileTypes: true }).catch(() => []);
    const recordings: Record<string, unknown>[] = [];
    for (const entry of entries.filter((value) => value.isDirectory() && !value.isSymbolicLink() && /-[a-f0-9]{32}$/.test(value.name)).sort((a, b) => b.name.localeCompare(a.name))) {
      const id = /([a-f0-9]{32})$/.exec(entry.name)![1]!;
      try {
        const status = await this.status(id);
        const manifest = status.manifest as RecordingManifest;
        recordings.push({ recordingId: id, label: manifest.label, vmName: manifest.vmName, state: status.state,
          createdUtc: manifest.createdUtc, endedUtc: manifest.endedUtc, sessionDirectory: status.sessionDirectory,
          manifestPath: status.manifestPath, capturedFrames: manifest.progress.capturedFrames, sourceClockAlignment: manifest.sourceClockAlignment.method });
      } catch { /* Incomplete/non-session directories are not exposed as recordings. */ }
      if (recordings.length >= limit) break;
    }
    return { rootDirectory: this.rootDirectory, recordings };
  }

  async extract(recordingId: string, frameIndices: number[]): Promise<Record<string, unknown>> {
    const { directory, manifest } = await this.finalizedSession(recordingId);
    const module = await import(new URL("./recording-analysis.js", import.meta.url).href) as {
      extractRecordingFrames(directory: string, manifest: RecordingManifest, indices: number[]): Promise<Record<string, unknown>[]>;
    };
    const frames = await module.extractRecordingFrames(directory, manifest, frameIndices);
    return { recordingId, sessionDirectory: directory, frames, sourceClockAlignment: manifest.sourceClockAlignment, quality: manifest.quality };
  }

  async frame(recordingId: string, frameIndex: number): Promise<Record<string, unknown>> {
    const result = await this.extract(recordingId, [frameIndex]);
    const first = (result.frames as Record<string, unknown>[])[0]!;
    const directory = String(result.sessionDirectory);
    const filename = path.resolve(directory, String(first.path));
    if (path.relative(directory, filename).startsWith("..") || path.isAbsolute(path.relative(directory, filename))) throw new BridgeError("INVALID_ARTIFACT_PATH", "The exported frame lies outside its recording session.");
    if ((await stat(filename)).size > 32 * 1024 * 1024) throw new BridgeError("FRAME_TOO_LARGE", "Use the exported PNG path directly; this frame is too large for an inline MCP image.");
    const image = await readFile(filename);
    return { recordingId, frameIndex, width: first.width, height: first.height, sha256: first.sha256,
      imageBase64: image.toString("base64"), mimeType: "image/png", sourceClockAlignment: result.sourceClockAlignment,
      sessionDirectory: directory, path: first.path };
  }

  async shutdown(): Promise<void> {
    await Promise.all([...this.activeVms.values()].map((job) => this.finish(job, "server_shutdown")));
  }

  private async create(options: RecordingStartOptions, sequence?: RecordingSequenceOptions): Promise<Record<string, unknown>> {
    if (!Number.isInteger(options.maxDurationMs) || options.maxDurationMs < 1000 || options.maxDurationMs > 180_000)
      throw new BridgeError("INVALID_RECORDING_DURATION", "Recordings must be between 1 second and 3 minutes.");
    if (this.activeVms.has(vmKey(options.vmName))) throw new BridgeError("RECORDING_ACTIVE", "This VM already has an active recording.");
    await this.bridge.waitForIdle();
    if (this.activeVms.has(vmKey(options.vmName))) throw new BridgeError("RECORDING_ACTIVE", "This VM already has an active recording.");
    const id = randomUUID().replaceAll("-", "");
    const slug = options.label.normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "recording";
    const folder = new Date().toISOString().replace(/[:.]/g, "-") + "-" + slug + "-" + id;
    const directory = path.join(this.rootDirectory, folder);
    let resolveReady!: () => void, rejectReady!: (error: Error) => void;
    const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
    // A startup failure may occur before the caller reaches the ready await.
    void ready.catch(() => undefined);
    const job: Job = {
      id, directory, ready, resolveReady, rejectReady, readySettled: false, snapshotTail: Promise.resolve(), actionTail: Promise.resolve(), sourceFrameSamples: [], absoluteClockSamples: [],
      manifest: {
        schemaVersion: 1, recordingId: id, label: options.label, vmName: options.vmName, mode: sequence ? "scripted" : "manual", state: "starting",
        createdUtc: new Date().toISOString(), durationLimitMs: options.maxDurationMs,
        artifacts: { masterVideo: "capture.mkv", sourceFrames: "frames.jsonl", events: "events.jsonl", clockFrames: "clock-frames.jsonl", resourceTelemetry: "resources.jsonl", encoderFrames: "encoder-frames.txt", ffmpegLog: "ffmpeg.log", workerLog: "worker.log", observerLog: "clock-observer.log", plan: "plan.json", manifest: "manifest.json" },
        sourceClockAlignment: { method: "unavailable", videoPtsOrigin: "first-captured-frame", absoluteFirstFrameQpc: null,
          explanation: "FFmpeg gfxcapture subtracts its first WGC timestamp. Absolute input/video alignment is only established after a uniquely validated WGC timestamp-sequence join." },
        progress: { capturedFrames: 0, lastSourcePts: null, sourceTimeBase: "1/10000000", elapsedHostMs: 0, dispatchedActions: 0, observedManualEvents: 0 },
        warnings: ["Captured samples are host compositor observations, not proof that every guest-rendered frame was captured.", "Manual mouse timestamps describe host observations; guest input delivery is not directly confirmed."],
      },
    };
    this.jobs.set(id, job); this.activeVms.set(vmKey(options.vmName), job);
    try {
      await mkdir(this.rootDirectory, { recursive: true });
      await mkdir(directory);
      await writeRecordingJsonAtomic(path.join(directory, "plan.json"), { schemaVersion: 1, ...options, ...(sequence ? { sequence } : {}) });
      job.events = this.stream(job, "events.jsonl"); job.frames = this.stream(job, "frames.jsonl"); job.clockFrames = this.stream(job, "clock-frames.jsonl");
      job.log = this.stream(job, "ffmpeg.log"); job.workerLog = this.stream(job, "worker.log"); job.observerLog = this.stream(job, "clock-observer.log");
      job.resources = this.stream(job, "resources.jsonl");
      await this.snapshot(job);
      job.snapshotTimer = setInterval(() => {
        void this.snapshot(job).catch((error) => this.finish(job, "manifest_error", error));
        void exists(path.join(directory, "stop.request.json")).then((requested) => { if (requested) void this.finish(job, "external_stop"); });
      }, 500);
      const executable = await this.bridge.getExecutable();
      job.worker = (this.options.workerFactory ?? ((exe, callbacks) => new NativeRecordingWorker(exe, callbacks)))(executable, {
        packet: (packet) => this.workerPacket(job, packet), stderr: (text) => job.workerLog?.write(text),
        fault: (error) => { if (!job.finishing) void this.finish(job, "worker_error", error); },
      });
      void job.worker.exited.then((exit) => {
        if (!job.finishing) void this.finish(job, "worker_exit", new BridgeError("RECORD_WORKER_EXITED", "The input observer stopped before recording completed.", exit));
      });
      const init = await job.worker.request("init", {
        vmName: options.vmName, ...(this.options.sdkDirectory ? { sdkDirectory: this.options.sdkDirectory } : {}),
        manual: options.manualGestures, maxDurationMs: options.maxDurationMs, parentPid: process.pid,
      }, 20_000);
      const target = validateRecordingTarget(init.target);
      const ffmpegPath = await this.resolveFfmpeg();
      const ffmpeg = buildRecordingCaptureArgs(target, directory, options.maxFps);
      job.manifest.capture = { ...ffmpeg.capture, ffmpegPath };
      job.manifest.inputClock = plain(init.clock) as RecordingManifest["inputClock"];
      const observerExecutable = await (this.options.ensureObserverBuilt ?? (() => ensureClockObserverBuilt(this.options.packageRoot)))();
      job.observer = (this.options.observerFactory ?? ((exe, hwnd, duration, callbacks) => new NativeClockObserver(exe, hwnd, duration, callbacks)))(
        observerExecutable, target.mainHwnd, Math.min(240_000, options.maxDurationMs + 30_000), {
          packet: (packet) => {
            if (packet.event === "frameClock") {
              job.clockFrames?.write(JSON.stringify(packet) + "\n");
              if (job.manifest.state === "starting" && typeof packet.systemRelativeTicks === "string") job.absoluteClockSamples.push(packet.systemRelativeTicks);
            }
            else this.event(job, { source: "wgc_clock_observer", ...packet });
          }, stderr: (text) => job.observerLog?.write(text), fault: (error) => { if (!job.finishing) void this.finish(job, "clock_observer_error", error); },
        },
      );
      if (job.observer.pid > 0) await job.worker.request("track_process", { role: "clock", pid: job.observer.pid }, 5000);
      const observerReady = await deadline(job.observer.ready, 10_000, "WGC_CLOCK_NOT_READY", "The WGC observer did not produce an actual frame.");
      job.manifest.clockObserverReady = observerReady;
      void job.observer.exited.then((exit) => { if (!job.finishing) void this.finish(job, "clock_observer_exit", new BridgeError("WGC_CLOCK_EXITED", "The WGC clock observer stopped before capture completed.", exit)); });
      job.captureStartNs = process.hrtime.bigint(); job.manifest.startedUtc = new Date().toISOString();
      job.capture = (this.options.captureLauncher ?? ((command, args, cwd) => spawn(command, args, {
        cwd, env: { ...process.env, AV_LOG_FORCE_NOCOLOR: "1" }, windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"],
      })))(ffmpegPath, ffmpeg.args, directory);
      this.attachCapture(job);
      job.timer = setTimeout(() => void this.finish(job, "duration_limit"), Math.max(1, options.maxDurationMs - elapsedMsSince(job.captureStartNs)));
      if ((job.capture.pid ?? 0) > 0) await job.worker.request("track_process", { role: "capture", pid: job.capture.pid }, 5000);
      await deadline(job.ready, 12_000, "CAPTURE_NOT_READY", "FFmpeg did not report a first actual captured frame.");
      if (job.finishing) throw new BridgeError("RECORDING_STOPPED_DURING_START", "The recording stopped while starting.");
      const alignment = await this.alignClock(job);
      const clock = await job.worker.request("start_clock", { originQpcTicks: alignment.absoluteFirstFrameQpc }, 5000);
      job.manifest.sourceClockAlignment = alignment;
      job.manifest.inputClock = { ...job.manifest.inputClock, ...plain(clock.clock ?? clock) } as RecordingManifest["inputClock"];
      job.manifest.state = "recording";
      job.sourceFrameSamples.length = 0;
      job.absoluteClockSamples.length = 0;
      this.sampleResources(job);
      job.resourceTimer = setInterval(() => this.sampleResources(job), 1000);
      await this.snapshot(job);
      return this.view(job);
    } catch (error) {
      await this.finish(job, "startup_error", error);
      throw new BridgeError(failure(error).code, failure(error).message, { recordingId: id, sessionDirectory: directory, manifestPath: path.join(directory, "manifest.json") });
    }
  }

  private attachCapture(job: Job): void {
    const capture = job.capture!;
    const stderr = createInterface({ input: capture.stderr, crlfDelay: Infinity });
    stderr.on("line", (line) => {
      job.log?.write(line + "\n");
      const timeBase = /config in time_base:\s*(\d+\/\d+)/.exec(line);
      if (timeBase?.[1]) job.manifest.progress.sourceTimeBase = timeBase[1];
      const frame = /\bn:\s*(\d+)\s+pts:\s*(-?\d+)\s+pts_time:\s*(\S+).*?\bs:(\d+)x(\d+)/.exec(line);
      if (frame) {
        const record = { frameIndex: Number(frame[1]), pts: frame[2]!, ptsTimeSeconds: frame[3]!, timeBase: job.manifest.progress.sourceTimeBase,
          width: Number(frame[4]), height: Number(frame[5]), observedAtUtc: new Date().toISOString() };
        job.frames?.write(JSON.stringify(record) + "\n");
        if (job.manifest.state === "starting" && job.sourceFrameSamples.length < 30) job.sourceFrameSamples.push(record);
        job.manifest.progress.capturedFrames++;
        job.manifest.progress.lastSourcePts = record.pts;
        if (!job.readySettled) { job.readySettled = true; job.resolveReady(); }
      }
    });
    const stdout = createInterface({ input: capture.stdout, crlfDelay: Infinity });
    stdout.on("line", (line) => {
      const equals = line.indexOf("=");
      if (equals > 0) {
        const key = line.slice(0, equals), value = line.slice(equals + 1);
        if (["frame", "fps", "out_time_us", "dup_frames", "drop_frames", "progress"].includes(key)) job.manifest.progress[`ffmpeg_${key}`] = value;
      }
    });
    capture.stdin.on("error", (error: NodeJS.ErrnoException) => { if (error.code !== "EPIPE" && !job.finishing) void this.finish(job, "capture_stdin_error", error); });
    job.captureExit = new Promise((resolve) => {
      capture.once("error", (error) => {
        if (!job.readySettled) { job.readySettled = true; job.rejectReady(error); }
        resolve({ code: null, signal: null });
        if (!job.finishing) void this.finish(job, "capture_start_error", error);
      });
      capture.once("close", (code, signal) => {
        job.captureEndNs = process.hrtime.bigint();
        job.manifest.captureEndedUtc = new Date().toISOString();
        stderr.close(); stdout.close(); resolve({ code, signal });
        if (!job.readySettled) { job.readySettled = true; job.rejectReady(new BridgeError("CAPTURE_EXITED_EARLY", "FFmpeg exited before the first captured frame.")); }
        if (!job.finishing) void this.finish(job, "capture_exit", new BridgeError("CAPTURE_ENDED_EARLY", "FFmpeg ended before the requested recording stop.", { code, signal }));
      });
    });
  }

  private async performSequence(job: Job, options: RecordingSequenceOptions): Promise<void> {
    for (const entry of options.actions) {
      if (job.manifest.state !== "recording") return;
      await this.action(job.id, entry.action, options.preRollMs + entry.at_ms);
    }
    if (job.manifest.state !== "recording") return;
    const remaining = Math.max(0, options.maxDurationMs - elapsedMsSince(job.captureStartNs));
    await sleep(Math.min(options.postRollMs, remaining));
    await this.finish(job, "sequence_completed");
  }

  private async alignClock(job: Job): Promise<RecordingManifest["sourceClockAlignment"]> {
    const analysis = await import(new URL("./recording-analysis.js", import.meta.url).href) as {
      joinWgcClock(frames: Pick<SourceFrameRecord, "pts" | "timeBase">[], ticks: string[], frequency?: string): RecordingManifest["sourceClockAlignment"];
    };
    const until = Date.now() + 5000;
    do {
      if (job.finishing) throw new BridgeError("RECORDING_STOPPED_DURING_START", "Recording stopped before its source clock could be aligned.");
      const frequency = job.manifest.inputClock?.qpcFrequency;
      const alignment = analysis.joinWgcClock(job.sourceFrameSamples, job.absoluteClockSamples, frequency);
      if (alignment.method !== "unavailable" && typeof alignment.absoluteFirstFrameQpc === "string") return alignment;
      await sleep(100);
    } while (Date.now() < until);
    throw new BridgeError("RECORDING_CLOCK_UNALIGNED", "The independent WGC timestamps could not uniquely align the captured source frames; no approximate origin was guessed.");
  }

  private workerPacket(job: Job, packet: Record<string, unknown>): void {
    this.event(job, packet);
    if (packet.event === "mouse") job.manifest.progress.observedManualEvents++;
    if (packet.event === "stopped" && !job.finishing) void this.finish(job, String(packet.reason ?? "worker_stop"));
  }

  private event(job: Job, packet: Record<string, unknown>): void { job.events?.write(JSON.stringify(packet) + "\n"); }

  private sampleResources(job: Job): void {
    if (job.resourcePending || job.finishing || !job.worker?.alive) return;
    job.resourcePending = (async () => {
      try {
        const metrics = await job.worker!.request("telemetry", {}, 3000);
        if (metrics.manualObserver) job.manifest.manualObserver = metrics.manualObserver;
        const masterBytes = (await stat(path.join(job.directory, "capture.mkv")).catch(() => undefined))?.size ?? null;
        job.resources?.write(JSON.stringify({ event: "resource_sample", ...metrics, masterBytes,
          capturedFrames: job.manifest.progress.capturedFrames, guestPerformanceObserved: false }) + "\n");
        job.manifest.progress.resourceSamples = Number(job.manifest.progress.resourceSamples ?? 0) + 1;
      } catch (cause) {
        job.resources?.write(JSON.stringify({ event: "resource_sample", available: false, error: failure(cause) }) + "\n");
      }
    })().finally(() => { job.resourcePending = undefined; });
  }

  private stream(job: Job, filename: string): WriteStream {
    const stream = createWriteStream(path.join(job.directory, filename), { flags: "wx", encoding: "utf8" });
    stream.on("error", (error) => { if (!job.finishing) void this.finish(job, "artifact_write_error", error); });
    return stream;
  }

  private snapshot(job: Job): Promise<void> {
    job.manifest.progress.elapsedHostMs = elapsedMsSince(job.captureStartNs, job.captureEndNs);
    const snapshot = JSON.parse(JSON.stringify(job.manifest)) as RecordingManifest;
    const operation = job.snapshotTail.then(() => writeRecordingJsonAtomic(path.join(job.directory, "manifest.partial.json"), snapshot));
    job.snapshotTail = operation.catch(() => undefined);
    return operation;
  }

  private view(job: Job): Record<string, unknown> {
    if (!TERMINAL_STATES.has(job.manifest.state)) job.manifest.progress.elapsedHostMs = elapsedMsSince(job.captureStartNs, job.captureEndNs);
    return { recordingId: job.id, state: job.manifest.state, sessionDirectory: job.directory,
      manifestPath: path.join(job.directory, TERMINAL_STATES.has(job.manifest.state) ? "manifest.json" : "manifest.partial.json"),
      manifest: JSON.parse(JSON.stringify(job.manifest)), ownedByThisServer: true };
  }

  private finish(job: Job, reason: string, error?: unknown): Promise<void> {
    if (job.finishing) return job.finishing;
    job.stopReason = reason;
    job.finalizationStartNs = process.hrtime.bigint();
    if (error !== undefined) job.manifest.error = failure(error);
    job.manifest.state = "stopping";
    if (job.timer) clearTimeout(job.timer);
    if (job.snapshotTimer) clearInterval(job.snapshotTimer);
    if (job.resourceTimer) clearInterval(job.resourceTimer);
    job.finishing = this.finalize(job).catch(async (cause) => {
      const terminal: RecordingManifest = { ...job.manifest, state: "failed", error: job.manifest.error ?? failure(cause), endedUtc: new Date().toISOString() };
      // Keep the failure inspectable in memory if the disk itself is unavailable.
      try { await writeRecordingJsonAtomic(path.join(job.directory, "manifest.json"), terminal); }
      catch { Object.assign(job.manifest, terminal); return; }
      Object.assign(job.manifest, terminal);
      this.releaseSavedJob(job);
    }).finally(() => {
      if (this.activeVms.get(vmKey(job.manifest.vmName)) === job) this.activeVms.delete(vmKey(job.manifest.vmName));
    });
    return job.finishing;
  }

  private async finalize(job: Job): Promise<void> {
    let inputCleanup: Promise<void> = Promise.resolve();
    if (job.worker?.alive) {
      inputCleanup = job.worker.request("stop", {}, 65_000).then((cleanup) => {
        job.manifest.inputCleanup = cleanup;
        if (cleanup.cleanupTimedOut === true || Number(cleanup.unreleasedTouches ?? 0) > 0 || Number(cleanup.unreleasedKeys ?? 0) > 0) {
          job.manifest.warnings.push("Input cleanup could not confirm every touch/key was released.");
        }
      }).catch((error) => { job.manifest.warnings.push(`Input cleanup: ${failure(error).message}`); });
    }
    if (job.capture && job.captureExit) {
      if (!job.capture.stdin.destroyed) job.capture.stdin.end("q\n");
      try {
        const exit = await deadline(job.captureExit, 8000, "CAPTURE_STOP_TIMEOUT", "FFmpeg did not finalize after q.");
        job.manifest.captureExit = exit;
        if (exit.code !== 0) job.manifest.error ??= { code: "CAPTURE_EXIT_ERROR", message: `FFmpeg exited with code ${String(exit.code)}.` };
      }
      catch { job.capture.kill(); await deadline(job.captureExit, 3000, "CAPTURE_KILL_TIMEOUT", "FFmpeg did not exit.").catch(() => undefined); job.manifest.error ??= { code: "CAPTURE_FORCED_STOP", message: "FFmpeg required a forced stop; the master may be incomplete." }; }
    }
    if (job.observer) {
      job.observer.stop();
      try { await deadline(job.observer.exited, 3000, "CLOCK_STOP_TIMEOUT", "Clock observer did not exit."); }
      catch { job.observer.kill(); await job.observer.exited; job.manifest.warnings.push("The WGC clock observer required a forced stop."); }
    }
    if (job.worker) {
      await inputCleanup;
      job.worker.closeInput();
      try { await deadline(job.worker.exited, 5000, "INPUT_STOP_TIMEOUT", "Input observer did not exit."); }
      catch { job.worker.kill(); await job.worker.exited; job.manifest.warnings.push("The input observer required a forced stop; inspect inputCleanup before assuming all contacts were released."); }
    }
    await job.snapshotTail;
    await job.resourcePending;
    await Promise.all([job.events, job.frames, job.clockFrames, job.log, job.workerLog, job.observerLog, job.resources].filter(Boolean).map((stream) => new Promise<void>((resolve) => { stream!.end(resolve); })));
    job.manifest.state = "finalizing";
    await this.snapshot(job);
    if (job.manifest.progress.capturedFrames > 0 && job.manifest.capture && await exists(path.join(job.directory, "capture.mkv"))) {
      try {
        const analyze = this.options.finalize ?? (async (directory: string, manifest: RecordingManifest) => {
          const module = await import(new URL("./recording-analysis.js", import.meta.url).href) as { finalizeRecording: (directory: string, manifest: RecordingManifest) => Promise<RecordingAnalysisResult> };
          return module.finalizeRecording(directory, manifest);
        });
        const analysis = await analyze(job.directory, job.manifest);
        Object.assign(job.manifest.artifacts, analysis.artifacts ?? {});
        job.manifest.quality = analysis.quality;
        if (analysis.sourceClockAlignment) job.manifest.sourceClockAlignment = analysis.sourceClockAlignment;
        job.manifest.warnings.push(...analysis.warnings ?? []);
      } catch (error) { job.manifest.error ??= failure(error); job.manifest.warnings.push("Analysis did not complete; retained raw artifacts remain available."); }
    }
    job.manifest.endedUtc = new Date().toISOString(); job.manifest.stopReason = job.stopReason;
    job.manifest.progress.elapsedHostMs = elapsedMsSince(job.captureStartNs, job.captureEndNs);
    job.manifest.progress.finalizationElapsedMs = elapsedMsSince(job.finalizationStartNs);
    const timing = plain(job.manifest.quality?.timing);
    if (typeof timing.spanSeconds === "number") job.manifest.progress.videoDurationMs = timing.spanSeconds * 1000;
    if (job.manifest.progress.capturedFrames === 0) job.manifest.error ??= { code: "CAPTURE_EMPTY", message: "No captured frames were recorded." };
    const terminal: RecordingManifest = { ...job.manifest, state: job.manifest.error ? "failed" : "completed" };
    await writeRecordingJsonAtomic(path.join(job.directory, "manifest.json"), terminal);
    await writeRecordingJsonAtomic(path.join(job.directory, "manifest.partial.json"), terminal);
    Object.assign(job.manifest, terminal);
    this.releaseSavedJob(job);
  }

  private releaseSavedJob(job: Job): void {
    this.savedByThisServer.add(job.id);
    this.jobs.delete(job.id);
  }

  private async resolveFfmpeg(): Promise<string> {
    const candidates = [this.options.ffmpegPath, "D:\\Program Files\\ShareX\\ffmpeg.exe", path.join(process.env.ProgramFiles ?? "C:\\Program Files", "ShareX", "ffmpeg.exe")].filter((value): value is string => Boolean(value));
    for (const filename of candidates) if (path.isAbsolute(filename) && await exists(filename)) return filename;
    throw new BridgeError("FFMPEG_REQUIRED", "Recording needs an existing FFmpeg build with gfxcapture and FFV1. Set WINDOWS_PHONE_FFMPEG_PATH to its absolute executable path.");
  }

  private async findSession(recordingId: string): Promise<string> {
    if (!/^[a-f0-9]{32}$/.test(recordingId)) throw new BridgeError("INVALID_RECORDING_ID", "A recording ID must contain 32 lowercase hexadecimal characters.");
    const entries = await readdir(this.rootDirectory, { withFileTypes: true }).catch(() => []);
    const matches = entries.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && entry.name.endsWith("-" + recordingId));
    if (matches.length !== 1) throw new BridgeError("RECORDING_NOT_FOUND", "The recording was not found under the configured artifact root.");
    return path.join(this.rootDirectory, matches[0]!.name);
  }

  private async finalizedSession(recordingId: string): Promise<{ directory: string; manifest: RecordingManifest }> {
    const job = this.jobs.get(recordingId);
    if (job && !TERMINAL_STATES.has(job.manifest.state)) throw new BridgeError("RECORDING_NOT_FINALIZED", "Stop the recording and wait for finalization before exporting frames.");
    const directory = job?.directory ?? await this.findSession(recordingId);
    const filename = path.join(directory, "manifest.json");
    if (!await exists(filename)) throw new BridgeError("RECORDING_NOT_FINALIZED", "The recording does not have an atomic final manifest yet.");
    const manifest = JSON.parse(await readFile(filename, "utf8")) as RecordingManifest;
    if (manifest.recordingId !== recordingId || !TERMINAL_STATES.has(manifest.state)) throw new BridgeError("INVALID_RECORDING_MANIFEST", "The finalized manifest does not match this recording.");
    return { directory, manifest };
  }
}
