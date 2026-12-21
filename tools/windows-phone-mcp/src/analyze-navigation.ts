#!/usr/bin/env node
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NativeEmulatorBridge, PACKAGE_ROOT } from "./bridge.js";
import { RecordingManager, writeRecordingJsonAtomic } from "./recording.js";
import { artifactPath, enrichNavigationRecording } from "./recording-analysis.js";
import type { RecordingManifest } from "./recording-types.js";
import { HELD_CONTACT_GUIDANCE } from "./navigation-analysis.js";

async function hashFile(filename: string) {
  const hash = createHash("sha256"); let bytes = 0;
  for await (const chunk of createReadStream(filename)) { bytes += chunk.length; hash.update(chunk); }
  return { bytes, sha256: hash.digest("hex") };
}

/** Rebuild derived navigation artifacts without changing the original observations. */
export async function analyzeSavedNavigation(recordingId: string, rootDirectory?: string) {
  if (!/^[a-f0-9]{32}$/.test(recordingId)) throw new Error("Provide one 32-character recording ID.");
  const manager = new RecordingManager(new NativeEmulatorBridge(), { rootDirectory });
  const status = await manager.status(recordingId);
  const manifest = status.manifest as RecordingManifest, directory = String(status.sessionDirectory);
  if (!["completed", "failed", "interrupted"].includes(manifest.state)) throw new Error("Wait until recording and finalization have stopped.");
  const evidence = JSON.parse(await readFile(artifactPath(directory, manifest.artifacts.evidenceIndex ?? "evidence-index.json"), "utf8")) as {
    recordingId: string; masterVideo?: { path: string; bytes: number; sha256: string }; rawJournals?: { path: string; bytes: number; sha256: string }[];
  };
  if (evidence.recordingId !== recordingId || !evidence.masterVideo || !evidence.rawJournals?.length) throw new Error("The source evidence index is missing or does not match this recording.");
  for (const entry of [evidence.masterVideo, ...evidence.rawJournals]) {
    const observed = await hashFile(artifactPath(directory, entry.path));
    if (entry.bytes !== observed.bytes || entry.sha256 !== observed.sha256) throw new Error(`Original evidence integrity check failed: ${entry.path}`);
  }
  const quality = { ...manifest.quality, navigation: undefined };
  const derivedManifest = { ...manifest, quality };
  const analysis = await enrichNavigationRecording(directory, derivedManifest);
  const warnings = [...new Set([...manifest.warnings.filter((warning) => !warning.startsWith("Automatic navigation analysis did not complete.")
    && !warning.startsWith("Some held contacts exceed the checkpoint sample budget.")
    && !warning.startsWith("Some post-release windows exceed the checkpoint sample budget.")), ...analysis.warnings])];
  const updated: RecordingManifest = { ...manifest, artifacts: { ...manifest.artifacts, ...analysis.artifacts, navigationHandoff: "NAVIGATION.md" }, warnings,
    quality: { ...quality, navigation: analysis.summary }, navigationReanalyzedUtc: new Date().toISOString() };
  const scenarioFile = artifactPath(directory, analysis.artifacts.scenario);
  const scenario = JSON.parse(await readFile(scenarioFile, "utf8"));
  scenario.quality = updated.quality;
  await writeRecordingJsonAtomic(scenarioFile, scenario);
  await writeFile(artifactPath(directory, "NAVIGATION.md"), `# Automatic navigation reference\n\nRecording ID: \`${recordingId}\`\n\nOriginal evidence integrity was verified before rebuilding this dataset. Video and raw input/clock/resource journals remain unchanged; see \`evidence-index.json\`.\n\nRead \`scenario.json\` for automatic steps and original native-frame checkpoints, \`navigation-events.jsonl\` for full input paths/timing, and \`screen-states.jsonl\` / \`screen-telemetry.jsonl\` for app/page suggestions and their screen evidence. App/page labels are visual inferences, not guest API state.\n\nThere are ${analysis.summary.inputEvents} observed navigation events and ${analysis.summary.screenObservations} screen checkpoints. Browser fixtures are in each touch event's \`browserReplay\`; they preserve recorded coordinates, including points outside the displayed phone. Map them against the webpage phone's content rectangle and use pointer capture. The separate \`replay\` field describes native SDK limits and can be unsupported when a path leaves the guest display. Do not clamp the source path or invent missing input.\n\nRead \`quality.json\` for clock/pixel/cadence/input checks and capture load. Compare original frame PTS rather than requested FPS. No bug notes or manually authored expected behavior are required.\n`);
  const handoffFile = artifactPath(directory, manifest.artifacts.handoff ?? "HANDOFF.md");
  const handoff = await readFile(handoffFile, "utf8").catch(() => "");
  const heldGuidance = "\n## Held contact checkpoints\n\n" + HELD_CONTACT_GUIDANCE + "\n";
  await writeFile(artifactPath(directory, "NAVIGATION.md"), heldGuidance, { flag: "a" });
  if (handoff) await writeFile(handoffFile, handoff.replace(/- Automatic navigation analysis did not complete[^\n]*\n?/g,
    "- Navigation artifacts were rebuilt from unchanged original observations; see `NAVIGATION.md`.\n")
    .replace(/\n## Held contact checkpoints\n[\s\S]*?(?=\n## |$)/, "") + heldGuidance);
  await writeRecordingJsonAtomic(artifactPath(directory, manifest.artifacts.quality ?? "quality.json"), { ...updated.quality, warnings });
  await writeRecordingJsonAtomic(path.join(directory, "manifest.json"), updated);
  await writeRecordingJsonAtomic(path.join(directory, "manifest.partial.json"), updated);
  return { recordingId, sessionDirectory: directory, sourceIntegrityVerified: true, navigation: analysis.summary, warnings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(PACKAGE_ROOT, "dist", "analyze-navigation.js")) {
  const args = process.argv.slice(2);
  if (args.length !== 1) throw new Error("Usage: node dist/analyze-navigation.js <recording-id>");
  const root = process.env.WINDOWS_PHONE_RECORDING_DIR;
  if (root !== undefined && !path.win32.isAbsolute(root)) throw new Error("WINDOWS_PHONE_RECORDING_DIR must be absolute.");
  analyzeSavedNavigation(args[0]!, root).then((result) => process.stdout.write(JSON.stringify(result, null, 2) + "\n")).catch((cause) => {
    process.stderr.write(`Navigation analysis failed: ${cause instanceof Error ? cause.message : String(cause)}\n`); process.exitCode = 1;
  });
}
