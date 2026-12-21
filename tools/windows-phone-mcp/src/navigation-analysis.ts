import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { RecordingManifest } from "./recording-types.js";

type Row = Record<string, unknown>;
type Point = { x: number; y: number; atMs: number; videoTimeMs: number | null };
type LabelConfidence = "user_asserted" | "heuristic" | "unknown";
export interface ScreenClassification {
  app: string | null;
  page: string | null;
  source: "user_annotation" | "visual_heuristic" | "unknown";
  confidence: LabelConfidence;
  rule: string | null;
  evidence: string[];
  guestStateConfirmed: false;
}
export interface NavigationFrame {
  frameIndex: number;
  videoTimeMs: number;
  sourcePts?: string;
  sourceTimeBase?: string;
  pixelSha256?: string;
}
export interface NavigationEvent extends Row {
  id: string;
  kind: string;
  source: "vendor_guest_input" | "host_observation";
  startVideoTimeMs: number | null;
  endVideoTimeMs: number | null;
  durationMs: number | null;
  guestDeliveryConfirmed: false;
}
export interface NavigationInput {
  manifest: RecordingManifest;
  events: Row[];
  frames: Row[];
  annotations?: Row[];
  screens?: Row[];
}

function finite(value: unknown): number | null { return typeof value === "number" && Number.isFinite(value) ? value : null; }
function integer(value: unknown): bigint | null {
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  return null;
}
function record(value: unknown): Row { return value && typeof value === "object" && !Array.isArray(value) ? value as Row : {}; }
function text(value: unknown, max = 4096): string | null { return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null; }
function round(value: number): number { return Math.round(value * 1e6) / 1e6; }
function distance(a: Pick<Point, "x" | "y">, b: Pick<Point, "x" | "y">) { return Math.hypot(b.x - a.x, b.y - a.y); }
function duration(start: number | null, end: number | null): number | null { return start !== null && end !== null && end >= start ? round(end - start) : null; }

function relativeTicks(manifest: RecordingManifest, value: unknown): bigint | null {
  const alignment = manifest.sourceClockAlignment;
  if (alignment.method !== "exact_unique_wgc_timestamp_match") return null;
  const frequency = integer(manifest.inputClock?.qpcFrequency);
  const qpc = integer(value);
  if (qpc === null || qpc < 0n || frequency === null || frequency <= 0n) return null;
  let origin = integer(alignment.absoluteFirstFrameWgc100ns);
  if (origin === null) {
    const rawOrigin = integer(alignment.absoluteFirstFrameQpc);
    if (rawOrigin !== null) origin = rawOrigin * 10_000_000n / frequency;
  }
  return origin === null ? null : qpc * 10_000_000n / frequency - origin;
}

/** Keeps absolute QPC arithmetic in BigInt; only the small relative interval becomes a Number. */
export function navigationEventTimeMs(manifest: RecordingManifest, row: Row, fields: string[] = ["observedQpcTicks", "actualQpcTicks", "dispatchBeforeQpcTicks"]): number | null {
  for (const field of fields) {
    if (row[field] === undefined) continue;
    const ticks = relativeTicks(manifest, row[field]);
    return ticks === null ? null : Number(ticks) / 10_000;
  }
  return null;
}

function explicitTime(row: Row): number | null {
  return finite(row.videoTimeMs) ?? finite(row.video_time_ms) ?? finite(row.at_ms) ?? finite(row.atMs);
}
function rowTime(manifest: RecordingManifest, row: Row): number | null {
  return navigationEventTimeMs(manifest, row) ?? explicitTime(row);
}

const unknownScreen = (): ScreenClassification => ({ app: null, page: null, source: "unknown", confidence: "unknown", rule: null, evidence: [], guestStateConfirmed: false });

/** Conservative landmarks describe visible text only; they never query the guest's foreground application. */
export function classifyScreenText(value: string): ScreenClassification {
  const normalized = value.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  const contains = (needle: string) => normalized.includes(needle);
  const rules: { app: string; page: string; rule: string; anchors: string[]; minimum: number; required?: string[] }[] = [
    { app: "Shell", page: "Start", rule: "start_tile_landmarks", anchors: ["fake gsm network", "people", "kid's corner"], minimum: 2, required: ["kid's corner"] },
    { app: "Settings", page: "Settings", rule: "settings_header_and_pivots", anchors: ["settings", "system", "applications"], minimum: 3 },
    { app: "Office", page: "Office", rule: "office_header_and_pivots", anchors: ["office", "recent", "places"], minimum: 3 },
    { app: "People", page: "People", rule: "people_header_and_pivots", anchors: ["people", "what's new", "together"], minimum: 3 },
    { app: "Calendar", page: "Calendar", rule: "calendar_header_and_modes", anchors: ["calendar", "agenda", "month", "week", "day"], minimum: 3, required: ["calendar"] },
    { app: "Phone", page: "Phone", rule: "phone_header_and_pivots", anchors: ["phone", "history", "speed dial"], minimum: 3 },
  ];
  const candidates = rules.filter((rule) => (rule.required ?? []).every(contains) && rule.anchors.filter(contains).length >= rule.minimum);
  // The native thin tile font can lose its outside glyphs in local OCR. Require
  // both distinctive labels together; a clipped Kid's Corner alone also appears
  // during transitions and is deliberately insufficient.
  const gsmTile = /\b(?:f?ake)\s+gsm\s+networ[k]?\b/.exec(normalized)?.[0];
  const kidsTile = /\bk?id's\s+corner\b/.exec(normalized)?.[0];
  if (gsmTile && kidsTile && !candidates.some((candidate) => candidate.app === "Shell" && candidate.page === "Start"))
    candidates.push({ app: "Shell", page: "Start", rule: "paired_start_tile_text_fragments", anchors: [gsmTile, kidsTile], minimum: 2 });
  // A long app list can contain every app's name; require multiple distinctive list entries
  // and no tile/pivot landmark before proposing App List.
  const listAnchors = ["alarms", "battery saver", "calculator", "calendar", "camera", "cortana", "data sense", "feedback", "files", "games", "storage sense"];
  const listEvidence = listAnchors.filter(contains);
  if (listEvidence.length >= 6 && !contains("kid's corner") && candidates.length === 0) {
    return { app: "Shell", page: "App List", source: "visual_heuristic", confidence: "heuristic", rule: "multiple_app_list_entries", evidence: listEvidence, guestStateConfirmed: false };
  }
  if (candidates.length !== 1) return unknownScreen();
  const candidate = candidates[0]!;
  return { app: candidate.app, page: candidate.page, source: "visual_heuristic", confidence: "heuristic", rule: candidate.rule, evidence: candidate.anchors.filter(contains), guestStateConfirmed: false };
}

function frameTime(frame: Row): number | null {
  const explicit = finite(frame.videoTimeMs);
  if (explicit !== null) return explicit;
  const pts = integer(frame.sourcePts ?? frame.pts);
  const match = /^(\d+)[/:](\d+)$/.exec(String(frame.sourceTimeBase ?? frame.timeBase ?? ""));
  if (pts === null || !match || BigInt(match[2]!) === 0n) return null;
  return Number(pts * BigInt(match[1]!) * 1_000_000_000n / BigInt(match[2]!)) / 1e6;
}

