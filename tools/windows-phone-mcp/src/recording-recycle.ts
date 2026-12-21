import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runJsonProcess } from "./process.js";

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let building: Promise<string> | undefined;

/** Build a fixed, recycle-only Shell helper. No PowerShell or execution-policy changes. */
export async function ensureRecordingRecyclerBuilt(): Promise<string> {
  if (process.platform !== "win32") throw new Error("Recording recycling requires Windows.");
  if (building) return building;
  building = (async () => {
    const source = path.join(PACKAGE_ROOT, "bridge", "RecycleRecording.cs");
    const executable = path.join(PACKAGE_ROOT, "build", "bridge", "RecycleRecording.exe");
    const sourceInfo = await stat(source);
    try { if ((await stat(executable)).mtimeMs >= sourceInfo.mtimeMs) return executable; }
    catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause; }
    await mkdir(path.dirname(executable), { recursive: true });
    const compiler = path.join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe");
    const result = await runJsonProcess(compiler, ["/nologo", "/target:exe", "/platform:x86", "/optimize+",
      `/out:${executable}`, "/reference:System.Web.Extensions.dll", source], { timeoutMs: 30_000, maxOutputBytes: 1024 * 1024, cwd: PACKAGE_ROOT });
    if (result.exitCode !== 0) throw new Error("The recording recycle helper could not be compiled: " + (result.stdout + result.stderr).slice(0, 4000));
    return executable;
  })();
  try { return await building; } finally { building = undefined; }
}

/** Windows recycle-only operation, with a guard that cancels non-recycle requests. */
export async function recycleRecordingFolder(directory: string): Promise<void> {
  const executable = await ensureRecordingRecyclerBuilt();
  const result = await runJsonProcess(executable, [directory], { timeoutMs: 30_000, maxOutputBytes: 64 * 1024 });
  let response: { recycled?: unknown; error?: unknown };
  try { response = JSON.parse(result.stdout.replace(/^\uFEFF/, "").trim()) as typeof response; }
  catch { throw new Error("Windows did not confirm that this recording was recycled."); }
  if (result.exitCode !== 0 || response.recycled !== true)
    throw new Error(typeof response.error === "string" ? response.error : "Windows could not recycle this recording.");
}
