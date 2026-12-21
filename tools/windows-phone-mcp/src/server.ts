import { McpServer, type CallToolResult, type JSONObject, type ToolAnnotations } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { BridgeError, DEFAULT_VM_NAME, type EmulatorBridge } from "./bridge.js";
import type { RecordingController } from "./recording.js";
import type { RecordingAction } from "./recording-types.js";

export const TOOL_NAMES = [
  "emulator_discover", "emulator_status", "emulator_launch", "emulator_close",
  "emulator_tools_open", "emulator_tools_select_tab", "emulator_screenshot",
  "emulator_button", "emulator_text", "emulator_key", "emulator_tap", "emulator_swipe",
  "emulator_accelerometer", "emulator_location", "emulator_orientation",
  "emulator_recording_start", "emulator_recording_status", "emulator_recording_action", "emulator_recording_stop",
  "emulator_record_sequence", "emulator_recording_list", "emulator_recording_frame", "emulator_recording_extract",
] as const;

export const TOOLS_TABS = [
  "Accelerometer", "Location", "Screenshot", "Network", "SdCard", "Notifications", "Checkpoints", "Sensors",
] as const;

export const SERVER_INSTRUCTIONS = `Native refs: emulator_recording_start or emulator_record_sequence -> emulator_recording_status -> emulator_recording_stop -> frame/extract tools. During capture use emulator_recording_action; ordinary guest mutations/screenshots are blocked. Only perform intended guest input. Recording never changes networking. Other host network changes require explicit user authorization, manage_tailscale=true and an administrator; Tailscale is restored with a watchdog.
Start with emulator_discover/status. Recordings return asynchronous job IDs; poll status until a final manifest is published, then read quality/HANDOFF and use emulator_recording_frame/extract or list to reuse artifacts in another chat. Lossless pixels and exact compositor-clock matching do not prove every guest-generated frame was captured. Equal pixels are not evidence of new frames. Manual mouse events are host observations, not confirmed guest delivery. Tap/swipe use native portrait device pixels; map resized screenshot coordinates back using nativeWidth/width and nativeHeight/height.
Control the installed Windows Phone emulator through its vendor automation interface. Screenshots contain only the phone display. Hardware buttons, text, and keys affect the active guest app, so use them only for the user's intended action. Use emulator_text for printable text; emulator_key sends guest key events, and shortcut handling depends on the focused guest control. Closing requires an explicit user request; confirmed is an accidental-call guard, not proof of authorization.
The old Tools Network tab crashes on adapters without MAC addresses, including Tailscale. emulator_tools_open defaults to no host network changes and checks all five Tools connections. Opting in to manage_tailscale stops the service, opens and verifies Accelerometer, and restores Tailscale; an independent native watchdog also protects restoration. Never keep retrying Network or Refresh against an incompatible adapter. The server exposes no arbitrary shell or code execution tool. Errors include a code and actionable details; report incomplete restoration rather than assuming it succeeded.`;

const readOnly: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const localChange: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const guestInput: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };

const keyName = z.string().regex(
  /^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Enter|Return|Tab|Escape|Space|Back|Delete|Home|End|PageUp|PageDown|Left|Right|Up|Down|ShiftKey|ControlKey|Menu)$/,
  "Use a supported Windows Forms key name, such as A, Enter, Left, or ControlKey.",
);

function jsonObject(value: Record<string, unknown>): JSONObject {
  return JSON.parse(JSON.stringify(value)) as JSONObject;
}

