import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { BridgeError } from "./bridge.js";

export interface WorkerExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface RecordingWorker {
  readonly alive: boolean;
  readonly exited: Promise<WorkerExit>;
  request(command: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<Record<string, unknown>>;
  closeInput(): void;
  kill(): void;
}

export interface RecordingWorkerCallbacks {
  packet(packet: Record<string, unknown>): void;
  stderr(text: string): void;
  fault(error: Error): void;
}

export type RecordingWorkerFactory = (executable: string, callbacks: RecordingWorkerCallbacks) => RecordingWorker;

/** Separate line-oriented control connection; stop never waits behind an action. */
export class NativeRecordingWorker implements RecordingWorker {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly callbacks: RecordingWorkerCallbacks;
  private readonly pending = new Map<string, {
    resolve(value: Record<string, unknown>): void;
    reject(error: Error): void;
    timer: ReturnType<typeof setTimeout>;
  }>();
  private sequence = 0;
  private running = true;
  readonly exited: Promise<WorkerExit>;

  constructor(executable: string, callbacks: RecordingWorkerCallbacks) {
    this.callbacks = callbacks;
    this.child = spawn(executable, ["--record-worker"], { windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"] });
    const lines = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    lines.on("line", (line) => this.receive(line));
    this.child.stderr.on("data", (chunk: Buffer) => callbacks.stderr(chunk.toString("utf8")));
    this.child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") callbacks.fault(error);
    });
    this.exited = new Promise((resolve) => {
      this.child.once("error", (error) => {
        this.running = false;
        this.rejectAll(new BridgeError("RECORD_WORKER_START_FAILED", error.message));
        callbacks.fault(error);
        resolve({ code: null, signal: null });
      });
      this.child.once("close", (code, signal) => {
        this.running = false;
        lines.close();
        this.rejectAll(new BridgeError("RECORD_WORKER_EXITED", "The recording input worker has exited.", { code, signal }));
        resolve({ code, signal });
      });
    });
  }

  get alive(): boolean { return this.running; }

  request(command: string, args: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<Record<string, unknown>> {
    if (!this.running) return Promise.reject(new BridgeError("RECORD_WORKER_EXITED", "The recording input worker is not running."));
    const id = `request-${++this.sequence}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new BridgeError("RECORD_WORKER_TIMEOUT", `Recording worker command ${command} exceeded ${timeoutMs} ms.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ ...args, id, command }) + "\n", (error) => {
        if (error) {
          const pending = this.pending.get(id);
          if (pending) {
            clearTimeout(pending.timer);
            this.pending.delete(id);
            pending.reject(new BridgeError("RECORD_WORKER_WRITE_FAILED", error.message));
          }
        }
      });
    });
  }

  closeInput(): void { this.child.stdin.end(); }
  kill(): void { this.child.kill(); }

  private receive(line: string): void {
    if (!line.trim()) return;
    if (line.length > 1024 * 1024) {
      this.callbacks.fault(new BridgeError("RECORD_WORKER_PROTOCOL", "A recording worker message exceeded its limit."));
      return;
    }
    let packet: Record<string, unknown>;
    try {
      const value: unknown = JSON.parse(line.replace(/^\uFEFF/, ""));
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object.");
      packet = value as Record<string, unknown>;
    } catch {
      this.callbacks.fault(new BridgeError("RECORD_WORKER_PROTOCOL", "A recording worker message was not valid JSON."));
      return;
    }
    this.callbacks.packet(packet);
    if (typeof packet.id !== "string") return;
    const pending = this.pending.get(packet.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(packet.id);
    if (packet.ok === true && packet.result && typeof packet.result === "object" && !Array.isArray(packet.result)) {
      pending.resolve(packet.result as Record<string, unknown>);
    } else {
      const detail = packet.error && typeof packet.error === "object" ? packet.error as Record<string, unknown> : {};
      pending.reject(new BridgeError(
        typeof detail.code === "string" ? detail.code : "RECORD_WORKER_ERROR",
        typeof detail.message === "string" ? detail.message : "The recording worker rejected the command.",
        detail.details,
      ));
    }
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}