function framesFrom(rows: Row[]): NavigationFrame[] {
  return rows.flatMap((row) => {
    const index = finite(row.frameIndex), at = frameTime(row);
    if (index === null || !Number.isSafeInteger(index) || index < 0 || at === null) return [];
    return [{ frameIndex: index, videoTimeMs: at, ...(typeof row.sourcePts === "string" ? { sourcePts: row.sourcePts } : {}),
      ...(typeof row.sourceTimeBase === "string" ? { sourceTimeBase: row.sourceTimeBase } : {}),
      ...(typeof row.pixelSha256 === "string" ? { pixelSha256: row.pixelSha256 } : {}) }];
  }).sort((a, b) => a.videoTimeMs - b.videoTimeMs || a.frameIndex - b.frameIndex);
}

function packets(rows: Row[]): Row[] {
  const result: Row[] = [];
  const visit = (value: unknown, depth = 0) => {
    if (!value || typeof value !== "object" || depth > 6) return;
    if (!Array.isArray(value) && typeof (value as Row).event === "string") { result.push(value as Row); return; }
    for (const child of Object.values(value)) visit(child, depth + 1);
  };
  rows.forEach((row) => visit(row));
  return result;
}

function metrics(points: Point[], elapsed: number | null) {
  let pathLength = 0, peakVelocity: number | null = null, maxExcursion = 0;
  const first = points[0];
  for (let index = 1; index < points.length; index++) {
    const prev = points[index - 1]!, point = points[index]!, segment = distance(prev, point);
    pathLength += segment;
    if (point.atMs > prev.atMs) peakVelocity = Math.max(peakVelocity ?? 0, segment / (point.atMs - prev.atMs) * 1000);
    if (first) maxExcursion = Math.max(maxExcursion, distance(first, point));
  }
  const last = points.at(-1), displacement = first && last ? distance(first, last) : 0;
  let direction: string | null = null;
  if (first && last && displacement > 0) {
    const directions = ["right", "down_right", "down", "down_left", "left", "up_left", "up", "up_right"];
    direction = directions[(Math.round(Math.atan2(last.y - first.y, last.x - first.x) / (Math.PI / 4)) + 8) % 8]!;
  }
  return { pathLengthPx: round(pathLength), displacementPx: round(displacement), maxExcursionPx: round(maxExcursion),
    direction, averageSpeedPxPerSecond: elapsed !== null && elapsed > 0 ? round(pathLength / elapsed * 1000) : null,
    peakSegmentSpeedPxPerSecond: peakVelocity === null ? null : round(peakVelocity),
    straightness: pathLength > 0 ? round(displacement / pathLength) : null };
}

function motionKind(points: Point[], elapsed: number | null): string {
  const motion = metrics(points, elapsed);
  if (motion.maxExcursionPx <= 12) return elapsed !== null && elapsed >= 500 ? "long_press" : "tap";
  return motion.displacementPx >= 24 && elapsed !== null && elapsed <= 1500 && (motion.straightness ?? 0) >= 0.7 ? "swipe" : "drag";
}

function touchReplay(points: Point[], kind: string, elapsed: number | null, manifest: RecordingManifest) {
  const width = manifest.capture?.width, height = manifest.capture?.height;
  const reason = points.length < 2 ? "No complete contact path was observed." : elapsed === null || elapsed <= 0 ? "No positive complete gesture duration was observed."
    : !width || !height ? "Native viewport dimensions are unavailable." : points.some((p) => p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) ? "The contact left the native display."
      : points.length > 2000 ? "The path exceeds the MCP touch_path point limit; retain the full trace for a dedicated replayer." : null;
  if (reason) return { supported: false, reason, actions: [] };
  const first = points[0]!;
  if (kind === "tap" || kind === "long_press") return { supported: true, actions: [{ at_ms: 0, action: { type: "tap", x: Math.round(first.x), y: Math.round(first.y), hold_ms: Math.min(3000, Math.max(20, Math.round(elapsed!))) } }],
    caveats: ["Host timing is preserved in the trace; the tap hold hint is rounded and clamped to the MCP tool's supported interval."] };
  const unique = points.filter((point, index) => index === 0 || point.atMs > points[index - 1]!.atMs);
  if (unique.length < 2) return { supported: false, reason: "Distinct contact-point offsets are unavailable.", actions: [] };
  return { supported: true, actions: [{ at_ms: 0, action: { type: "touch_path", points: unique.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), at_ms: round(p.atMs) })) } }],
    caveats: ["This replays the observed host path; it does not establish the guest's original processed touch trajectory."] };
}

function browserTouchReplay(points: Point[], elapsed: number | null, complete: boolean, source: NavigationEvent["source"], extra: Row, manifest: RecordingManifest) {
  const width = manifest.capture?.width, height = manifest.capture?.height;
  const reason = !complete ? "The trace has no successful down/up pair."
    : extra.simultaneousButtons === true ? "Overlapping mouse buttons do not describe one isolated display contact."
      : extra.mouseButton !== undefined && extra.mouseButton !== "left" ? "Only isolated left-button display contacts have a browser touch fixture."
        : points.length < 2 ? "No complete contact path was observed."
          : points.length > 8192 ? "The path exceeds the browser fixture limit; every original point remains in the raw trace."
            : elapsed === null || elapsed <= 0 || !Number.isFinite(elapsed) ? "A verified positive input/video duration is unavailable."
              : !Number.isFinite(width) || !Number.isFinite(height) || !width || !height || width <= 0 || height <= 0 ? "Native viewport dimensions are unavailable."
                : points.some((point, index) => !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.atMs)
                  || point.atMs < 0 || point.videoTimeMs === null || !Number.isFinite(point.videoTimeMs)
                  || (index === 0 ? point.atMs !== 0 : point.atMs < points[index - 1]!.atMs)) ? "The complete finite, ordered, clock-aligned contact path is unavailable." : null;
  const nativeViewport = { width: width ?? null, height: height ?? null };
  if (reason) return { supported: false, kind: "pointer_path", source, guestDeliveryConfirmed: false, nativeViewport, reason, points: [] };
  return {
    supported: true, kind: "pointer_path", source, guestDeliveryConfirmed: false, nativeViewport,
    button: "left", pointerType: source === "host_observation" ? "mouse" : "touch",
    coordinateSpace: "native_display_pixels", timingBase: "milliseconds_from_contact_down",
    points: points.map((point) => ({ x: point.x, y: point.y, at_ms: point.atMs })),
    includesOutsideDisplay: points.some((point) => point.x < 0 || point.y < 0 || point.x >= width! || point.y >= height!),
    coordinateMapping: {
      target: "rendered_device_display_content_rect",
      pageX: "element.left + x * (element.width / nativeViewport.width)",
      pageY: "element.top + y * (element.height / nativeViewport.height)",
      clampCoordinates: false,
    },
    caveats: [
      "Preserve every point and its offset, including movement and release outside the display; use pointer capture and suitable page margins rather than clamping the path.",
      "This fixture preserves host observations or SDK dispatch locations, not a confirmed guest-processed touch trajectory. Browser input delivery remains the replayer's responsibility.",
    ],
  };
}

