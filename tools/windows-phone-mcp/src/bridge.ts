import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BridgeError, runJsonProcess } from "./process.js";

export { BridgeError } from "./process.js";

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_VM_NAME = "Windows Phone 8.1";

export interface EmulatorBridge {
  request(action: string, args?: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export type BridgeProcessRunner = (
  executable: string,
  request: Record<string, unknown>,
  timeoutMs: number,
) => Promise<Record<string, unknown>>;

export interface NativeEmulatorBridgeOptions {
  packageRoot?: string;
  sdkDirectory?: string;
  vmName?: string;
  timeoutMs?: number;
  managedTimeoutMs?: number;
  ensureBuilt?: () => Promise<string>;
  run?: BridgeProcessRunner;
}

const COMPILER_REFERENCES = [
  "System.Web.Extensions.dll",
  "System.Drawing.dll",
  "System.Windows.Forms.dll",
  "System.Management.dll",
  "System.ServiceProcess.dll",
];

async function modifiedTime(filename: string): Promise<number | undefined> {
  try {
    return (await stat(filename)).mtimeMs;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** Compile our own x86 helper; never copy or patch Microsoft's SDK binaries. */
export async function ensureBridgeBuilt(packageRoot = PACKAGE_ROOT): Promise<string> {
  if (process.platform !== "win32") {
    throw new BridgeError("WINDOWS_REQUIRED", "The native emulator bridge requires Windows.");
  }
  const sources = ["EmulatorBridge.cs", "RecordingWorker.cs"].map((name) => path.join(packageRoot, "bridge", name));
  const executable = path.join(packageRoot, "build", "bridge", "EmulatorBridge.exe");
  const sourceTimes = await Promise.all(sources.map(modifiedTime));
  const missing = sourceTimes.findIndex((time) => time === undefined);
  if (missing >= 0) throw new BridgeError("BRIDGE_SOURCE_MISSING", `Bridge source was not found at ${sources[missing]}.`);
  const sourceTime = Math.max(...sourceTimes as number[]);
  const executableTime = await modifiedTime(executable);
  if (executableTime !== undefined && executableTime >= sourceTime) return executable;

  await mkdir(path.dirname(executable), { recursive: true });
  const compiler = path.join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe");
  if (await modifiedTime(compiler) === undefined) {
    throw new BridgeError("COMPILER_MISSING", "The .NET Framework 4 x86 C# compiler is not installed.", { compiler });
  }
  const output = await runJsonProcess(compiler, [
    "/nologo",
    "/target:exe",
    "/platform:x86",
    "/optimize+",
    `/out:${executable}`,
    ...COMPILER_REFERENCES.map((reference) => `/reference:${reference}`),
    ...sources,
  ], { timeoutMs: 30_000, maxOutputBytes: 1024 * 1024, cwd: packageRoot });
  if (output.exitCode !== 0) {
    throw new BridgeError("BRIDGE_BUILD_FAILED", "The emulator bridge could not be compiled.", {
      exitCode: output.exitCode,
      diagnostics: (output.stdout + output.stderr).trim(),
    });
  }
  return executable;
}

async function runBridge(
  executable: string,
  request: Record<string, unknown>,
  timeoutMs: number,
): Promise<Record<string, unknown>> {
  const output = await runJsonProcess(executable, [], {
    input: JSON.stringify(request) + "\n",
    timeoutMs,
  });
  let response: unknown;
  try {
    response = JSON.parse(output.stdout.replace(/^\uFEFF/, "").trim());
  } catch {
    throw new BridgeError("BRIDGE_PROTOCOL_ERROR", "The native bridge did not return a JSON response.", {
      exitCode: output.exitCode,
      diagnostics: output.stderr.slice(0, 4000),
    });
  }
  if (!response || typeof response !== "object" || !("ok" in response)) {
    throw new BridgeError("BRIDGE_PROTOCOL_ERROR", "The native bridge returned an invalid response envelope.");
  }
  const envelope = response as { ok: unknown; result?: unknown; error?: unknown };
  if (envelope.ok !== true) {
    const error = envelope.error && typeof envelope.error === "object"
      ? envelope.error as { code?: unknown; message?: unknown; details?: unknown }
      : {};
    throw new BridgeError(
      typeof error.code === "string" ? error.code : "BRIDGE_OPERATION_FAILED",
      typeof error.message === "string" ? error.message : "The emulator operation failed.",
      error.details,
    );
  }
  if (output.exitCode !== 0 || !envelope.result || typeof envelope.result !== "object" || Array.isArray(envelope.result)) {
    throw new BridgeError("BRIDGE_PROTOCOL_ERROR", "The native bridge returned an invalid successful response.", {
      exitCode: output.exitCode,
    });
  }
  return envelope.result as Record<string, unknown>;
}

/** One queue protects gestures, launch, Tools, and restoration from overlapping. */
export class NativeEmulatorBridge implements EmulatorBridge {
  private readonly options: NativeEmulatorBridgeOptions;
  private tail: Promise<void> = Promise.resolve();
  private executable?: Promise<string>;
  private recordingGuard?: (action: string, vmName: string) => void;

  constructor(options: NativeEmulatorBridgeOptions = {}) {
    this.options = options;
  }

  setRecordingGuard(guard: (action: string, vmName: string) => void): void { this.recordingGuard = guard; }

  async getExecutable(): Promise<string> {
    this.executable ??= (this.options.ensureBuilt ?? (() => ensureBridgeBuilt(this.options.packageRoot)))();
    try { return await this.executable; }
    catch (error) { this.executable = undefined; throw error; }
  }

  request(action: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const operation = this.tail.then(async () => {
      const vmName = typeof args.vmName === "string" ? args.vmName : this.options.vmName ?? DEFAULT_VM_NAME;
      this.recordingGuard?.(action, vmName);
      const executable = await this.getExecutable();
      const request: Record<string, unknown> = {
        ...args,
        action,
        vmName,
      };
      if (this.options.sdkDirectory !== undefined) request.sdkDirectory = this.options.sdkDirectory;
      const managesNetwork = action === "toolsOpen" && args.manageTailscale === true;
      // A managed transaction has its own independent native restoration watchdog.
      // Its 120-second parent budget leaves the watchdog's 80-second restoration window intact.
      const timeoutMs = managesNetwork
        ? this.options.managedTimeoutMs ?? 120_000
        : Math.max(this.options.timeoutMs ?? 60_000, typeof args.timeoutMs === "number" ? args.timeoutMs + 15_000 : 0);
      return (this.options.run ?? runBridge)(executable, request, timeoutMs);
    });
    this.tail = operation.then(() => undefined, () => undefined);
    return operation;
  }

  waitForIdle(): Promise<void> {
    return this.tail;
  }
}