function errorResult(error: unknown): CallToolResult {
  const failure = error instanceof BridgeError
    ? { code: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }) }
    : { code: "EMULATOR_OPERATION_FAILED", message: error instanceof Error ? error.message : String(error) };
  const data = jsonObject({ error: failure });
  return { isError: true, content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

function resultContent(result: Record<string, unknown>, expectImage: boolean): CallToolResult {
  const { imageBase64, ...metadata } = result;
  if (expectImage || imageBase64 !== undefined) {
    if (typeof imageBase64 !== "string" || imageBase64.length === 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(imageBase64)
      || result.mimeType !== "image/png") {
      throw new BridgeError("INVALID_SCREENSHOT", "The emulator bridge did not return a valid PNG image.");
    }
    const data = jsonObject(metadata);
    return {
      content: [
        { type: "text", text: JSON.stringify(data, null, 2) },
        { type: "image", data: imageBase64, mimeType: "image/png" },
      ],
      structuredContent: data,
    };
  }
  const data = jsonObject(result);
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

export interface EmulatorServerOptions {
  defaultVmName?: string;
  recordings?: RecordingController;
}

/** The injectable bridge keeps protocol verification independent from the real phone. */
export function createEmulatorServer(bridge: EmulatorBridge, options: EmulatorServerOptions = {}): McpServer {
  const server = new McpServer({ name: "windows-phone-emulator", version: "0.3.1" }, { instructions: SERVER_INSTRUCTIONS });
  const vm = z.string().min(1).max(128).regex(/^[^\x00-\x1f\x7f]+$/).refine((value) => value.trim().length > 0)
    .default(options.defaultVmName ?? DEFAULT_VM_NAME).describe("The existing Hyper-V emulator VM name.");
  const common = { vm_name: vm };
  const tab = z.enum(TOOLS_TABS);
  const coordinate = z.number().int().min(0).max(4095);
  const call = async (action: string, args: Record<string, unknown>, expectImage = false): Promise<CallToolResult> => {
    try {
      return resultContent(await bridge.request(action, args), expectImage);
    } catch (error) {
      return errorResult(error);
    }
  };
  const recordingCall = async (operation: (recordings: RecordingController) => Promise<Record<string, unknown>>, expectImage = false): Promise<CallToolResult> => {
    try {
      if (!options.recordings) throw new BridgeError("RECORDING_NOT_CONFIGURED", "The recording supervisor is not configured in this server instance.");
      return resultContent(await operation(options.recordings), expectImage);
    } catch (error) { return errorResult(error); }
  };

  server.registerTool("emulator_discover", {
    title: "Discover emulator installation",
    description: "Find the installed XDE SDK, emulator images, running emulator processes, and relevant local prerequisites. Does not launch or alter the emulator.",
    inputSchema: z.object({}).strict(), annotations: readOnly,
  }, async () => call("discover", {}));

  server.registerTool("emulator_status", {
    title: "Read emulator status",
    description: "Read VM state, Tools readiness, active tab, and adapter compatibility. Use before input or opening Tools; does not stop Tailscale.",
    inputSchema: z.object(common).strict(), annotations: readOnly,
  }, async ({ vm_name }) => call("status", { vmName: vm_name }));

  server.registerTool("emulator_launch", {
    title: "Launch Windows Phone emulator",
    description: "Launch or attach to the local emulator with a user-selected VHD or the discovered existing image. Does not install software, elevate privileges, or change host networking.",
    inputSchema: z.object({
      ...common,
      vhd_path: z.string().regex(/^(?:[A-Za-z]:[\\/]|\\\\)[^\x00\r\n]*\.vhd$/i, "Provide an absolute Windows .vhd path.").optional(),
      memory_mb: z.union([z.literal(512), z.literal(1024), z.literal(2048)]).default(512),
      video: z.enum(["480x800", "720x1280", "768x1280", "1080x1920"]).default("480x800"),
      language: z.string().regex(/^[0-9a-fA-F]{3,8}$/).default("409").describe("Windows language ID in hexadecimal; 409 is en-US."),
      wait_ready: z.boolean().default(true),
      timeout_ms: z.number().int().min(1000).max(90_000).default(45_000),
    }).strict(), annotations: localChange,
  }, async ({ vm_name, vhd_path, memory_mb, video, language, wait_ready, timeout_ms }) => call("launch", {
    vmName: vm_name, ...(vhd_path === undefined ? {} : { vhdPath: vhd_path }),
    memoryMb: memory_mb, video, language, waitReady: wait_ready, timeoutMs: timeout_ms,
  }));

  server.registerTool("emulator_close", {
    title: "Close emulator",
    description: "Close the emulator and its running VM only when the user requests it. This can lose unsaved guest work. confirmed=true is an accidental-call guard, not evidence of user consent.",
    inputSchema: z.object({ ...common, confirmed: z.literal(true) }).strict(),
    annotations: { ...localChange, destructiveHint: true },
  }, async ({ vm_name, confirmed }) => call("close", { vmName: vm_name, confirmed }));

  server.registerTool("emulator_tools_open", {
    title: "Open verified Emulator Tools",
    description: "Open Tools after all five connections are ready and verify the selected tab. By default never changes host networking. manage_tailscale=true explicitly permits a temporary service interruption, requires an already elevated server, and restores Tailscale with a watchdog. Prefer Accelerometer; incompatible Network tabs are rejected.",
    inputSchema: z.object({
      ...common, tab: tab.default("Accelerometer"),
      manage_tailscale: z.boolean().default(false).describe("Opt in only when the user has authorized temporarily stopping and restoring Tailscale."),
      timeout_ms: z.number().int().min(1000).max(60_000).default(30_000),
    }).strict(), annotations: { ...localChange, destructiveHint: true },
  }, async ({ vm_name, tab, manage_tailscale, timeout_ms }) => call("toolsOpen", {
    vmName: vm_name, tab, manageTailscale: manage_tailscale, timeoutMs: timeout_ms,
  }));

  server.registerTool("emulator_tools_select_tab", {
    title: "Select Emulator Tools tab",
    description: "Select a tab in the existing Tools window. Network is refused when host adapter data would trigger the legacy crash. Does not stop Tailscale or open a missing Tools window.",
    inputSchema: z.object({ ...common, tab }).strict(), annotations: localChange,
  }, async ({ vm_name, tab }) => call("toolsSelectTab", { vmName: vm_name, tab }));

  server.registerTool("emulator_screenshot", {
    title: "Capture emulator screenshot",
    description: "Return an inline PNG of the phone display only, with width/height plus original nativeWidth/nativeHeight. Scale image coordinates back to native pixels: x*nativeWidth/width, y*nativeHeight/height. Does not capture the frame, other apps, or write a user-chosen file.",
    inputSchema: z.object({
      ...common, max_width: z.number().int().min(120).max(2160).default(480),
    }).strict(), annotations: readOnly,
  }, async ({ vm_name, max_width }) => call("screenshot", {
    vmName: vm_name, maxWidth: max_width,
  }, true));

  server.registerTool("emulator_button", {
    title: "Press phone hardware button",
    description: "Press a simulated phone hardware button in the VM. The action affects the active guest app and can trigger calls, navigation, or other app behavior; use for the user's intended action.",
    inputSchema: z.object({
      ...common, button: z.enum(["Back", "Start", "Search", "VolumeUp", "VolumeDown", "Power", "Camera", "FrontFacingCamera"]),
    }).strict(), annotations: guestInput,
  }, async ({ vm_name, button }) => call("button", { vmName: vm_name, button }));

  server.registerTool("emulator_text", {
    title: "Type text into phone",
    description: "Send literal text to the currently focused guest control through the vendor input interface. Inspect the screen and establish the intended focus first; text is never interpreted as host commands.",
    inputSchema: z.object({ ...common, text: z.string().min(1).max(4096) }).strict(), annotations: guestInput,
  }, async ({ vm_name, text }) => call("text", { vmName: vm_name, text }));

  server.registerTool("emulator_key", {
    title: "Send guest key events",
    description: "Send supported guest key-down events and release the keys in reverse order through the VM input pipe. Use emulator_text for printable text. Shortcut and navigation behavior depend on the focused guest control; sending a chord does not guarantee the app handles it. Does not inject host keyboard input.",
    inputSchema: z.object({ ...common, keys: z.array(keyName).min(1).max(8) }).strict(), annotations: guestInput,
  }, async ({ vm_name, keys }) => call("key", { vmName: vm_name, keys }));

  server.registerTool("emulator_tap", {
    title: "Tap phone screen",
    description: "Tap a portrait phone at native device-pixel coordinates, using a verified screenshot as reference. Rejects landscape orientation and coordinates outside the actual display.",
    inputSchema: z.object({
      ...common, x: coordinate, y: coordinate, hold_ms: z.number().int().min(20).max(3000).default(80),
    }).strict(), annotations: guestInput,
  }, async ({ vm_name, x, y, hold_ms }) => call("tap", { vmName: vm_name, x, y, holdMs: hold_ms }));

  server.registerTool("emulator_swipe", {
    title: "Swipe phone screen",
    description: "Send one continuous portrait touch gesture in native device pixels. Check a screenshot first. Releases its touch contact in cleanup; rejects landscape or out-of-bounds coordinates.",
    inputSchema: z.object({
      ...common, from_x: coordinate, from_y: coordinate, to_x: coordinate, to_y: coordinate,
      duration_ms: z.number().int().min(50).max(5000).default(400), steps: z.number().int().min(2).max(120).default(20),
    }).strict(), annotations: guestInput,
  }, async ({ vm_name, from_x, from_y, to_x, to_y, duration_ms, steps }) => call("swipe", {
    vmName: vm_name, fromX: from_x, fromY: from_y, toX: to_x, toY: to_y, durationMs: duration_ms, steps,
  }));

  server.registerTool("emulator_accelerometer", {
    title: "Set simulated acceleration",
    description: "Set the emulator's accelerometer X/Y/Z values in g through the sensor pipe. The active guest app can react to this sensor input.",
    inputSchema: z.object({
      ...common, x: z.number().min(-16).max(16), y: z.number().min(-16).max(16), z: z.number().min(-16).max(16),
    }).strict(), annotations: localChange,
  }, async ({ vm_name, x, y, z }) => call("accelerometer", { vmName: vm_name, x, y, z }));

  server.registerTool("emulator_location", {
    title: "Set simulated location",
    description: "Set GNSS, Wi-Fi, and cell-provider latitude/longitude to the same simulated point inside the emulator. Does not change the host's location settings.",
    inputSchema: z.object({ ...common, latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).strict(),
    annotations: localChange,
  }, async ({ vm_name, latitude, longitude }) => call("location", { vmName: vm_name, latitude, longitude }));

  server.registerTool("emulator_orientation", {
    title: "Rotate phone display",
    description: "Set the emulator display orientation. Tap/swipe require Portrait; inspect another screenshot after rotation.",
    inputSchema: z.object({ ...common, orientation: z.enum(["Portrait", "LandscapeLeft", "LandscapeRight"]) }).strict(),
    annotations: localChange,
  }, async ({ vm_name, orientation }) => call("orientation", { vmName: vm_name, orientation }));

  const recordingId = z.string().regex(/^[a-f0-9]{32}$/).describe("Recording ID returned by a recording start/sequence/list tool.");
  const point = z.object({ x: coordinate, y: coordinate, at_ms: z.number().min(0).max(30_000) }).strict();
  const actionSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("tap"), x: coordinate, y: coordinate, hold_ms: z.number().int().min(20).max(3000).default(80) }).strict(),
    z.object({ type: z.literal("swipe"), from_x: coordinate, from_y: coordinate, to_x: coordinate, to_y: coordinate,
      duration_ms: z.number().int().min(50).max(5000).default(400), steps: z.number().int().min(2).max(120).default(20) }).strict(),
    z.object({ type: z.literal("touch_path"), points: z.array(point).min(2).max(2000).refine((points) => points[0]!.at_ms === 0 && points.every((value, index) => index === 0 || value.at_ms > points[index - 1]!.at_ms), "Touch point offsets must start at zero and increase strictly.") }).strict(),
    z.object({ type: z.literal("button"), button: z.enum(["Back", "Start", "Search", "VolumeUp", "VolumeDown", "Power", "Camera", "FrontFacingCamera"]) }).strict(),
    z.object({ type: z.literal("text"), text: z.string().min(1).max(4096) }).strict(),
    z.object({ type: z.literal("key"), keys: z.array(keyName).min(1).max(8) }).strict(),
  ]);
  const recordingCommon = {
    ...common, label: z.string().trim().min(1).max(80).regex(/^[^\x00-\x1f\x7f]+$/).default("native-animation"),
    max_duration_ms: z.number().int().min(1000).max(180_000).default(180_000),
    max_fps: z.number().min(1).max(240).default(60).describe("Requested compositor update limit, not a guarantee of genuine new frames or exact cadence."),
    manual_gestures: z.boolean().default(true).describe("Observe mouse gestures scoped to this emulator; no global keyboard logging."),
  };
  server.registerTool("emulator_recording_start", {
    title: "Start native animation recording",
    description: "Start an asynchronous native-pixel lossless recording up to 3 minutes, with an independent WGC clock and optional scoped manual mouse observations. Returns after actual capture and unique clock alignment. After stop automatically generates native navigation checkpoints, gesture metrics, OCR/page candidates and a scenario test artifact. No bug notes required; video/raw journals are ground truth. No guest input or network changes.",
    inputSchema: z.object(recordingCommon).strict(), annotations: localChange,
  }, async ({ vm_name, label, max_duration_ms, max_fps, manual_gestures }) => recordingCall((recordings) => recordings.start({
    vmName: vm_name, label, maxDurationMs: max_duration_ms, maxFps: max_fps, manualGestures: manual_gestures,
  })));

  server.registerTool("emulator_recording_status", {
    title: "Read recording job status",
    description: "Read progress or the atomic final manifest without waiting behind recording/input work. Final manifests identify native video, source PTS, input traces, clock alignment, quality report, and handoff artifacts. Also reads finalized sessions from an earlier server/chat.",
    inputSchema: z.object({ recording_id: recordingId }).strict(), annotations: readOnly,
  }, async ({ recording_id }) => recordingCall((recordings) => recordings.status(recording_id)));

  server.registerTool("emulator_recording_action", {
    title: "Dispatch recorded guest input",
    description: "Perform one intended guest action through the active recording worker and log requested timing plus actual host dispatch brackets. at_ms is relative to the verified first video frame; omit for immediate input. Guest delivery/handling is not confirmed. Use text for printable text; key shortcuts depend on the guest control.",
    inputSchema: z.object({ recording_id: recordingId, action: actionSchema, at_ms: z.number().min(0).max(180_000).optional() }).strict(), annotations: guestInput,
  }, async ({ recording_id, action, at_ms }) => recordingCall((recordings) => recordings.action(recording_id, action as RecordingAction, at_ms)));

  server.registerTool("emulator_recording_stop", {
    title: "Stop and finalize recording",
    description: "Request recording stop without waiting behind a gesture. Releases active contacts/keys, gracefully finalizes video, and generates quality/handoff artifacts. Returns a stopping job; poll status until completed/failed. Existing finalized jobs are returned unchanged.",
    inputSchema: z.object({ recording_id: recordingId }).strict(), annotations: localChange,
  }, async ({ recording_id }) => recordingCall((recordings) => recordings.stop(recording_id)));

  const sequenceSchema = z.object({
    ...recordingCommon, pre_roll_ms: z.number().int().min(0).max(10_000).default(1000), post_roll_ms: z.number().int().min(0).max(10_000).default(800),
    actions: z.array(z.object({ at_ms: z.number().min(0).max(180_000), action: actionSchema }).strict()).min(1).max(256),
  }).strict().superRefine((value, context) => {
    let previous = -1;
    value.actions.forEach((entry, index) => {
      if (entry.at_ms < previous) context.addIssue({ code: "custom", path: ["actions", index, "at_ms"], message: "Sequence action offsets must be nondecreasing." });
      previous = entry.at_ms;
      const action = entry.action;
      const duration = action.type === "tap" ? action.hold_ms : action.type === "swipe" ? action.duration_ms : action.type === "touch_path" ? action.points.at(-1)!.at_ms : 0;
      if (value.pre_roll_ms + entry.at_ms + duration + value.post_roll_ms > value.max_duration_ms) context.addIssue({ code: "custom", path: ["actions", index], message: "This action plus pre/post-roll exceeds max_duration_ms." });
    });
  });
  server.registerTool("emulator_record_sequence", {
    title: "Record a scripted native sequence",
    description: "Start an asynchronous lossless recording, wait for actual capture/clock readiness, then run a typed gesture/input plan and stop after post-roll. Action offsets are relative to pre-roll; every actual dispatch/lateness is logged. Duration is bounded to 3 minutes; poll recording_status for automatic navigation scenarios and native reference frames. Uses no shell/code and never changes networking.",
    inputSchema: sequenceSchema, annotations: guestInput,
  }, async ({ vm_name, label, max_duration_ms, max_fps, manual_gestures, pre_roll_ms, post_roll_ms, actions }) => recordingCall((recordings) => recordings.sequence({
    vmName: vm_name, label, maxDurationMs: max_duration_ms, maxFps: max_fps, manualGestures: manual_gestures,
    preRollMs: pre_roll_ms, postRollMs: post_roll_ms, actions: actions as { at_ms: number; action: RecordingAction }[],
  })));

  server.registerTool("emulator_recording_list", {
    title: "Find saved native recordings",
    description: "List recording sessions under the configured artifact root so another chat or restarted server can find their manifests and quality/handoff files.",
    inputSchema: z.object({ limit: z.number().int().min(1).max(100).default(50) }).strict(), annotations: readOnly,
  }, async ({ limit }) => recordingCall((recordings) => recordings.list(limit)));

  server.registerTool("emulator_recording_frame", {
    title: "Read an original recorded frame",
    description: "Export and return one native-resolution lossless PNG by decoded frame index from a finalized recording. No interpolation or resizing. Check the manifest/quality report before treating it as a timing reference.",
    inputSchema: z.object({ recording_id: recordingId, frame_index: z.number().int().min(0).max(100_000) }).strict(), annotations: readOnly,
  }, async ({ recording_id, frame_index }) => recordingCall((recordings) => recordings.frame(recording_id, frame_index), true));

  server.registerTool("emulator_recording_extract", {
    title: "Export original recording frames",
    description: "Export 1 to 120 original frame indices as native PNG files under the finalized session. Returns paths and quality metadata for a separate recreation agent; never interpolates frames or writes outside the session.",
    inputSchema: z.object({ recording_id: recordingId, frame_indices: z.array(z.number().int().min(0).max(100_000)).min(1).max(120) }).strict(), annotations: readOnly,
  }, async ({ recording_id, frame_indices }) => recordingCall((recordings) => recordings.extract(recording_id, frame_indices)));

  return server;
}