function makeTouch(id: string, source: NavigationEvent["source"], points: Point[], start: number | null, end: number | null, complete: boolean, extra: Row, manifest: RecordingManifest): NavigationEvent {
  const elapsed = duration(start, end), kind = complete ? motionKind(points, elapsed) : "incomplete_gesture";
  return { id, kind, source, startVideoTimeMs: start, endVideoTimeMs: end, durationMs: elapsed,
    path: points, metrics: metrics(points, elapsed), classification: "host_path_heuristic", guestDeliveryConfirmed: false,
    complete, ...extra, replay: complete ? touchReplay(points, kind, elapsed, manifest) : { supported: false, reason: "The trace has no successful down/up pair.", actions: [] },
    browserReplay: browserTouchReplay(points, elapsed, complete, source, extra, manifest) };
}

function scriptedEvents(manifest: RecordingManifest, rows: Row[]): NavigationEvent[] {
  const groups = new Map<string, { begin?: Row; end?: Row; dispatches: Row[]; requested?: Row }>();
  // The manager serializes action requests. A rejected native request may never
  // emit action_begin, so a FIFO would incorrectly attach it to a later action.
  let pendingRequest: Row | undefined;
  const nativeKind = (requested: Row) => requested.type === "swipe" || requested.type === "touch_path" ? "touchPath" : requested.type;
  for (const row of rows) {
    if (row.event === "action_requested") { pendingRequest = record(row.action); continue; }
    if (typeof row.actionId !== "string" || !["action_begin", "action_end", "gesture_dispatch"].includes(String(row.event))) continue;
    let group = groups.get(row.actionId);
    if (!group) { group = { dispatches: [] }; groups.set(row.actionId, group); }
    if (row.event === "action_begin") {
      group.begin = row;
      group.requested = pendingRequest && nativeKind(pendingRequest) === row.action ? pendingRequest : undefined;
      pendingRequest = undefined;
    }
    else if (row.event === "action_end") group.end = row;
    else group.dispatches.push(row);
  }
  const result: NavigationEvent[] = [];
  for (const [actionId, group] of groups) {
    const dispatches = group.dispatches;
    const first = dispatches[0] ?? group.begin, last = dispatches.at(-1) ?? group.end;
    if (!first) continue;
    const start = navigationEventTimeMs(manifest, first), end = last ? navigationEventTimeMs(manifest, last, ["dispatchAfterQpcTicks", "actualQpcTicks", "observedQpcTicks"]) : null;
    const failed = dispatches.filter((row) => row.ok !== true).length;
    const complete = group.end?.ok === true && failed === 0;
    const type = String(first.inputKind ?? group.begin?.action ?? "unknown");
    if (type === "touch" || ["tap", "touchPath"].includes(type)) {
      const touch = dispatches.filter((row) => row.inputKind === "touch");
      const points = touch.flatMap((row) => {
        const x = finite(row.x), y = finite(row.y), at = navigationEventTimeMs(manifest, row);
        return x !== null && y !== null ? [{ x, y, atMs: at !== null && start !== null ? round(at - start) : 0, videoTimeMs: at }] : [];
      });
      const ends = touch.some((row) => row.phase === "down" && row.ok === true) && touch.some((row) => row.phase === "up" && row.ok === true);
      result.push(makeTouch(`scripted-${actionId}`, "vendor_guest_input", points, start, end, complete && ends,
        { actionId, requestedAction: group.requested ?? null, dispatchCount: dispatches.length, failedDispatchCount: failed,
          startQpcTicks: first.dispatchBeforeQpcTicks ?? first.actualQpcTicks ?? null, endQpcTicks: last?.dispatchAfterQpcTicks ?? last?.actualQpcTicks ?? null }, manifest));
      continue;
    }
    const kind = type === "button" ? "hardware_button" : type === "key" ? "key" : type === "text" ? "text" : "unknown_input";
    const requested = group.requested;
    const action = requested?.type ? requested : kind === "hardware_button" && typeof first.button === "string" ? { type: "button", button: first.button }
      : kind === "key" ? { type: "key", keys: [...new Set(dispatches.filter((row) => row.phase === "key_down").map((row) => row.key))] } : null;
    result.push({ id: `scripted-${actionId}`, kind, source: "vendor_guest_input", actionId, startVideoTimeMs: start, endVideoTimeMs: end,
      durationMs: duration(start, end), guestDeliveryConfirmed: false, complete, button: first.button ?? null,
      keys: kind === "key" ? [...new Set(dispatches.filter((row) => row.phase === "key_down").map((row) => row.key))] : undefined,
      text: kind === "text" ? requested?.text ?? null : undefined, dispatchCount: dispatches.length, failedDispatchCount: failed,
      replay: { supported: complete && action !== null, actions: complete && action ? [{ at_ms: 0, action }] : [], reason: action === null ? "The literal input is unavailable." : undefined } });
  }
  return result;
}

function manualEvents(manifest: RecordingManifest, rows: Row[]): NavigationEvent[] {
  const result: NavigationEvent[] = [];
  const active = new Map<string, { id: string; start: number | null; points: Point[]; first: Row; last: Row; injected: boolean; ambiguous: boolean }>();
  let serial = 0;
  const addPoint = (group: typeof active extends Map<string, infer T> ? T : never, row: Row) => {
    const at = navigationEventTimeMs(manifest, row), x = finite(row.displayX), y = finite(row.displayY);
    if (x !== null && y !== null) group.points.push({ x, y, atMs: at !== null && group.start !== null ? round(at - group.start) : 0, videoTimeMs: at });
    group.last = row; group.injected ||= row.injected === true;
  };
  const finish = (button: string, complete: boolean) => {
    const group = active.get(button); if (!group) return;
    active.delete(button);
    const end = navigationEventTimeMs(manifest, group.last);
    const displayGesture = group.first.insideDisplay === true || group.first.scope === "display";
    const event = makeTouch(group.id, "host_observation", group.points, group.start, end, complete,
      { mouseButton: button, injected: group.injected, simultaneousButtons: group.ambiguous,
        startQpcTicks: group.first.observedQpcTicks ?? null, endQpcTicks: group.last.observedQpcTicks ?? null,
        scope: displayGesture ? "display" : "emulator_frame", rawObservationSequence: { first: group.first.sequence ?? null, last: group.last.sequence ?? null } }, manifest);
    if (!displayGesture) {
      event.kind = "frame_interaction";
      event.replay = { supported: false, reason: "Frame clicks are host skin interactions; a guest hardware-button identity was not observed.", actions: [] };
      event.browserReplay = { supported: false, kind: "pointer_path", source: "host_observation", guestDeliveryConfirmed: false,
        reason: "The contact began on the emulator skin, not the native display.", points: [] };
    }
    else if (button !== "left" || group.ambiguous) event.replay = { supported: false, reason: "Only isolated left-button display contacts map to a guest touch replay hint.", actions: [] };
    result.push(event);
  };
  for (const row of rows.filter((value) => value.event === "mouse")) {
    const kind = row.kind, button = typeof row.button === "string" ? row.button : null;
    if (kind === "down" && button) {
      finish(button, false);
      const group = { id: `manual-${++serial}`, start: navigationEventTimeMs(manifest, row), points: [] as Point[], first: row, last: row,
        injected: row.injected === true, ambiguous: active.size > 0 };
      for (const other of active.values()) other.ambiguous = true;
      addPoint(group, row); active.set(button, group);
    } else if (kind === "move") for (const group of active.values()) addPoint(group, row);
    else if (kind === "up" && button && active.has(button)) { addPoint(active.get(button)!, row); finish(button, true); }
    else if (kind === "wheel" || kind === "horizontal_wheel") {
      const at = navigationEventTimeMs(manifest, row);
      result.push({ id: `manual-${++serial}`, kind: "wheel", source: "host_observation", startVideoTimeMs: at, endVideoTimeMs: at,
        durationMs: 0, guestDeliveryConfirmed: false, complete: true, axis: kind === "horizontal_wheel" ? "x" : "y", wheelDelta: row.wheelDelta ?? null,
        x: finite(row.displayX), y: finite(row.displayY), injected: row.injected === true,
        replay: { supported: false, actions: [], reason: "The emulator SDK exposes touch paths, not the original host wheel delivery semantics." } });
    }
  }
  for (const button of [...active.keys()]) finish(button, false);
  return result;
}

