import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import type { RecordingController } from "./recording.js";
import { findRecordingDependencies, type RecordingDependencies } from "./recording-dependencies.js";
import { recycleRecordingFolder } from "./recording-recycle.js";

type Row = Record<string, unknown>;
type LibraryController = Pick<RecordingController, "list" | "status">;
export interface RecordingLibraryOptions {
  openFolder?: (directory: string) => void | Promise<void>;
  recycleFolder?: (directory: string) => void | Promise<void>;
  findDependencies?: (id: string, directory: string) => RecordingDependencies | Promise<RecordingDependencies>;
}
export interface RecordingArtifact { path: string; mimeType: string; size: number; downloadName?: string }
export interface RecordingLibraryLink { key: string; label: string; url: string }

export class LibraryError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const SAVED_STATES = new Set(["completed", "failed", "interrupted"]);
const ARTIFACTS: Record<string, { filename: string; label: string; mimeType: string; download?: boolean }> = {
  navigationHandoff: { filename: "NAVIGATION.md", label: "Agent handoff", mimeType: "text/plain; charset=utf-8" },
  handoff: { filename: "HANDOFF.md", label: "Recording handoff", mimeType: "text/plain; charset=utf-8" },
  scenario: { filename: "scenario.json", label: "Test scenario", mimeType: "application/json; charset=utf-8" },
  manifest: { filename: "manifest.json", label: "Manifest", mimeType: "application/json; charset=utf-8" },
  quality: { filename: "quality.json", label: "Quality report", mimeType: "application/json; charset=utf-8" },
  contactSheet: { filename: "contact-sheet.png", label: "Frame overview", mimeType: "image/png" },
  masterVideo: { filename: "capture.mkv", label: "Download native video", mimeType: "video/x-matroska", download: true },
  navigationEvents: { filename: "navigation-events.jsonl", label: "Gestures", mimeType: "text/plain; charset=utf-8" },
  screenStates: { filename: "screen-states.jsonl", label: "Screen states", mimeType: "text/plain; charset=utf-8" },
  frameIndex: { filename: "frame-index.jsonl", label: "Frame index", mimeType: "text/plain; charset=utf-8" },
  events: { filename: "events.jsonl", label: "Raw input", mimeType: "text/plain; charset=utf-8" },
  screenTelemetry: { filename: "screen-telemetry.jsonl", label: "Screen text", mimeType: "text/plain; charset=utf-8" },
  evidenceIndex: { filename: "evidence-index.json", label: "Evidence hashes", mimeType: "application/json; charset=utf-8" },
};

function object(value: unknown): Row { return value && typeof value === "object" && !Array.isArray(value) ? value as Row : {}; }
function inside(root: string, filename: string): boolean {
  const relative = path.relative(root, filename);
  return relative !== "" && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}
function recordingId(value: string): string {
  if (typeof value !== "string" || !/^[a-f0-9]{32}$/.test(value)) throw new LibraryError(400, "Use a saved recording ID.");
  return value;
}

async function openExplorer(directory: string): Promise<void> {
  if (process.platform !== "win32") throw new LibraryError(501, "Opening a recording folder is supported on Windows.");
  const executable = path.join(process.env.WINDIR ?? "C:\\Windows", "explorer.exe");
  await new Promise<void>((resolve, reject) => {
    // A user clicked Open folder. This is the interactive window they requested,
    // rather than a background recording helper. No shell or arbitrary command.
    const child = spawn(executable, [directory], { shell: false, windowsHide: false, detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(); });
  });
}

interface SavedSession { recordingId: string; directory: string; manifest: Row; status: Row }
interface DeleteConfirmation { id: string; directory: string; identity: string; dependencySignature: string; requiresAcknowledgment: boolean; expires: number }
export interface RecordingDeletePreview {
  recordingId: string; label: string; path: string; confirmationToken: string; expiresUtc: string;
  dependencies: RecordingDependencies; requiresDependencyAcknowledgment: boolean; recovery: "Windows Recycle Bin";
}

