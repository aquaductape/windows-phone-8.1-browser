import { lstat, open, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runJsonProcess } from "./process.js";

export interface RecordingDependencyReference {
  path: string;
  line: number;
  kind?: string;
  match?: "recording-id" | "directory" | "prefix";
}
export interface RecordingDependencies {
  references: RecordingDependencyReference[];
  complete: boolean;
  [key: string]: unknown;
}
export interface RecordingDependencyOptions {
  repositoryRoot?: string;
  maxFiles?: number;
  maxFileBytes?: number;
  maxTotalBytes?: number;
  maxReferences?: number;
}

const DEFAULT_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const EXTENSIONS = "*.{js,jsx,mjs,cjs,ts,tsx,mts,cts,py,json,jsonl,md,mdx,txt,html,css,scss,vue,svelte,ps1,cmd,bat,sh,yml,yaml,toml,ini,xml,config}";
const EXCLUDED = ["**/node_modules/**", "**/.git/**", "**/build/**", "**/dist/**", "**/dist-*/**", "**/test-results*/**", "**/playwright-report*/**", "**/.cache/**", "**/.venv/**", "**/venv/**", "**/__pycache__/**", "**/package-lock.json", "reference-assets/emulator-recordings/*/**"];

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}
function bounded(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && value! > 0 ? Math.min(value!, fallback) : fallback;
}
function kind(filename: string): string {
  if (/\.(?:md|mdx|txt)$/i.test(filename)) return "documentation";
  if (/(?:^|\/)tests?\/.*(?:fixtures?\/)|(?:^|\/)fixtures?\//i.test(filename)) return "fixture";
  if (/^(?:tests?\/)|\.(?:test|spec)\./i.test(filename)) return "test";
  if (/^reference-assets\//i.test(filename)) return "analysis";
  if (/\.(?:json|jsonl|yml|yaml|toml|ini|xml|config)$/i.test(filename)) return "config";
  return "code";
}

/** Repository references are evidence of use, not a claim that every match is a runtime dependency. */
export async function scanRecordingDependencies(
  recording: { recordingId: string; sessionDirectory: string }, options: RecordingDependencyOptions = {},
): Promise<RecordingDependencies> {
  const references: RecordingDependencyReference[] = [], notes: string[] = [];
  let complete = true, scannedFiles = 0, scannedBytes = 0;
  const incomplete = (note: string) => { complete = false; if (!notes.includes(note)) notes.push(note); };
  if (!/^[a-f0-9]{32}$/.test(recording.recordingId) || !path.isAbsolute(recording.sessionDirectory))
    return { references, complete: false, notes: ["The recording identity or folder is invalid."] };
  const root = path.resolve(options.repositoryRoot ?? DEFAULT_ROOT);
  const limits = { files: bounded(options.maxFiles, 10_000), file: bounded(options.maxFileBytes, 8 * 1024 * 1024),
    total: bounded(options.maxTotalBytes, 64 * 1024 * 1024), references: bounded(options.maxReferences, 1_000) };
  const folder = path.basename(recording.sessionDirectory).toLowerCase(), id = recording.recordingId;
  const checkedDirectories = new Map<string, boolean>();
  async function safeDirectory(directory: string): Promise<boolean> {
    const known = checkedDirectories.get(directory);
    if (known !== undefined) return known;
    if (!inside(root, directory)) return false;
    if (directory !== root && !await safeDirectory(path.dirname(directory))) return false;
    const info = await lstat(directory);
    const safe = info.isDirectory() && !info.isSymbolicLink();
    checkedDirectories.set(directory, safe);
    return safe;
  }
  try {
    if (!await safeDirectory(root)) throw new Error("The repository root is unavailable or linked.");
    const resolvedRoot = await realpath(root);
    const args = ["--files", "--hidden", "--no-ignore", "-g", EXTENSIONS];
    for (const excluded of EXCLUDED) args.push("-g", "!" + excluded);
    const relativeSession = path.relative(root, recording.sessionDirectory).replaceAll(path.sep, "/");
    if (inside(root, recording.sessionDirectory)) args.push("-g", "!" + relativeSession + "/**");
    args.push(".");
    const result = await runJsonProcess("rg", args, { cwd: root, timeoutMs: 10_000, maxOutputBytes: 2 * 1024 * 1024 });
    if (result.exitCode !== 0 && result.exitCode !== 1) throw new Error("File enumeration failed.");
    if (result.stderr.trim()) incomplete("Some repository paths could not be enumerated.");
    const files = result.stdout.split(/\r?\n/).filter(Boolean).sort();
    if (files.length > limits.files) incomplete("The repository file count exceeded the scan limit.");
    for (const name of files.slice(0, limits.files)) {
      const filename = path.resolve(root, name), relative = path.relative(root, filename).replaceAll(path.sep, "/");
      try {
        if (!inside(root, filename) || !await safeDirectory(path.dirname(filename))) throw new Error("Linked or outside path.");
        const info = await lstat(filename);
        if (!info.isFile() || info.isSymbolicLink() || !inside(resolvedRoot, await realpath(filename))) throw new Error("Linked or nonregular file.");
        if (info.size > limits.file) { incomplete(`File exceeds scan limit: ${relative}`); continue; }
        if (scannedBytes + info.size > limits.total) { incomplete("The repository byte count exceeded the scan limit."); break; }
        const handle = await open(filename, "r");
        let body: string;
        try {
          const opened = await handle.stat();
          if (opened.dev !== info.dev || opened.ino !== info.ino || opened.size !== info.size || opened.size > limits.file) throw new Error("File changed during scan.");
          const bytes = Buffer.alloc(opened.size + 1);
          let count = 0;
          while (count < bytes.length) {
            const read = (await handle.read(bytes, count, bytes.length - count, count)).bytesRead;
            if (!read) break;
            count += read;
          }
          const after = await handle.stat();
          if (count !== opened.size || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs) throw new Error("File changed during scan.");
          body = bytes.subarray(0, count).toString("utf8");
          scannedBytes += count;
        } finally { await handle.close(); }
        scannedFiles++;
        const rows = body.split("\n");
        for (let index = 0; index < rows.length; index++) {
          const row = rows[index]!.toLowerCase();
          const match = row.includes(id) ? "recording-id" : folder && row.includes(folder) ? "directory" : row.includes(id.slice(0, 7)) ? "prefix" : undefined;
          if (!match) continue;
          references.push({ path: relative, line: index + 1, kind: kind(relative), match });
          if (match === "prefix" && !notes.includes("Short hexadecimal prefixes are conservative matches and may be ambiguous."))
            notes.push("Short hexadecimal prefixes are conservative matches and may be ambiguous.");
          if (references.length >= limits.references) { incomplete("The reference count exceeded the scan limit."); break; }
        }
        if (references.length >= limits.references) break;
      } catch { incomplete(`Could not safely scan: ${relative}`); }
    }
  } catch { incomplete("The repository dependency scan could not be completed."); }
  return { references, complete, notes, scannedFiles, scannedBytes };
}

export function findRecordingDependencies(id: string, directory: string, options?: RecordingDependencyOptions): Promise<RecordingDependencies> {
  return scanRecordingDependencies({ recordingId: id, sessionDirectory: directory }, options);
}