function combineDoubleTaps(events: NavigationEvent[]): NavigationEvent[] {
  const result: NavigationEvent[] = [];
  for (const event of events) {
    const previous = result.at(-1);
    const firstPoint = (event.path as Point[] | undefined)?.[0], previousPoint = (previous?.path as Point[] | undefined)?.[0];
    const gap = previous?.endVideoTimeMs !== null && previous?.endVideoTimeMs !== undefined && event.startVideoTimeMs !== null ? event.startVideoTimeMs - previous.endVideoTimeMs : null;
    if (previous?.kind === "tap" && event.kind === "tap" && previous.simultaneousButtons !== true && event.simultaneousButtons !== true
      && previous.source === event.source && previous.mouseButton === event.mouseButton
      && previous.startVideoTimeMs !== null && firstPoint && previousPoint && gap !== null && gap >= 0 && gap <= 350 && distance(firstPoint, previousPoint) <= 18) {
      result.pop();
      const replayA = record(previous.replay), replayB = record(event.replay), offset = event.startVideoTimeMs! - previous.startVideoTimeMs!;
      const browserA = record(previous.browserReplay), browserB = record(event.browserReplay);
      result.push({ ...previous, id: `${previous.id}+${event.id}`, kind: "double_tap", endVideoTimeMs: event.endVideoTimeMs,
        durationMs: duration(previous.startVideoTimeMs, event.endVideoTimeMs), componentEvents: [previous.id, event.id], contacts: [previous.path, event.path], interTapGapMs: gap,
        replay: { supported: replayA.supported === true && replayB.supported === true,
          actions: [...(replayA.actions as Row[] ?? []), ...(replayB.actions as Row[] ?? []).map((row) => ({ ...row, at_ms: offset + Number(row.at_ms ?? 0) }))],
          caveats: ["Double-tap classification uses host time/distance thresholds; guest recognition is unobserved."] },
        browserReplay: { supported: browserA.supported === true && browserB.supported === true, kind: "pointer_sequence", source: previous.source,
          guestDeliveryConfirmed: false, nativeViewport: browserA.nativeViewport,
          contacts: [{ at_ms: 0, ...browserA }, { at_ms: offset, ...browserB }],
          includesOutsideDisplay: browserA.includesOutsideDisplay === true || browserB.includesOutsideDisplay === true,
          caveats: ["Preserve both contacts and their inter-contact offset; double-tap recognition by the guest or webpage is unobserved."] } });
    } else result.push(event);
  }
  return result;
}

function frameReference(frame: NavigationFrame | undefined) {
  return frame ? { ...frame, exportToolArguments: { frame_index: frame.frameIndex } } : null;
}
function beforeFrame(frames: NavigationFrame[], at: number): NavigationFrame | undefined {
  let low = 0, high = frames.length;
  while (low < high) { const mid = (low + high) >>> 1; if (frames[mid]!.videoTimeMs <= at) low = mid + 1; else high = mid; }
  return frames[low - 1];
}
function afterFrame(frames: NavigationFrame[], at: number): NavigationFrame | undefined {
  let low = 0, high = frames.length;
  while (low < high) { const mid = (low + high) >>> 1; if (frames[mid]!.videoTimeMs < at) low = mid + 1; else high = mid; }
  return frames[low];
}

function screenStates(input: NavigationInput, frames: NavigationFrame[]) {
  const states: Row[] = [];
  for (const row of input.screens ?? []) {
    const index = finite(row.frameIndex), indexed = index === null ? undefined : frames.find((frame) => frame.frameIndex === index);
    const reportedTime = rowTime(input.manifest, row), at = indexed?.videoTimeMs ?? reportedTime;
    if (at === null || (index !== null && (!Number.isSafeInteger(index) || index < 0 || !indexed))
      || (frames.length > 0 && (at < frames[0]!.videoTimeMs || at > frames.at(-1)!.videoTimeMs))) continue;
    const lines = Array.isArray(row.lines) ? row.lines : [];
    const recognized = typeof row.text === "string" ? row.text : lines.map((line) => typeof line === "string" ? line : String(record(line).text ?? "")).join("\n");
    const classification = classifyScreenText(recognized);
    states.push({ id: `screen-${states.length + 1}`, videoTimeMs: at, frameIndex: index, classification,
      visibleText: recognized, lines, imagePath: text(row.path), textSource: text(row.source) ?? "unspecified_visual_text", textConfidence: finite(row.confidence),
      timestampSource: indexed ? "source_frame_index" : "explicit_video_time", reportedVideoTimeMs: reportedTime,
      timestampMismatch: indexed && reportedTime !== null ? Math.abs(indexed.videoTimeMs - reportedTime) > 0.0001 : false,
      expectedBehavior: null, note: null });
  }
  for (const row of input.annotations ?? []) {
    const at = rowTime(input.manifest, row);
    if (at === null) continue;
    const app = text(row.app, 200), page = text(row.page, 200), label = text(row.label, 200);
    const classification: ScreenClassification = app || page ? { app, page, source: "user_annotation", confidence: "user_asserted", rule: null,
      evidence: [app && `app: ${app}`, page && `page: ${page}`].filter((value): value is string => Boolean(value)), guestStateConfirmed: false } : unknownScreen();
    states.push({ id: typeof row.id === "string" ? row.id : `annotation-${states.length + 1}`, videoTimeMs: at,
      frameIndex: beforeFrame(frames, at)?.frameIndex ?? null, classification, label,
      note: text(row.note ?? row.notes), expectedBehavior: text(row.expectedBehavior ?? row.expected_behavior),
      observedBehavior: text(row.observedBehavior ?? row.observed_behavior), source: "user_annotation" });
  }
  return states.sort((a, b) => Number(a.videoTimeMs) - Number(b.videoTimeMs) || (a.source === "user_annotation" ? 1 : -1));
}