function signature(value: unknown): string { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function dependencySignature(value: RecordingDependencies): string {
  return signature({ references: value.references, complete: value.complete,
    notes: value.complete ? [] : Array.isArray(value.notes) ? value.notes.filter((note): note is string => typeof note === "string").sort() : [] });
}

/** Saved-session discovery and a fixed artifact allowlist; never a general file browser. */
export class RecordingLibrary {
  private readonly deleteConfirmations = new Map<string, DeleteConfirmation>();
  private readonly deleting = new Set<string>();
  constructor(private readonly controller: LibraryController, private readonly options: RecordingLibraryOptions = {}) {}

  private async deletable(id: string): Promise<{ session: SavedSession; identity: string }> {
    const scope = await this.root();
    const session = await this.session(id, scope);
    const requested = path.resolve(String(session.status.sessionDirectory));
    if (path.dirname(requested) !== scope.directory || path.dirname(session.directory) !== scope.realDirectory)
      throw new LibraryError(403, "Only a recording folder directly inside the configured recording root can be recycled.");
    const info = await lstat(session.directory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new LibraryError(403, "A linked recording folder cannot be recycled.");
    return { session, identity: signature([info.dev, info.ino, info.birthtimeMs]) };
  }

  private async dependencies(id: string, directory: string): Promise<RecordingDependencies> {
    try {
      const result = await (this.options.findDependencies ?? findRecordingDependencies)(id, directory);
      if (!result || !Array.isArray(result.references) || typeof result.complete !== "boolean") throw new Error("Invalid dependency scan result.");
      const references = result.references.map((reference) => {
        if (!reference || typeof reference.path !== "string" || !Number.isInteger(reference.line) || reference.line < 1)
          throw new Error("Invalid dependency reference.");
        return { path: reference.path, line: reference.line, ...(typeof reference.kind === "string" ? { kind: reference.kind } : {}) };
      }).sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || (a.kind ?? "").localeCompare(b.kind ?? ""));
      return { ...result, references };
    } catch {
      return { references: [], complete: false, notes: ["Repository references could not be checked. Other files or chats may still depend on this recording."] };
    }
  }

  /** Preview is read-only. Its short-lived token binds the confirmation to this exact folder and reference scan. */
  async previewDelete(id: string): Promise<RecordingDeletePreview> {
    recordingId(id);
    const { session, identity } = await this.deletable(id);
    const dependencies = await this.dependencies(id, session.directory);
    const now = Date.now();
    for (const [token, entry] of this.deleteConfirmations) if (entry.expires <= now) this.deleteConfirmations.delete(token);
    while (this.deleteConfirmations.size >= 100) this.deleteConfirmations.delete(this.deleteConfirmations.keys().next().value!);
    const confirmationToken = randomBytes(32).toString("hex");
    const expires = now + 5 * 60_000;
    const requiresDependencyAcknowledgment = dependencies.references.length > 0 || !dependencies.complete;
    this.deleteConfirmations.set(confirmationToken, { id, directory: session.directory, identity,
      dependencySignature: dependencySignature(dependencies), requiresAcknowledgment: requiresDependencyAcknowledgment, expires });
    return { recordingId: id, label: String(session.manifest.label ?? "OS navigation"), path: session.directory,
      confirmationToken, expiresUtc: new Date(expires).toISOString(), dependencies, requiresDependencyAcknowledgment, recovery: "Windows Recycle Bin" };
  }

  /** Recycle only; no permanent-delete operation or fallback exists. */
  async delete(id: string, confirmationToken: string, acknowledgeDependencies = false): Promise<{ recordingId: string; path: string; recycled: true; recovery: "Windows Recycle Bin" }> {
    recordingId(id);
    const confirmation = typeof confirmationToken === "string" ? this.deleteConfirmations.get(confirmationToken) : undefined;
    if (!confirmation || confirmation.id !== id || confirmation.expires <= Date.now())
      throw new LibraryError(409, "Review this recording again before deleting it. The confirmation is missing, expired, or already used.");
    if (confirmation.requiresAcknowledgment && acknowledgeDependencies !== true)
      throw new LibraryError(409, "Acknowledge the repository references or incomplete dependency check before deleting this recording.");
    if (this.deleting.has(id)) throw new LibraryError(409, "This recording is already being moved to the Recycle Bin.");
    this.deleteConfirmations.delete(confirmationToken);
    this.deleting.add(id);
    try {
      const checked = await this.deletable(id);
      if (checked.session.directory !== confirmation.directory || checked.identity !== confirmation.identity)
        throw new LibraryError(409, "The recording folder changed. Review it again before deleting it.");
      const dependencies = await this.dependencies(id, checked.session.directory);
      if (dependencySignature(dependencies) !== confirmation.dependencySignature)
        throw new LibraryError(409, "Repository references changed. Review this recording again before deleting it.");
      // Recheck after the dependency scan, immediately before invoking the recycler.
      const final = await this.deletable(id);
      if (final.session.directory !== confirmation.directory || final.identity !== confirmation.identity)
        throw new LibraryError(409, "The recording folder changed. Review it again before deleting it.");
      try { await (this.options.recycleFolder ?? recycleRecordingFolder)(final.session.directory); }
      catch (cause) {
        if (cause instanceof LibraryError) throw cause;
        throw new LibraryError(500, "Windows could not move this recording to the Recycle Bin. No permanent-delete fallback was attempted.");
      }
      return { recordingId: id, path: final.session.directory, recycled: true, recovery: "Windows Recycle Bin" };
    } finally { this.deleting.delete(id); }
  }

  private async root(): Promise<{ directory: string; realDirectory?: string; entries: Row[] }> {
    const listing = await this.controller.list(50);
    if (typeof listing.rootDirectory !== "string" || !path.isAbsolute(listing.rootDirectory)) throw new LibraryError(500, "The recording root is not configured correctly.");
    const directory = path.resolve(listing.rootDirectory);
    const entries = Array.isArray(listing.recordings) ? listing.recordings.map(object) : [];
    try {
      const realDirectory = await realpath(directory);
      return { directory, realDirectory, entries };
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === "ENOENT" && entries.length === 0) return { directory, entries };
      throw new LibraryError(404, "The saved recording folder is unavailable.");
    }
  }

  private async session(id: string, root?: Awaited<ReturnType<RecordingLibrary["root"]>>, allowActive = false): Promise<SavedSession> {
    recordingId(id);
    const scope = root ?? await this.root();
    if (!scope.realDirectory) throw new LibraryError(404, "The saved recording was not found.");
    let status: Row;
    try { status = await this.controller.status(id); }
    catch { throw new LibraryError(404, "The saved recording was not found."); }
    const manifest = object(status.manifest);
    if (status.recordingId !== id || manifest.recordingId !== id) throw new LibraryError(404, "The recording manifest does not match this ID.");
    if (!allowActive && (!SAVED_STATES.has(String(status.state)) || !SAVED_STATES.has(String(manifest.state ?? status.state))))
      throw new LibraryError(409, "Wait until the recording finishes saving before opening its files.");
    if (typeof status.sessionDirectory !== "string" || !path.isAbsolute(status.sessionDirectory)) throw new LibraryError(403, "The recording folder is outside its configured root.");
    const requested = path.resolve(status.sessionDirectory);
    if (!path.basename(requested).endsWith("-" + id) || !inside(scope.directory, requested)) throw new LibraryError(403, "The recording folder is outside its configured root.");
    try {
      const info = await lstat(requested);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new LibraryError(403, "A recording folder cannot be a symbolic link.");
      const directory = await realpath(requested);
      if (!inside(scope.realDirectory, directory) || !path.basename(directory).endsWith("-" + id)) throw new LibraryError(403, "The recording folder resolves outside its configured root.");
      return { recordingId: id, directory, manifest, status };
    } catch (cause) {
      if (cause instanceof LibraryError) throw cause;
      throw new LibraryError(404, "The saved recording folder is unavailable.");
    }
  }

  private async checkedArtifact(session: SavedSession, key: string): Promise<RecordingArtifact> {
    const artifact = ARTIFACTS[key];
    if (!Object.hasOwn(ARTIFACTS, key) || !artifact) throw new LibraryError(404, "That recording file is not available.");
    const configured = object(session.manifest.artifacts)[key];
    if (configured !== undefined && configured !== artifact.filename) throw new LibraryError(403, "The recording file does not match the allowed artifact name.");
    const requested = path.join(session.directory, artifact.filename);
    try {
      const info = await lstat(requested);
      if (!info.isFile() || info.isSymbolicLink()) throw new LibraryError(403, "Recording files must be regular files inside their saved session.");
      const filename = await realpath(requested);
      if (!inside(session.directory, filename)) throw new LibraryError(403, "The recording file resolves outside its saved session.");
      return { path: filename, mimeType: artifact.mimeType, size: info.size, ...(artifact.download ? { downloadName: artifact.filename } : {}) };
    } catch (cause) {
      if (cause instanceof LibraryError) throw cause;
      throw new LibraryError(404, "That file has not been saved for this recording.");
    }
  }

  async list(): Promise<{ rootDirectory: string; recordings: Row[] }> {
    const scope = await this.root();
    const recordings = await Promise.all(scope.entries.map(async (entry) => {
      if (typeof entry.recordingId !== "string" || !/^[a-f0-9]{32}$/.test(entry.recordingId)) return undefined;
      try {
        const session = await this.session(entry.recordingId, scope);
        const links: RecordingLibraryLink[] = [];
        for (const [key, artifact] of Object.entries(ARTIFACTS)) {
          try { await this.checkedArtifact(session, key); links.push({ key, label: artifact.label, url: `/recordings/${session.recordingId}/${key}` }); }
          catch { /* A failed/older case may not have every derived artifact. */ }
        }
        const quality = object(session.manifest.quality), input = object(quality.input), progress = object(session.manifest.progress);
        return { ...entry, recordingId: session.recordingId, label: session.manifest.label ?? entry.label ?? "OS navigation",
          state: session.status.state, createdUtc: session.manifest.createdUtc ?? entry.createdUtc,
          sessionDirectory: session.directory, manifestPath: path.join(session.directory, "manifest.json"),
          referenceChecksPassed: quality.preciseReferenceChecksPassed ?? null,
          manualEvents: input.manualObservationCount ?? progress.observedManualEvents ?? null,
          scriptedPackets: input.scriptedPacketCount ?? null,
          browserReplayableSteps: object(quality.navigation).browserReplayableSteps ?? null,
          durationSeconds: object(quality.timing).spanSeconds ?? null, links };
      } catch { return undefined; }
    }));
    return { rootDirectory: scope.directory, recordings: recordings.filter((entry): entry is NonNullable<typeof entry> => entry !== undefined) };
  }

  async artifact(id: string, key: string): Promise<RecordingArtifact> {
    recordingId(id);
    if (!Object.hasOwn(ARTIFACTS, key)) throw new LibraryError(404, "That recording file is not available.");
    return this.checkedArtifact(await this.session(id), key);
  }

  async openFolder(id: string): Promise<{ recordingId: string; path: string }> {
    const session = await this.session(recordingId(id), undefined, true);
    await (this.options.openFolder ?? openExplorer)(session.directory);
    return { recordingId: session.recordingId, path: session.directory };
  }
}
