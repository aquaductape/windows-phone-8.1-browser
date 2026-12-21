import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { access, mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { BridgeError, PACKAGE_ROOT } from "./bridge.js";
import { runJsonProcess } from "./process.js";
import type { WorkerExit } from "./recording-worker.js";

export interface ClockObserver {
  readonly pid: number;
  readonly ready: Promise<Record<string, unknown>>;
  readonly exited: Promise<WorkerExit>;
  stop(): void;
  kill(): void;
}

export interface ClockObserverCallbacks {
  packet(packet: Record<string, unknown>): void;
  stderr(text: string): void;
  fault(error: Error): void;
}

export type ClockObserverFactory = (
  executable: string, hwnd: string, maxDurationMs: number, callbacks: ClockObserverCallbacks,
) => ClockObserver;

async function exists(filename: string): Promise<boolean> {
  try { await access(filename); return true; } catch { return false; }
}

async function winmdReference(): Promise<string> {
  const programFiles = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
  const unionRoot = path.join(programFiles, "Windows Kits", "10", "UnionMetadata");
  const preferred = path.join(unionRoot, "10.0.19041.0", "Windows.winmd");
  if (await exists(preferred)) return preferred;
  try {
    const versions = (await readdir(unionRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && /^\d+\.\d+\.\d+\.\d+$/.test(entry.name))
      .map((entry) => entry.name).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions) {
      const filename = path.join(unionRoot, version, "Windows.winmd");
      if (await exists(filename)) return filename;
    }
  } catch { /* An actionable error below includes the missing prerequisite. */ }
  throw new BridgeError("WGC_CLOCK_PREREQUISITE_MISSING", "High-precision recording needs Windows 10 SDK UnionMetadata/Windows.winmd. Core emulator tools remain available.");
}

async function gacReference(assembly: string): Promise<string> {
  const windows = process.env.WINDIR ?? "C:\\Windows";
  const directory = path.join(windows, "Microsoft.NET", "assembly", "GAC_MSIL", assembly);
  const preferred = path.join(directory, "v4.0_4.0.0.0__b03f5f7f11d50a3a", assembly + ".dll");
  if (await exists(preferred)) return preferred;
  try {
    for (const version of await readdir(directory)) {
      const filename = path.join(directory, version, assembly + ".dll");
      if (await exists(filename)) return filename;
    }
  } catch { /* Report a precise prerequisite rather than changing the runtime. */ }
  throw new BridgeError("WGC_CLOCK_PREREQUISITE_MISSING", `High-precision recording needs the installed .NET WinRT facade ${assembly}.`);
}

/** Built separately so a missing WinRT SDK never disables the ordinary bridge. */
export async function ensureClockObserverBuilt(packageRoot = PACKAGE_ROOT): Promise<string> {
  if (process.platform !== "win32") throw new BridgeError("WINDOWS_REQUIRED", "Windows Graphics Capture recording requires Windows.");
  const source = path.join(packageRoot, "bridge", "WgcClockObserver.cs");
  const executable = path.join(packageRoot, "build", "bridge", "WgcClockObserver.exe");
  if (!await exists(source)) throw new BridgeError("WGC_CLOCK_SOURCE_MISSING", `The clock observer source is missing: ${source}`);
  const sourceTime = (await stat(source)).mtimeMs;
  if (await exists(executable) && (await stat(executable)).mtimeMs >= sourceTime) return executable;
  const framework = path.join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework", "v4.0.30319");
  const references = [
    "System.Web.Extensions.dll",
    await winmdReference(),
    path.join(framework, "System.Runtime.WindowsRuntime.dll"),
    await gacReference("System.Runtime"),
    await gacReference("System.Runtime.InteropServices.WindowsRuntime"),
  ];
  for (const reference of references.filter((value) => path.isAbsolute(value))) {
    if (!await exists(reference)) throw new BridgeError("WGC_CLOCK_PREREQUISITE_MISSING", `The clock observer reference is missing: ${reference}`);
  }
  await mkdir(path.dirname(executable), { recursive: true });
  const result = await runJsonProcess(path.join(framework, "csc.exe"), [
    "/nologo", "/target:exe", "/platform:x86", "/optimize+", `/out:${executable}`,
    ...references.map((reference) => `/reference:${reference}`), source,
  ], { timeoutMs: 30_000, maxOutputBytes: 1024 * 1024, cwd: packageRoot });
  if (result.exitCode !== 0) throw new BridgeError("WGC_CLOCK_BUILD_FAILED", "The high-precision WGC observer could not be compiled.", {
    diagnostics: (result.stdout + result.stderr).trim(),
  });
  return executable;
}

export class NativeClockObserver implements ClockObserver {
  private readonly child: ChildProcessWithoutNullStreams;
  readonly ready: Promise<Record<string, unknown>>;
  readonly exited: Promise<WorkerExit>;

  get pid(): number { return this.child.pid ?? 0; }

  constructor(executable: string, hwnd: string, maxDurationMs: number, callbacks: ClockObserverCallbacks) {
    if (!/^\d+$/.test(hwnd) || BigInt(hwnd) <= 0n) throw new BridgeError("INVALID_CAPTURE_TARGET", "Capture HWND must be a positive decimal window handle.");
    this.child = spawn(executable, ["--hwnd", hwnd, "--duration-ms", String(Math.min(240_000, Math.max(100, maxDurationMs)))], {
      windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"],
    });
    let resolveReady!: (packet: Record<string, unknown>) => void;
    let rejectReady!: (error: Error) => void;
    let readySettled = false;
    this.ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
    // Process/WinRT errors can arrive while the supervisor is still registering
    // the observer's process handle. Preserve the rejection for its later await
    // without letting that short interval become an unhandled rejection.
    void this.ready.catch(() => undefined);
    const lines = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    lines.on("line", (line) => {
      if (!line.trim()) return;
      let packet: Record<string, unknown>;
      try {
        if (line.length > 1024 * 1024) throw new Error("Oversized message.");
        const value: unknown = JSON.parse(line.replace(/^\uFEFF/, ""));
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected object.");
        packet = value as Record<string, unknown>;
      } catch {
        const error = new BridgeError("WGC_CLOCK_PROTOCOL", "The clock observer returned an invalid message.");
        if (!readySettled) { readySettled = true; rejectReady(error); }
        callbacks.fault(error);
        return;
      }
      callbacks.packet(packet);
      if (packet.event === "ready" && !readySettled) { readySettled = true; resolveReady(packet); }
      if (packet.event === "error") {
        const error = new BridgeError(typeof packet.code === "string" ? packet.code : "WGC_CLOCK_FAILED",
          typeof packet.message === "string" ? packet.message : "The WGC clock observer failed.");
        if (!readySettled) { readySettled = true; rejectReady(error); }
        callbacks.fault(error);
      }
    });
    this.child.stderr.on("data", (chunk: Buffer) => callbacks.stderr(chunk.toString("utf8")));
    this.child.stdin.on("error", (error: NodeJS.ErrnoException) => { if (error.code !== "EPIPE") callbacks.fault(error); });
    this.exited = new Promise((resolve) => {
      this.child.once("error", (cause) => {
        const error = new BridgeError("WGC_CLOCK_START_FAILED", cause.message);
        if (!readySettled) { readySettled = true; rejectReady(error); }
        callbacks.fault(error); resolve({ code: null, signal: null });
      });
      this.child.once("close", (code, signal) => {
        lines.close();
        if (!readySettled) { readySettled = true; rejectReady(new BridgeError("WGC_CLOCK_NOT_READY", "The observer exited before capturing a clock frame.")); }
        resolve({ code, signal });
      });
    });
  }

  stop(): void { if (!this.child.stdin.destroyed) this.child.stdin.end("q\n"); }
  kill(): void { this.child.kill(); }
}