function stateReference(states: Row[], at: number) {
  const state = states.filter((row) => Number(row.videoTimeMs) <= at).at(-1);
  if (!state) return { classification: unknownScreen(), observedAtMs: null, ageMs: null, stale: true };
  const age = at - Number(state.videoTimeMs);
  return { id: state.id, classification: age > 5000 ? unknownScreen() : state.classification, observedAtMs: state.videoTimeMs, ageMs: age,
    stale: age > 5000 };
}

function quietIntervals(frames: NavigationFrame[]) {
  const intervals: { startVideoTimeMs: number; endVideoTimeMs: number; durationMs: number; sampledFrames: number; pixelSha256: string }[] = [];
  let start = 0;
  for (let index = 1; index <= frames.length; index++) {
    if (index < frames.length && frames[index]!.pixelSha256 && frames[index]!.pixelSha256 === frames[start]!.pixelSha256) continue;
    const first = frames[start], last = frames[index - 1];
    if (first?.pixelSha256 && last && index - start > 1) intervals.push({ startVideoTimeMs: first.videoTimeMs, endVideoTimeMs: last.videoTimeMs,
      durationMs: round(last.videoTimeMs - first.videoTimeMs), sampledFrames: index - start, pixelSha256: first.pixelSha256 });
    start = index;
  }
  return intervals;
}

const HELD_CHECKPOINT_INTERVAL_MS = 100;
const MAX_HELD_CHECKPOINTS_PER_CONTACT = 64;
const HELD_VISUAL_QUIET_MS = 50;
const POST_RELEASE_INTERVAL_MS = 50;
const POST_RELEASE_WINDOW_MS = 3000;
const MAX_POST_RELEASE_CHECKPOINTS = 32;
export const HELD_CONTACT_GUIDANCE = "Inspect `during_contact` and `during_frame_contact` checkpoints in `scenario.json` while replaying the full recorded path with the button still held. Display contacts and emulator-skin contacts have explicit scopes; skin contact coordinates do not establish a hardware-button identity or enable a display-touch replay. Compare pressed geometry, edge-sensitive tilt and movement response, then inspect `after_release` checkpoints for recovery and continuing motion. A swipe/drag label is only a path heuristic. Check `pointerState`, contact/release offsets, `heldContactCoverage` and `postReleaseCoverage`, including sampling limits and maximum gaps. Before/after endpoints alone cannot validate transient appearances. These are source-frame observations, not manually authored behavior assertions, causal animation-duration claims or confirmed guest input delivery.";

/** Only successful, clock-aligned contact paths establish a held button interval. */
function observedContacts(event: NavigationEvent): Point[][] {
  if (event.complete !== true || event.simultaneousButtons === true || event.mouseButton !== undefined && event.mouseButton !== "left"
    || !["tap", "long_press", "swipe", "drag", "double_tap", "frame_interaction"].includes(event.kind)) return [];
  const paths = event.kind === "double_tap" ? event.contacts : [event.path];
  if (!Array.isArray(paths)) return [];
  return paths.filter((value): value is Point[] => Array.isArray(value) && value.length >= 2
    && value.every((point, index) => point && typeof point === "object"
      && finite(point.x) !== null && finite(point.y) !== null && finite(point.videoTimeMs) !== null
      && (index === 0 || point.videoTimeMs >= value[index - 1].videoTimeMs))
    && value.at(-1).videoTimeMs > value[0].videoTimeMs
    && Number.isFinite(value.at(-1).videoTimeMs - value[0].videoTimeMs));
}

