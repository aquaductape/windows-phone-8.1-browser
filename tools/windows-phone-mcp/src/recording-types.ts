export type RecordingState = "starting" | "recording" | "stopping" | "finalizing" | "completed" | "failed" | "interrupted";

export interface RecordingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RecordingTarget {
  pid: number;
  mainHwnd: string;
  displayHwnd?: string;
  mainBounds: RecordingRect;
  displayBounds: RecordingRect;
  nativeWidth: number;
  nativeHeight: number;
  orientation: string;
  zoom?: number;
  [key: string]: unknown;
}

export interface RecordingClock {
  qpcFrequency: string;
  qpcNowTicks?: string;
  originQpcTicks?: string;
  utcNow?: string;
  [key: string]: unknown;
}

export interface SourceFrameRecord {
  frameIndex: number;
  pts: string;
  ptsTimeSeconds: string;
  timeBase: string;
  width: number;
  height: number;
  observedAtUtc: string;
  [key: string]: unknown;
}

export interface RecordingCapture {
  backend: "ffmpeg-gfxcapture" | string;
  ffmpegPath: string;
  ffmpegVersion?: string;
  args: string[];
  target: RecordingTarget;
  roi: { left: number; top: number; right: number; bottom: number };
  width: number;
  height: number;
  codec: "ffv1";
  pixelFormat: "bgra";
  requestedMaxFps: number;
  sourceTimeBase: string;
  encoderTimeBase: string;
  fpsMode: "passthrough";
  cursorIncluded: false;
  [key: string]: unknown;
}

export interface RecordingManifest {
  schemaVersion: 1;
  recordingId: string;
  label: string;
  vmName: string;
  mode: "manual" | "scripted";
  state: RecordingState;
  createdUtc: string;
  startedUtc?: string;
  endedUtc?: string;
  durationLimitMs: number;
  artifacts: Record<string, string>;
  capture?: RecordingCapture;
  inputClock?: RecordingClock;
  sourceClockAlignment: {
    method: string;
    videoPtsOrigin: string;
    absoluteFirstFrameQpc: string | null;
    explanation: string;
    [key: string]: unknown;
  };
  progress: {
    capturedFrames: number;
    lastSourcePts: string | null;
    sourceTimeBase: string;
    elapsedHostMs: number;
    dispatchedActions: number;
    observedManualEvents: number;
    [key: string]: unknown;
  };
  quality?: Record<string, unknown>;
  warnings: string[];
  error?: { code: string; message: string };
  [key: string]: unknown;
}

export interface RecordingAnalysisResult {
  artifacts?: Record<string, string>;
  quality?: Record<string, unknown>;
  warnings?: string[];
  sourceClockAlignment?: RecordingManifest["sourceClockAlignment"];
}

export type RecordingAction =
  | { type: "tap"; x: number; y: number; hold_ms?: number }
  | { type: "swipe"; from_x: number; from_y: number; to_x: number; to_y: number; duration_ms?: number; steps?: number }
  | { type: "touch_path"; points: { x: number; y: number; at_ms: number }[] }
  | { type: "button"; button: string }
  | { type: "text"; text: string }
  | { type: "key"; keys: string[] };

export interface ScheduledRecordingAction {
  at_ms: number;
  action: RecordingAction;
}

export interface RecordingStartOptions {
  vmName: string;
  label: string;
  maxDurationMs: number;
  maxFps: number;
  manualGestures: boolean;
}

export interface RecordingSequenceOptions extends RecordingStartOptions {
  preRollMs: number;
  postRollMs: number;
  actions: ScheduledRecordingAction[];
}
