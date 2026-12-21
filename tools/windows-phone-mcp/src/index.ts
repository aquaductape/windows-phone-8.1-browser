#!/usr/bin/env node
import path from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { BridgeError, DEFAULT_VM_NAME, NativeEmulatorBridge, ensureBridgeBuilt } from "./bridge.js";
import { createEmulatorServer } from "./server.js";
import { RecordingManager } from "./recording.js";
import { resolveVmName } from "./emulator-target.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    process.stdout.write(`Windows Phone Emulator MCP\n\nUsage: node dist/index.js [--build-bridge | --open-tools-manage-tailscale | --help]\n\nWith no arguments, serves MCP over stdio.\n--open-tools-manage-tailscale opens Accelerometer on the configured VM and temporarily stops Tailscale if required. Run the administrator launcher for this operation.\nTrusted host configuration:\n  WINDOWS_PHONE_XDE_DIR       Optional installed XDE SDK directory\n  WINDOWS_PHONE_VM_NAME       Explicit default emulator VM name\n  WINDOWS_PHONE_RECORDING_DIR Optional absolute recording artifact root\n  WINDOWS_PHONE_FFMPEG_PATH   Existing FFmpeg executable with gfxcapture/FFV1\n\nThe VM target uses WINDOWS_PHONE_VM_NAME first, then package-local local-emulator.json, then ${DEFAULT_VM_NAME} when neither is present. An invalid local configuration is an error.\nThe native x86 bridge builds on first use with the installed .NET Framework C# compiler. High-precision recording additionally needs Windows 10 SDK WinRT metadata.\nNo execution-policy changes, UAC prompts, or global MCP registrations are made.\n`);
    return;
  }
  if (args.length === 1 && args[0] === "--build-bridge") {
    process.stderr.write(`Built emulator bridge: ${await ensureBridgeBuilt()}\n`);
    return;
  }
  const openTools = args.length === 1 && args[0] === "--open-tools-manage-tailscale";
  if (args.length > 0 && !openTools) throw new Error(`Unknown argument: ${args[0]}. Use --help.`);

  const sdkDirectory = process.env.WINDOWS_PHONE_XDE_DIR;
  if (sdkDirectory !== undefined && !path.win32.isAbsolute(sdkDirectory)) {
    throw new Error("WINDOWS_PHONE_XDE_DIR must be an absolute Windows path.");
  }
  const vmName = await resolveVmName();
  const bridge = new NativeEmulatorBridge({ sdkDirectory, vmName });
  if (openTools) {
    const result = await bridge.request("toolsOpen", { tab: "Accelerometer", manageTailscale: true, timeoutMs: 30_000 });
    process.stdout.write(JSON.stringify({ ok: true, result }) + "\n");
    return;
  }
  for (const name of ["WINDOWS_PHONE_RECORDING_DIR", "WINDOWS_PHONE_FFMPEG_PATH"] as const) {
    if (process.env[name] !== undefined && !path.win32.isAbsolute(process.env[name]!)) throw new Error(`${name} must be an absolute Windows path.`);
  }
  const recordings = new RecordingManager(bridge, {
    rootDirectory: process.env.WINDOWS_PHONE_RECORDING_DIR, ffmpegPath: process.env.WINDOWS_PHONE_FFMPEG_PATH, sdkDirectory,
  });
  const server = createEmulatorServer(bridge, { defaultVmName: vmName, recordings });
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await recordings.shutdown();
    // Finish any transaction before an orderly exit, including its restoration.
    await bridge.waitForIdle();
    await server.close();
  };
  const requestShutdown = () => void shutdown().catch((error) => {
    process.stderr.write(`Shutdown failed: ${String(error)}\n`);
    process.exitCode = 1;
  });
  // A host may disconnect by closing stdio rather than sending a signal.
  // Stop capture and release guest contacts before allowing the process to exit.
  process.stdin.once("end", requestShutdown);
  process.stdin.once("close", requestShutdown);
  process.once("SIGINT", requestShutdown);
  process.once("SIGTERM", requestShutdown);
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  if (error instanceof BridgeError) {
    process.stderr.write(JSON.stringify({ ok: false, error: { code: error.code, message: error.message, details: error.details } }) + "\n");
  } else {
    process.stderr.write(`Windows Phone MCP: ${error instanceof Error ? error.message : String(error)}\n`);
  }
  process.exitCode = 1;
});