/** Select real frames inside each contact, including transient changes and path turns. */
function heldContactCheckpoints(event: NavigationEvent, frames: NavigationFrame[]) {
  const checkpoints: Row[] = [];
  const frameContact = event.kind === "frame_interaction";
  const contactScope = frameContact ? "emulator_frame" : "display";
  const coordinateSpace = frameContact ? "native_display_relative_emulator_skin_pixels" : "native_display_pixels";
  const contacts = observedContacts(event).map((points, contactIndex) => {
    const start = points[0]!.videoTimeMs!, end = points.at(-1)!.videoTimeMs!;
    const interior = frames.filter((frame) => frame.videoTimeMs > start && frame.videoTimeMs < end);
    const candidates = new Map<number, { frame: NavigationFrame; reasons: Set<string>; priority: number }>();
    const add = (frame: NavigationFrame | undefined, reason: string, priority: number) => {
      if (!frame) return;
      const previous = candidates.get(frame.frameIndex);
      if (previous) { previous.reasons.add(reason); previous.priority = Math.min(previous.priority, priority); }
      else candidates.set(frame.frameIndex, { frame, reasons: new Set([reason]), priority });
    };
    const at = (time: number, reason: string, priority: number) => add(afterFrame(interior, time) ?? interior.at(-1), reason, priority);
    add(interior[0], "contact_started", 0);
    add(interior.at(-1), "before_release", 0);
    at((start + end) / 2, "contact_midpoint", 2);
    let nextPeriodicTime = start + HELD_CHECKPOINT_INTERVAL_MS;
    for (const frame of interior) {
      if (frame.videoTimeMs < nextPeriodicTime) continue;
      add(frame, "periodic", 2);
      nextPeriodicTime = start + (Math.floor((frame.videoTimeMs - start) / HELD_CHECKPOINT_INTERVAL_MS) + 1) * HELD_CHECKPOINT_INTERVAL_MS;
    }

    // The release location is not a held position. Preserve edge probes and
    // reversals without treating a heuristic swipe/drag label as guest behavior.
    const heldPoints = points.slice(0, -1);
    for (const axis of ["x", "y"] as const) {
      for (const direction of [-1, 1]) {
        const extreme = heldPoints.reduce((best, point) => point[axis] * direction > best[axis] * direction ? point : best);
        at(extreme.videoTimeMs!, "path_extremum", 1);
      }
    }
    let anchor = heldPoints[0]!, previousVector: { x: number; y: number } | undefined;
    for (const point of heldPoints.slice(1)) {
      const vector = { x: point.x - anchor.x, y: point.y - anchor.y }, length = Math.hypot(vector.x, vector.y);
      if (length < 8) continue;
      if (previousVector && (vector.x * previousVector.x + vector.y * previousVector.y) / (length * Math.hypot(previousVector.x, previousVector.y)) <= 0.5)
        at(anchor.videoTimeMs!, "direction_change", 1);
      previousVector = vector; anchor = point;
    }

    // Keep both edges of short pixel-change bursts, even between periodic
    // samples. A live tile may also change; this makes no causal attribution.
    let previousHash = beforeFrame(frames, start)?.pixelSha256;
    let changeStart: NavigationFrame | undefined, lastChange: NavigationFrame | undefined;
    const flushChange = () => {
      if (changeStart) { add(changeStart, "pixel_change_started", 1); add(lastChange, "pixel_change_ended", 1); }
      changeStart = undefined; lastChange = undefined;
    };
    for (const frame of interior) {
      const changed = Boolean(previousHash && frame.pixelSha256 && previousHash !== frame.pixelSha256);
      if (changed) { changeStart ??= frame; lastChange = frame; }
      else if (lastChange && frame.videoTimeMs - lastChange.videoTimeMs >= HELD_VISUAL_QUIET_MS) flushChange();
      previousHash = frame.pixelSha256;
    }
    flushChange();

    const available = [...candidates.values()].sort((a, b) => a.frame.videoTimeMs - b.frame.videoTimeMs || a.frame.frameIndex - b.frame.frameIndex);
    const selected = new Set(available.filter((candidate) => candidate.priority === 0));
    // Farthest-first selection covers the whole contact when many changes or
    // reversals exceed the budget, instead of dropping the end of a long hold.
    for (const priority of [1, 2]) {
      const remaining = available.filter((candidate) => candidate.priority === priority);
      while (selected.size < MAX_HELD_CHECKPOINTS_PER_CONTACT && remaining.length) {
        let bestIndex = 0, bestDistance = -1;
        for (let index = 0; index < remaining.length; index++) {
          const time = remaining[index]!.frame.videoTimeMs;
          const gap = Math.min(time - start, end - time, ...[...selected].map((candidate) => Math.abs(time - candidate.frame.videoTimeMs)));
          if (gap > bestDistance) { bestDistance = gap; bestIndex = index; }
        }
        selected.add(remaining.splice(bestIndex, 1)[0]!);
      }
    }
    const ordered = [...selected].sort((a, b) => a.frame.videoTimeMs - b.frame.videoTimeMs || a.frame.frameIndex - b.frame.frameIndex);
    for (const { frame, reasons } of ordered) {
      const pointer = beforePoint(points, frame.videoTimeMs);
      checkpoints.push({ source: "native_capture", stage: frameContact ? "during_frame_contact" : "during_contact", ...frameReference(frame), contactIndex,
        contactScope, coordinateSpace,
        contactStartVideoTimeMs: start, contactEndVideoTimeMs: end, contactOffsetMs: round(frame.videoTimeMs - start),
        pointerState: { buttons: 1, x: pointer.x, y: pointer.y, source: "last_observed_contact_point" },
        selectionReasons: [...reasons].sort(), exactPixelEqualityExpected: false,
        explanation: frameContact
          ? "Original native display frame while an observed emulator-skin contact was held. Coordinates remain relative to the native display and may lie outside it. No hardware-button identity, display-touch mapping or guest-delivery confirmation is inferred."
          : "Original native frame while the observed display contact was held. Compare the pressed shape and response to pointer movement before releasing; gesture labels do not specify the visual behavior. Pointer coordinates are the last host observation, without interpolation or a guest-delivery claim." });
    }
    const times = [start, ...ordered.map((candidate) => candidate.frame.videoTimeMs), end];
    return { contactIndex, contactScope, startVideoTimeMs: start, endVideoTimeMs: end, sourceFramesDuringContact: interior.length,
      candidateCheckpoints: available.length, selectedCheckpoints: ordered.length, truncated: available.length > ordered.length,
      maxGapMs: round(Math.max(...times.slice(1).map((time, index) => time - times[index]!))) };
  });
  return { checkpoints, coverage: { targetIntervalMs: HELD_CHECKPOINT_INTERVAL_MS, maxCheckpointsPerContact: MAX_HELD_CHECKPOINTS_PER_CONTACT,
    contacts, totalCheckpoints: checkpoints.length } };
}

/** Continuing native motion is sampled without claiming that release caused it. */
function postReleaseCheckpoints(event: NavigationEvent, frames: NavigationFrame[], nextStart: number | null | undefined) {
  const checkpoints: Row[] = [];
  const end = event.endVideoTimeMs;
  const eligible = observedContacts(event).length > 0 && end !== null && Number.isFinite(end);
  const observationEnd = eligible ? Math.min(frames.at(-1)?.videoTimeMs ?? end, end + POST_RELEASE_WINDOW_MS, nextStart ?? Infinity) : null;
  const interior = eligible && observationEnd !== null && observationEnd > end
    ? frames.filter((frame) => frame.videoTimeMs > end && frame.videoTimeMs < observationEnd) : [];
  const candidates = new Map<number, { frame: NavigationFrame; reasons: Set<string>; priority: number }>();
  const add = (frame: NavigationFrame | undefined, reason: string, priority: number) => {
    if (!frame) return;
    const previous = candidates.get(frame.frameIndex);
    if (previous) { previous.reasons.add(reason); previous.priority = Math.min(previous.priority, priority); }
    else candidates.set(frame.frameIndex, { frame, reasons: new Set([reason]), priority });
  };
  const at = (time: number, reason: string) => add(afterFrame(interior, time), reason, 2);
  add(interior[0], "release_observed", 0);
  add(interior.at(-1), "observation_window_end", 0);
  if (end !== null) {
    for (let offset = POST_RELEASE_INTERVAL_MS; offset < 750; offset += POST_RELEASE_INTERVAL_MS) at(end + offset, "periodic_after_release");
    for (const offset of [750, 900, 1200, 1600, 2200, 3000]) at(end + offset, "late_after_release");
  }
  let previousHash = end === null ? undefined : beforeFrame(frames, end)?.pixelSha256;
  let changeStart: NavigationFrame | undefined, lastChange: NavigationFrame | undefined;
  const flushChange = () => {
    if (changeStart) { add(changeStart, "pixel_change_started", 1); add(lastChange, "pixel_change_ended", 1); }
    changeStart = undefined; lastChange = undefined;
  };
  for (const frame of interior) {
    const changed = Boolean(previousHash && frame.pixelSha256 && previousHash !== frame.pixelSha256);
    if (changed) { changeStart ??= frame; lastChange = frame; }
    else if (lastChange && frame.videoTimeMs - lastChange.videoTimeMs >= HELD_VISUAL_QUIET_MS) flushChange();
    previousHash = frame.pixelSha256;
  }
  flushChange();
  const available = [...candidates.values()].sort((a, b) => a.frame.videoTimeMs - b.frame.videoTimeMs || a.frame.frameIndex - b.frame.frameIndex);
  const selected = new Set(available.filter((candidate) => candidate.priority === 0));
  for (const priority of [1, 2]) {
    const remaining = available.filter((candidate) => candidate.priority === priority);
    while (selected.size < MAX_POST_RELEASE_CHECKPOINTS && remaining.length) {
      let bestIndex = 0, bestDistance = -1;
      for (let index = 0; index < remaining.length; index++) {
        const time = remaining[index]!.frame.videoTimeMs;
        const gap = Math.min(time - end!, observationEnd! - time, ...[...selected].map((candidate) => Math.abs(time - candidate.frame.videoTimeMs)));
        if (gap > bestDistance) { bestDistance = gap; bestIndex = index; }
      }
      selected.add(remaining.splice(bestIndex, 1)[0]!);
    }
  }
  const ordered = [...selected].sort((a, b) => a.frame.videoTimeMs - b.frame.videoTimeMs || a.frame.frameIndex - b.frame.frameIndex);
  for (const { frame, reasons } of ordered) checkpoints.push({ source: "native_capture", stage: "after_release", ...frameReference(frame),
    releaseVideoTimeMs: end, releaseOffsetMs: round(frame.videoTimeMs - end!), observationEndVideoTimeMs: observationEnd,
    selectionReasons: [...reasons].sort(), exactPixelEqualityExpected: false,
    explanation: "Original native frame after the complete observed contact ended and before the next input or bounded observation-window end. Compare continuing motion and recovery; live tiles and unrelated content may also change. This is not an inferred animation-completion time or guest input acknowledgement." });
  const times = end !== null && observationEnd !== null && observationEnd > end ? [end, ...ordered.map((candidate) => candidate.frame.videoTimeMs), observationEnd] : [];
  return { checkpoints, coverage: { targetIntervalMs: POST_RELEASE_INTERVAL_MS, maxCheckpoints: MAX_POST_RELEASE_CHECKPOINTS,
    observationEndVideoTimeMs: observationEnd, sourceFrames: interior.length, candidateCheckpoints: available.length,
    selectedCheckpoints: ordered.length, maxGapMs: times.length ? round(Math.max(...times.slice(1).map((time, index) => time - times[index]!))) : null,
    truncated: available.length > ordered.length } };
}

