import type { RecordingController } from "./recording.js";
import type { RecordingStartOptions } from "./recording-types.js";

type Row = Record<string, unknown>;
type LocalRecordings = Pick<RecordingController, "status" | "list">;
export interface RecorderProxy extends Pick<RecordingController, "start" | "status" | "stop" | "list"> { shutdown(): Promise<void> }
const TERMINAL = new Set(["idle", "completed", "failed", "interrupted"]);
function row(value: unknown): Row { return value && typeof value === "object" && !Array.isArray(value) ? value as Row : {}; }
function sleep(ms: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, ms)); }

/** Connect updated controls to an already authorized local recorder without changing its privilege level. */
export async function connectRecorderProxy(local: LocalRecordings, backendUrl: string, options: {
  requestTimeoutMs?: number; startupTimeoutMs?: number; pollIntervalMs?: number;
} = {}): Promise<RecorderProxy> {
  const url = new URL(backendUrl);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("The recorder backend must be a loopback http://127.0.0.1:<port>/ URL.");
  const requestTimeoutMs = options.requestTimeoutMs ?? 3000, startupTimeoutMs = options.startupTimeoutMs ?? 60_000, pollIntervalMs = options.pollIntervalMs ?? 150;
  if (![requestTimeoutMs, startupTimeoutMs, pollIntervalMs].every((value) => Number.isSafeInteger(value) && value > 0)
    || requestTimeoutMs > 3000 || startupTimeoutMs > 60_000 || pollIntervalMs > 1000) throw new Error("Invalid recorder proxy time limit.");
  async function read(pathname: string, token?: string, body?: Row): Promise<string> {
    const response = await fetch(new URL(pathname, url), { method: token ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(requestTimeoutMs),
      headers: token ? { "Content-Type": "application/json", "X-Recorder-Token": token } : {}, ...(token ? { body: JSON.stringify(body ?? {}) } : {}) });
    const reader = response.body?.getReader(); const chunks: Uint8Array[] = []; let bytes = 0;
    try {
      if (reader) for (;;) { const part = await reader.read(); if (part.done) break; bytes += part.value.length;
        if (bytes > 256 * 1024) { await reader.cancel(); throw new Error("Recorder response exceeded its size limit."); } chunks.push(part.value); }
    } finally { reader?.releaseLock(); }
    const text = Buffer.concat(chunks).toString("utf8");
    if (!response.ok) throw new Error(String(row(JSON.parse(text || "{}")).error ?? `Recorder request failed (${response.status}).`));
    return text;
  }
  const html = await read("/");
  const token = /const token="([a-f0-9]{64})"/.exec(html)?.[1];
  if (!token) throw new Error("The local recording service did not expose its control token. Reopen the recording helper.");
  const api = async (pathname: string, body?: Row) => row(JSON.parse(await read(pathname, token, body)));
  let ownedId: string | undefined, starting = false;
  const ownedSnapshot = (snapshot: Row, id: string) => snapshot.recordingId === id;
  const proxy: RecorderProxy = {
    status: (id) => local.status(id), list: (limit) => local.list(limit),
    async start(input: RecordingStartOptions) {
      if (starting) throw new Error("A recorder startup is already pending.");
      if (input.manualGestures !== true || input.maxFps !== 144 || !Number.isInteger(input.maxDurationMs) || input.maxDurationMs < 1000 || input.maxDurationMs > 180_000)
        throw new Error("The shared recorder supports manual cases up to three minutes at the native capture setting.");
      starting = true; let accepted = false, observedId: string | undefined;
      try {
        const before = await api("/api/status");
        if (!TERMINAL.has(String(before.state))) throw new Error("The recording service already has an active case.");
        if (before.vmName !== input.vmName) throw new Error("The recording service targets a different or unidentified emulator. Restart the recorder for the selected VM before recording.");
        let snapshot = await api("/api/start", { label: input.label, max_duration_ms: input.maxDurationMs }); accepted = true;
        const until = Date.now() + startupTimeoutMs;
        for (;;) {
          const id = typeof snapshot.recordingId === "string" && /^[a-f0-9]{32}$/.test(snapshot.recordingId) ? snapshot.recordingId : undefined;
          const recording = row(snapshot.recording), manifest = row(recording.manifest);
          if (id) {
            if (manifest.label !== input.label || manifest.vmName !== input.vmName || recording.recordingId !== id)
              throw new Error("The recording service returned another case; it was not adopted or stopped.");
            observedId = id;
          }
          if (snapshot.state === "recording" && observedId) { ownedId = observedId; return recording; }
          if (TERMINAL.has(String(snapshot.state))) throw new Error(String(snapshot.error ?? row(manifest.error).message ?? "The recording service stopped during startup."));
          if (Date.now() >= until) throw new Error("The recording service did not finish starting within its time limit.");
          await sleep(pollIntervalMs); snapshot = await api("/api/status");
        }
      } catch (cause) {
        if (accepted) {
          try {
            const current = await api("/api/status");
            if (!TERMINAL.has(String(current.state)) && ((observedId && ownedSnapshot(current, observedId))
              || (!observedId && current.state === "starting" && !current.recordingId))) await api("/api/stop");
          } catch { /* The native recorder retains its own finite duration and cleanup bounds. */ }
        }
        throw cause;
      } finally { starting = false; }
    },
    async stop(id: string) {
      if (!ownedId || id !== ownedId) throw new Error("This panel does not own that active recording.");
      const current = await api("/api/status");
      if (!ownedSnapshot(current, id)) throw new Error("The recording service is controlling another case; it was not stopped.");
      if (!TERMINAL.has(String(current.state))) await api("/api/stop");
      return local.status(id);
    },
    async shutdown() {
      if (!ownedId) return;
      const current = await api("/api/status").catch(() => undefined);
      if (current && ownedSnapshot(current, ownedId) && !TERMINAL.has(String(current.state))) await api("/api/stop");
    },
  };
  return proxy;
}
