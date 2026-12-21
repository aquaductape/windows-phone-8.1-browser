import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import type { RecordingController } from "./recording.js";
import { recordingConsolePage } from "./recording-console-page.js";
import { LibraryError, RecordingLibrary, type RecordingLibraryOptions } from "./recording-library.js";

type Row = Record<string, unknown>;
export type NavigationConsoleController = Pick<RecordingController, "start" | "status" | "stop" | "list">;
export interface NavigationConsoleOptions extends RecordingLibraryOptions {
  vmName?: string;
  idleTimeoutMs?: number;
  onIdle?: () => void | Promise<void>;
}
export interface NavigationConsole {
  url: string;
  close(): Promise<void>;
}

const MAX_BODY_BYTES = 16 * 1024;
const TERMINAL = new Set(["idle", "completed", "failed", "interrupted"]);
class ConsoleError extends Error { constructor(readonly status: number, message: string) { super(message); } }

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(value));
}
function textField(value: unknown, maximum: number, name: string): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || value.length > maximum || /[\x00-\x1f\x7f]/.test(value)) throw new ConsoleError(400, `${name} must be text of at most ${maximum} characters.`);
  return value.trim() || undefined;
}
function record(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ConsoleError(400, "Send a JSON object.");
  return value as Row;
}
function onlyKeys(value: Row, keys: string[]): void {
  if (Object.keys(value).some((key) => !keys.includes(key))) throw new ConsoleError(400, "The request contains an unsupported field.");
}
function readJson(request: IncomingMessage): Promise<Row> {
  if (!(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return Promise.reject(new ConsoleError(415, "Send application/json."));
  return new Promise((resolve, reject) => {
    let size = 0, settled = false;
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => fail(new ConsoleError(408, "The request body timed out.")), 10_000);
    const fail = (error: Error) => { if (settled) return; settled = true; clearTimeout(timer); chunks.length = 0; reject(error); };
    request.on("data", (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) fail(new ConsoleError(413, "The request body exceeds 16 KiB."));
      else chunks.push(chunk);
    });
    request.once("error", fail);
    request.once("aborted", () => fail(new ConsoleError(400, "The request was interrupted.")));
    request.once("end", () => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      try { resolve(record(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"))); }
      catch (error) { reject(error instanceof ConsoleError ? error : new ConsoleError(400, "The request is not valid JSON.")); }
    });
  });
}

/** Local-only control panel; native recording work remains in the controller. */
export async function createRecordingConsole(controller: NavigationConsoleController, options: NavigationConsoleOptions = {}): Promise<NavigationConsole> {
  const token = randomBytes(32).toString("hex");
  const library = new RecordingLibrary(controller, options);
  let origin = "", host = "", current: Row | undefined, recordingId: string | undefined;
  let state = "idle", error: string | undefined, starting = false, stopRequested = false, closed = false;
  let idleSince = Date.now();
  const idleTimeoutMs = options.idleTimeoutMs ?? 30 * 60_000;
  if (!Number.isFinite(idleTimeoutMs) || idleTimeoutMs < 100 || idleTimeoutMs > 24 * 60 * 60_000) throw new Error("Invalid console idle timeout.");
  const vmName = options.vmName ?? "Windows Phone 8.1";
  const snapshot = () => ({ state, vmName, recordingId: recordingId ?? null, ...(current ? { recording: current } : {}), ...(error ? { error } : {}) });
  const update = (result: Row) => {
    current = result;
    if (typeof result.state === "string") state = result.state;
    if (TERMINAL.has(state)) idleSince = Date.now();
  };
  const refresh = async () => {
    if (recordingId && !starting && !TERMINAL.has(state)) {
      const queriedId = recordingId;
      const result = await controller.status(queriedId);
      if (recordingId !== queriedId || starting || closed) return;
      current = result; if (typeof result.state === "string") state = result.state;
      if (TERMINAL.has(state)) idleSince = Date.now();
    }
  };
  const requestStop = () => {
    stopRequested = true;
    if (starting || !recordingId || TERMINAL.has(state)) return;
    state = "stopping";
    void controller.stop(recordingId).then(update).catch((cause) => { error = cause instanceof Error ? cause.message : String(cause); });
  };
  const server = http.createServer(async (request, response) => {
    try {
      if (request.headers.host !== host || (request.headers.origin !== undefined && request.headers.origin !== origin)) throw new ConsoleError(403, "Only this local recorder origin is allowed.");
      const url = new URL(request.url ?? "/", origin);
      if (url.origin !== origin || url.search || url.hash) throw new ConsoleError(404, "Not found.");
      if (request.method === "GET" && url.pathname === "/") {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${token}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` });
        response.end(recordingConsolePage(token)); return;
      }
      const artifact = /^\/recordings\/([a-f0-9]{32})\/([A-Za-z]+)$/.exec(url.pathname);
      if (request.method === "GET" && artifact) {
        const file = await library.artifact(artifact[1]!, artifact[2]!);
        response.writeHead(200, { "Content-Type": file.mimeType, "Content-Length": String(file.size), "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Referrer-Policy": "no-referrer",
          "Content-Security-Policy": "default-src 'none'; sandbox", ...(file.downloadName ? { "Content-Disposition": `attachment; filename="${file.downloadName}"` } : {}) });
        const stream = createReadStream(file.path);
        response.once("close", () => stream.destroy());
        stream.once("error", () => response.destroy());
        stream.pipe(response); return;
      }
      if (request.method !== "POST") throw new ConsoleError(405, "Use the recorder controls.");
      const supplied = request.headers["x-recorder-token"];
      if (typeof supplied !== "string" || !/^[a-f0-9]{64}$/.test(supplied) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(token))) throw new ConsoleError(403, "The recorder control token is missing or invalid.");
      const body = await readJson(request);
      if (url.pathname === "/api/status") { onlyKeys(body, []); await refresh(); json(response, 200, snapshot()); return; }
      if (url.pathname === "/api/recordings") { onlyKeys(body, []); json(response, 200, await library.list()); return; }
      if (url.pathname === "/api/delete-preview") {
        onlyKeys(body, ["recording_id"]);
        if (starting || !TERMINAL.has(state)) throw new ConsoleError(409, "Finish saving the current recording before reviewing deletion.");
        if (typeof body.recording_id !== "string") throw new ConsoleError(400, "Choose a saved recording.");
        json(response, 200, await library.previewDelete(body.recording_id)); return;
      }
      if (url.pathname === "/api/delete-recording") {
        onlyKeys(body, ["recording_id", "confirmation_token", "acknowledge_dependencies"]);
        if (starting || !TERMINAL.has(state)) throw new ConsoleError(409, "Finish saving the current recording before deleting a saved case.");
        if (typeof body.recording_id !== "string" || typeof body.confirmation_token !== "string"
          || (body.acknowledge_dependencies !== undefined && typeof body.acknowledge_dependencies !== "boolean"))
          throw new ConsoleError(400, "Review the saved recording before deleting it.");
        const result = await library.delete(body.recording_id, body.confirmation_token, body.acknowledge_dependencies === true);
        if (recordingId === body.recording_id) { recordingId = undefined; current = undefined; state = "idle"; error = undefined; idleSince = Date.now(); }
        json(response, 200, result); return;
      }
      if (url.pathname === "/api/open-folder") {
        onlyKeys(body, ["recording_id"]);
        if (typeof body.recording_id !== "string") throw new ConsoleError(400, "Choose a saved recording.");
        json(response, 200, await library.openFolder(body.recording_id)); return;
      }
      if (url.pathname === "/api/start") {
        onlyKeys(body, ["label", "max_duration_ms"]);
        if (!TERMINAL.has(state) || starting) throw new ConsoleError(409, "A case is already active.");
        const label = textField(body.label, 80, "Case name") ?? `OS navigation ${new Date().toISOString()}`;
        const duration = body.max_duration_ms ?? 180_000;
        if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 1000 || duration > 180_000) throw new ConsoleError(400, "Choose a duration between 1 and 180 seconds.");
        state = "starting"; starting = true; stopRequested = false; recordingId = undefined; current = undefined; error = undefined; idleSince = Date.now();
        void controller.start({ vmName, label, maxDurationMs: duration, maxFps: 144, manualGestures: true }).then((result) => {
          update(result); recordingId = typeof result.recordingId === "string" ? result.recordingId : undefined;
          if (!recordingId) throw new Error("The recorder did not return a recording ID.");
        }).catch((cause) => { state = "failed"; error = cause instanceof Error ? cause.message : String(cause); idleSince = Date.now(); }).finally(() => { starting = false; if (stopRequested) requestStop(); });
        json(response, 202, snapshot()); return;
      }
      if (url.pathname === "/api/stop") { onlyKeys(body, []); requestStop(); json(response, 202, snapshot()); return; }
      throw new ConsoleError(404, "Not found.");
    } catch (cause) { json(response, cause instanceof ConsoleError || cause instanceof LibraryError ? cause.status : 500, { error: cause instanceof Error ? cause.message : "Recorder request failed." }); }
  });
  server.requestTimeout = 12_000; server.headersTimeout = 10_000; server.keepAliveTimeout = 1000;
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("The recorder did not obtain a local port.");
  host = `127.0.0.1:${address.port}`; origin = `http://${host}`;
  let refreshing = false;
  const progressTimer = setInterval(() => {
    if (closed || refreshing || !recordingId || starting || TERMINAL.has(state)) return;
    refreshing = true;
    void refresh().catch((cause) => { error = cause instanceof Error ? cause.message : String(cause); }).finally(() => { refreshing = false; });
  }, 1000);
  progressTimer.unref();
  let idleTimer: ReturnType<typeof setTimeout>;
  const scheduleIdle = () => {
    idleTimer = setTimeout(() => {
      if (closed) return;
      if (TERMINAL.has(state) && !starting && Date.now() - idleSince >= idleTimeoutMs) { void close().then(() => options.onIdle?.()).catch((cause) => { process.stderr.write(`Recorder idle cleanup failed: ${cause instanceof Error ? cause.message : String(cause)}\n`); }); }
      else scheduleIdle();
    }, Math.min(idleTimeoutMs, 60_000));
    idleTimer.unref();
  };
  const close = async () => {
    if (closed) return; closed = true; clearTimeout(idleTimer); clearInterval(progressTimer);
    requestStop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  scheduleIdle();
  return { url: origin + "/", close };
}