function beforePoint(points: Point[], time: number): Point {
  let low = 0, high = points.length;
  while (low < high) { const mid = (low + high) >>> 1; if (points[mid]!.videoTimeMs! <= time) low = mid + 1; else high = mid; }
  return points[Math.max(0, low - 1)]!;
}

export function analyzeNavigation(input: NavigationInput) {
  const frames = framesFrom(input.frames), rows = packets(input.events);
  const events = combineDoubleTaps([...scriptedEvents(input.manifest, rows), ...manualEvents(input.manifest, rows)]
    .sort((a, b) => (a.startVideoTimeMs ?? Infinity) - (b.startVideoTimeMs ?? Infinity) || a.id.localeCompare(b.id)));
  const states = screenStates(input, frames);
  const warnings: string[] = [];
  if (events.some((event) => event.startVideoTimeMs === null)) warnings.push("Some input events lack a verified input/video clock alignment; their times were left unknown.");
  if (events.some((event) => event.complete === false)) warnings.push("Incomplete or failed input gestures are retained as evidence and are not emitted as successful replay steps.");
  if (!states.length) warnings.push("No visual screen observations or user page annotations were available; app/page identity remains unknown.");
  const rawManualObservations = rows.filter((row) => row.event === "mouse").length;
  const wholeVideoChanges = frames.filter((frame, index) => index > 0 && frame.pixelSha256 && frames[index - 1]!.pixelSha256 && frame.pixelSha256 !== frames[index - 1]!.pixelSha256).length;
  const manualObservationExpected = input.manifest.mode === "manual";
  if (manualObservationExpected && rawManualObservations === 0 && wholeVideoChanges > 0) warnings.push("No manual mouse observations were recorded although visible pixels changed. Do not treat the navigation event list as complete; inspect the video and input-hook health.");
  const endOfVideo = frames.at(-1)?.videoTimeMs ?? 0;
  const steps = events.map((event, index) => {
    const start = event.startVideoTimeMs, end = event.endVideoTimeMs;
    const nextStart = events[index + 1]?.startVideoTimeMs;
    const windowEnd = end === null ? null : Math.min(endOfVideo, end + 750, nextStart ?? Infinity);
    const pre = start === null ? undefined : beforeFrame(frames, start), post = windowEnd === null ? undefined : beforeFrame(frames, windowEnd);
    const release = end === null ? undefined : afterFrame(frames, end);
    const windowFrames = start === null || windowEnd === null ? [] : frames.filter((frame) => frame.videoTimeMs >= start && frame.videoTimeMs <= windowEnd);
    const changed = windowFrames.filter((frame, frameIndex) => frame.pixelSha256 && frame.pixelSha256 !== (frameIndex === 0 ? pre?.pixelSha256 : windowFrames[frameIndex - 1]?.pixelSha256));
    const lastChange = changed.at(-1);
    const held = heldContactCheckpoints(event, frames);
    const afterRelease = postReleaseCheckpoints(event, frames, nextStart);
    return { id: `step-${String(index + 1).padStart(4, "0")}`, eventId: event.id, input: event,
      beforeFrame: frameReference(pre), firstFrameAfterInput: frameReference(release), observationFrame: frameReference(post),
      beforeScreen: start === null ? { classification: unknownScreen() } : stateReference(states, start),
      afterScreen: windowEnd === null ? { classification: unknownScreen() } : stateReference(states, windowEnd),
      visiblePixelChanges: { windowEndMs: windowEnd, firstObservedChangeMs: changed[0]?.videoTimeMs ?? null, lastObservedChangeMs: lastChange?.videoTimeMs ?? null,
        changedSampleCount: changed.length, causalAttributionConfirmed: false,
        explanation: "Pixel changes can include live tiles, clocks, or unrelated content. This is an observation window, not a proven animation duration." },
      observedQuietIntervals: quietIntervals(windowFrames),
      heldContactCoverage: held.coverage,
      postReleaseCoverage: afterRelease.coverage,
      expectedCheckpoints: [{ stage: "before_input", frame: pre }, { stage: "first_frame_after_input", frame: release }, { stage: "post_input_observation", frame: post }]
        .filter((checkpoint) => checkpoint.frame).map<Row>((checkpoint) => ({ source: "native_capture", stage: checkpoint.stage, ...frameReference(checkpoint.frame),
          exactPixelEqualityExpected: false, explanation: "Expected visible evidence comes from this original native frame, without a manually authored behavior assertion. Account for dynamic content when comparing the webpage." }))
        .concat(held.checkpoints, afterRelease.checkpoints).sort((a, b) => Number(a.videoTimeMs) - Number(b.videoTimeMs)) };
  });
  const kindCounts: Record<string, number> = {};
  for (const event of events) kindCounts[event.kind] = (kindCounts[event.kind] ?? 0) + 1;
  const summary = { inputEvents: events.length, eventKinds: kindCounts, screenObservations: states.length,
    userAnnotations: states.filter((row) => row.source === "user_annotation").length,
    heuristicScreenLabels: states.filter((row) => record(row.classification).source === "visual_heuristic").length,
    unknownScreenLabels: states.filter((row) => record(row.classification).source === "unknown").length,
    replayableSteps: events.filter((event) => record(event.replay).supported === true).length,
    browserReplayableSteps: events.filter((event) => record(event.browserReplay).supported === true).length,
    incompleteEvents: events.filter((event) => event.complete === false).length, visiblePixelChangeSamples: wholeVideoChanges,
    duringContactCheckpoints: steps.reduce((count, step) => count + step.heldContactCoverage.totalCheckpoints, 0),
    duringFrameContactCheckpoints: steps.reduce((count, step) => count + step.expectedCheckpoints.filter((checkpoint) => checkpoint.stage === "during_frame_contact").length, 0),
    postReleaseCheckpoints: steps.reduce((count, step) => count + step.postReleaseCoverage.selectedCheckpoints, 0),
    postReleaseWindowsWithLimitedCheckpointCoverage: steps.filter((step) => step.postReleaseCoverage.truncated).length,
    contactsWithLimitedCheckpointCoverage: steps.reduce((count, step) => count + step.heldContactCoverage.contacts.filter((contact) => contact.truncated).length, 0),
    guestForegroundAppObserved: false, guestInputProcessingAcknowledged: false };
  if (summary.contactsWithLimitedCheckpointCoverage > 0) warnings.push("Some held contacts exceed the checkpoint sample budget. Inspect heldContactCoverage and the full native video for behavior between selected frames.");
  if (summary.postReleaseWindowsWithLimitedCheckpointCoverage > 0) warnings.push("Some post-release windows exceed the checkpoint sample budget. Inspect postReleaseCoverage and the full native video for behavior between selected frames.");
  return { events, states, summary, warnings, scenario: { schemaVersion: 1, kind: "windows_phone_navigation_reference", recordingId: input.manifest.recordingId,
    label: input.manifest.label, nativeViewport: { width: input.manifest.capture?.width ?? null, height: input.manifest.capture?.height ?? null },
    clockAlignment: input.manifest.sourceClockAlignment, quality: input.manifest.quality ?? null,
    semantics: { currentAppPage: "Visual heuristics and user labels, each with evidence; unknown when unrecognized. No guest foreground-app API is claimed.",
      inputEvents: "Scripted SDK dispatches or scoped host mouse observations. Tap/swipe classifications use explicit host path thresholds and do not establish guest handling.",
      testAssertions: "Expected checkpoints are original native frames with timestamps and pixel hashes. Inspect during_contact/during_frame_contact checkpoints while replaying the full path with the button held, then after_release checkpoints for continuing motion. The recorder does not invent behavior assertions or claim that inferred app/page labels are verified guest state.",
      heldContactCheckpoints: "Bounded original-frame samples strictly between each observed down/up pair include periodic samples, path extrema/turns, and pixel-change boundaries. Display and emulator-skin scopes remain explicit; no hardware-button identity is inferred. Pointer state is the last observed location, without interpolation. Per-contact coverage reports sampling limits and maximum gaps; samples do not cover every visual state.",
      postReleaseCheckpoints: "Original frames strictly after a complete isolated contact and before the next input, video end or three-second observation bound. Early 50ms samples, late offsets and pixel-change boundaries describe observed continuing motion without establishing causal animation duration or completion." },
    inputCoverage: { manualObservationExpected, rawManualObservations, visiblePixelChangeSamples: wholeVideoChanges,
      completeObservedContacts: events.filter((event) => event.source === "host_observation" && event.complete === true && event.kind !== "wheel").length,
      manualGestureCoverage: manualObservationExpected && rawManualObservations === 0 ? "not_verified" : "host_observations_only",
      completeGuestInputLogClaimed: false },
    thresholds: { stationaryRadiusPx: 12, longPressMs: 500, swipeMinDisplacementPx: 24, swipeMaxDurationMs: 1500, swipeMinStraightness: 0.7,
      doubleTapMaxGapMs: 350, doubleTapRadiusPx: 18, stateLabelMaxAgeMs: 5000, postInputObservationWindowMs: 750,
      duringContactTargetIntervalMs: HELD_CHECKPOINT_INTERVAL_MS, maxDuringContactCheckpointsPerContact: MAX_HELD_CHECKPOINTS_PER_CONTACT,
      duringContactPixelChangeQuietMs: HELD_VISUAL_QUIET_MS,
      postReleaseTargetIntervalMs: POST_RELEASE_INTERVAL_MS, postReleaseObservationWindowMs: POST_RELEASE_WINDOW_MS,
      maxPostReleaseCheckpoints: MAX_POST_RELEASE_CHECKPOINTS },
    artifacts: { masterVideo: input.manifest.artifacts.masterVideo ?? "capture.mkv", frames: input.manifest.artifacts.frameIndex ?? "frame-index.jsonl",
      rawInput: input.manifest.artifacts.events ?? "events.jsonl", screenTelemetry: input.manifest.artifacts.screenTelemetry ?? "screen-telemetry.jsonl" },
    steps, screenStates: states, summary, warnings } };
}

