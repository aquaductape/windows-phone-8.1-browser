#!/usr/bin/env node
import path from "node:path";
import { NativeEmulatorBridge } from "./bridge.js";
import { RecordingManager, writeRecordingJsonAtomic } from "./recording.js";
import { createRecordingConsole } from "./recording-console.js";
import { connectRecorderProxy } from "./recorder-proxy.js";
import { resolveVmName } from "./emulator-target.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let readyFile: string | undefined, backendUrl: string | undefined;
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index], value = args[index + 1];
    if (!value || (flag !== "--ready-file" && flag !== "--backend-url") || (flag === "--ready-file" ? readyFile !== undefined : backendUrl !== undefined))
      throw new Error("Usage: node dist/record-navigation.js [--ready-file <absolute-path>] [--backend-url <loopback-url>].");
    if (flag === "--ready-file") readyFile = value; else backendUrl = value;
  }
  if (readyFile && !path.win32.isAbsolute(readyFile)) throw new Error("--ready-file must be an absolute Windows path.");
  for (const name of ["WINDOWS_PHONE_RECORDING_DIR", "WINDOWS_PHONE_FFMPEG_PATH", "WINDOWS_PHONE_XDE_DIR"] as const) {
    if (process.env[name] !== undefined && !path.win32.isAbsolute(process.env[name]!)) throw new Error(`${name} must be an absolute Windows path.`);
  }
  const vmName = await resolveVmName();
  const sdkDirectory = process.env.WINDOWS_PHONE_XDE_DIR;
  const bridge = new NativeEmulatorBridge({ sdkDirectory, vmName });
  const recordings = new RecordingManager(bridge, { sdkDirectory, rootDirectory: process.env.WINDOWS_PHONE_RECORDING_DIR, ffmpegPath: process.env.WINDOWS_PHONE_FFMPEG_PATH });
  const proxy = backendUrl ? await connectRecorderProxy(recordings, backendUrl) : undefined;
  const stopOwnedRecordings = async () => { await proxy?.shutdown(); await recordings.shutdown(); };
  let closing = false;
  const panel = await createRecordingConsole(proxy ?? recordings, {
    vmName, onIdle: async () => { await stopOwnedRecordings(); process.exitCode = 0; },
  });
  const shutdown = async () => { if (closing) return; closing = true; await panel.close(); await stopOwnedRecordings(); await bridge.waitForIdle(); };
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { void shutdown().catch((cause) => { process.stderr.write(`Recorder shutdown failed: ${cause instanceof Error ? cause.message : String(cause)}\n`); process.exitCode = 1; }); });
  // A detached helper commonly has closed stdin. Its explicit Stop control,
  // native duration limit, signals, and 30-minute idle timer own its lifetime.
  const ready = { event: "navigation_console_ready", version: "0.3.1", url: panel.url, pid: process.pid, vmName, maxDurationMs: 180_000, idleTimeoutMs: 30 * 60_000, existingRecordingService: Boolean(proxy) };
  if (readyFile) await writeRecordingJsonAtomic(readyFile, ready);
  process.stdout.write(JSON.stringify(ready) + "\n");
}

main().catch((cause) => { process.stderr.write(`Navigation recorder: ${cause instanceof Error ? cause.message : String(cause)}\n`); process.exitCode = 1; });
