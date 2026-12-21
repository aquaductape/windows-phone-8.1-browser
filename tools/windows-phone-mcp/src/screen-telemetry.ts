import { access, mkdir, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { BridgeError, PACKAGE_ROOT } from "./bridge.js";
import { runJsonProcess } from "./process.js";

export interface ScreenTelemetrySample { frameIndex: number; videoTimeMs: number; path: string }
export interface ScreenTelemetryRow extends ScreenTelemetrySample {
  source: "windows_media_ocr";
  confidence: null;
  available: boolean;
  text?: string;
  language?: string;
  width?: number;
  height?: number;
  lines?: { text: string; words: { text: string; x: number; y: number; width: number; height: number }[] }[];
  error?: { code: string; message: string };
  [key: string]: unknown;
}

async function exists(filename: string): Promise<boolean> { try { await access(filename); return true; } catch { return false; } }
async function winmdReference(): Promise<string> {
  const root = path.join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Windows Kits", "10", "UnionMetadata");
  const preferred = path.join(root, "10.0.19041.0", "Windows.winmd");
  if (await exists(preferred)) return preferred;
  const versions = (await readdir(root, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory() && /^\d+\.\d+\.\d+\.\d+$/.test(entry.name)).map((entry) => entry.name)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const version of versions) { const file = path.join(root, version, "Windows.winmd"); if (await exists(file)) return file; }
  throw new BridgeError("OCR_PREREQUISITE_MISSING", "Local screen OCR needs Windows 10 SDK Windows.winmd. Native video and input journals remain available.");
}

async function gacReference(assembly: string): Promise<string> {
  const root = path.join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "assembly", "GAC_MSIL", assembly);
  const preferred = path.join(root, "v4.0_4.0.0.0__b03f5f7f11d50a3a", assembly + ".dll");
  if (await exists(preferred)) return preferred;
  for (const version of await readdir(root).catch(() => [])) {
    const file = path.join(root, version, assembly + ".dll"); if (await exists(file)) return file;
  }
  throw new BridgeError("OCR_PREREQUISITE_MISSING", `Local screen OCR needs the installed .NET WinRT facade ${assembly}.`);
}

let pendingBuild: Promise<string> | undefined;
export async function ensureScreenTelemetryBuilt(packageRoot = PACKAGE_ROOT): Promise<string> {
  if (pendingBuild) return pendingBuild;
  const work = async () => {
    if (process.platform !== "win32") throw new BridgeError("WINDOWS_REQUIRED", "Local screen OCR requires Windows.");
    const source = path.join(packageRoot, "bridge", "ScreenTelemetry.cs"), executable = path.join(packageRoot, "build", "bridge", "ScreenTelemetry.exe");
    const sourceTime = (await stat(source)).mtimeMs;
    if (await exists(executable) && (await stat(executable)).mtimeMs >= sourceTime) return executable;
    const framework = path.join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework", "v4.0.30319");
    const references = ["System.Web.Extensions.dll", await winmdReference(), path.join(framework, "System.Runtime.WindowsRuntime.dll"),
      await gacReference("System.Runtime"), await gacReference("System.Runtime.InteropServices.WindowsRuntime")];
    await mkdir(path.dirname(executable), { recursive: true });
    const built = await runJsonProcess(path.join(framework, "csc.exe"), ["/nologo", "/target:exe", "/platform:x86", "/optimize+", `/out:${executable}`,
      ...references.map((reference) => `/reference:${reference}`), source], { timeoutMs: 30_000, maxOutputBytes: 1024 * 1024, cwd: packageRoot });
    if (built.exitCode !== 0) throw new BridgeError("OCR_BUILD_FAILED", "The local screen OCR helper could not be built.", { diagnostics: (built.stdout + built.stderr).trim() });
    return executable;
  };
  pendingBuild = work();
  try { return await pendingBuild; } finally { pendingBuild = undefined; }
}

function inside(root: string, filename: string): boolean {
  const relative = path.relative(root, filename);
  return relative !== "" && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

/** OCR original exported recording PNGs offline. Results are visual observations, never guest app identity. */
export async function recognizeRecordingScreens(sessionDir: string, samples: ScreenTelemetrySample[]): Promise<{ rows: ScreenTelemetryRow[]; warnings: string[] }> {
  if (samples.length === 0) return { rows: [], warnings: [] };
  if (samples.length > 1024 || samples.some((sample) => !Number.isSafeInteger(sample.frameIndex) || sample.frameIndex < 0 || !Number.isFinite(sample.videoTimeMs)))
    throw new BridgeError("INVALID_OCR_SAMPLES", "OCR accepts at most 1024 timestamped frame samples.");
  const root = await realpath(sessionDir);
  const requests = [];
  for (let index = 0; index < samples.length; index++) {
    const sample = samples[index]!, requested = path.resolve(root, sample.path);
    if (!inside(root, requested) || path.extname(requested).toLowerCase() !== ".png") throw new BridgeError("INVALID_OCR_PATH", "OCR frame paths must be PNGs inside their recording session.");
    const filename = await realpath(requested);
    if (!inside(root, filename)) throw new BridgeError("INVALID_OCR_PATH", "OCR frame path resolves outside its recording session.");
    const info = await stat(filename);
    if (!info.isFile() || info.size > 32 * 1024 * 1024) throw new BridgeError("INVALID_OCR_PNG", "OCR frame must be a PNG file no larger than 32 MiB.");
    requests.push({ id: String(index), path: filename });
  }
  let responses: Record<string, unknown>[];
  try {
    const executable = await ensureScreenTelemetryBuilt();
    const output = await runJsonProcess(executable, [], { input: requests.map((request) => JSON.stringify(request)).join("\n") + "\n",
      timeoutMs: Math.min(120_000, 10_000 + samples.length * 500), maxOutputBytes: 64 * 1024 * 1024, cwd: PACKAGE_ROOT });
    if (output.exitCode !== 0) throw new BridgeError("OCR_PROCESS_FAILED", "Local OCR ended before processing every original frame.");
    responses = output.stdout.split(/\r?\n/).filter((line) => line.trim()).map((line) => JSON.parse(line.replace(/^\uFEFF/, "")) as Record<string, unknown>);
  } catch (error) {
    const failure = { code: error instanceof BridgeError ? error.code : "OCR_FAILED", message: error instanceof Error ? error.message : String(error) };
    return { rows: samples.map((sample) => ({ ...sample, source: "windows_media_ocr", confidence: null, available: false, error: failure })),
      warnings: [`Automatic screen text is unavailable: ${failure.message}`] };
  }
  const byId = new Map(responses.map((row) => [String(row.id), row]));
  const rows: ScreenTelemetryRow[] = samples.map((sample, index) => {
    const response = byId.get(String(index));
    if (response?.ok === true && response.result && typeof response.result === "object" && !Array.isArray(response.result)) {
      const result = response.result as Record<string, unknown>;
      return { ...result, ...sample, source: "windows_media_ocr", confidence: null, available: true };
    }
    const failure = response?.error && typeof response.error === "object" ? response.error as { code: string; message: string }
      : { code: "OCR_RESPONSE_MISSING", message: "The helper did not return a result for this frame." };
    return { ...sample, source: "windows_media_ocr", confidence: null, available: false, error: failure };
  });
  const unavailable = rows.filter((row) => !row.available);
  return { rows, warnings: unavailable.length ? [`Automatic screen text unavailable for ${unavailable.length}/${samples.length} selected frames. Inspect screen-telemetry.jsonl for typed errors.`] : [] };
}