function inside(directory: string, relative: string) {
  const root = path.resolve(directory), resolved = path.resolve(root, relative), suffix = path.relative(root, resolved);
  if (!suffix || suffix === ".." || suffix.startsWith(".." + path.sep) || path.isAbsolute(suffix)) throw new Error("Navigation artifact path must stay inside its session directory.");
  return resolved;
}
async function readRows(filename: string): Promise<Row[]> {
  try {
    if ((await stat(filename)).size > 128 * 1024 * 1024) throw new Error("Navigation journal exceeds its analysis size limit.");
    return (await readFile(filename, "utf8")).split(/\r?\n/).filter((line) => line.trim()).map((line) => {
      const value: unknown = JSON.parse(line); if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a JSON object in the navigation journal.");
      return value as Row;
    });
  } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
}

/** Run after frame indexing and optional OCR; the supervisor remains responsible for publishing the final manifest. */
export async function buildNavigationArtifacts(sessionDir: string, manifest: RecordingManifest, options: { screens?: Row[]; annotations?: Row[] } = {}) {
  const [events, frames, annotations, screens] = await Promise.all([
    readRows(inside(sessionDir, manifest.artifacts.events ?? "events.jsonl")),
    readRows(inside(sessionDir, manifest.artifacts.frameIndex ?? "frame-index.jsonl")),
    options.annotations ?? readRows(inside(sessionDir, manifest.artifacts.annotations ?? "annotations.jsonl")),
    options.screens ?? readRows(inside(sessionDir, manifest.artifacts.screenTelemetry ?? "screen-telemetry.jsonl")),
  ]);
  const result = analyzeNavigation({ manifest, events, frames, annotations, screens });
  const writeLines = (name: string, rows: unknown[]) => writeFile(inside(sessionDir, name), rows.map((row) => JSON.stringify(row)).join("\n") + (rows.length ? "\n" : ""));
  await Promise.all([
    writeLines("navigation-events.jsonl", result.events), writeLines("screen-states.jsonl", result.states),
    writeFile(inside(sessionDir, "scenario.json"), JSON.stringify(result.scenario, null, 2) + "\n"),
  ]);
  return { artifacts: { navigationEvents: "navigation-events.jsonl", screenStates: "screen-states.jsonl", scenario: "scenario.json" }, summary: result.summary, warnings: result.warnings };
}
