# Recording references for the Windows Phone recreation

This MCP supplies native animation evidence to the separate web recreation chat. The implementation remains independent of the webpage source. Both chats use the same artifact root, and each VM allows one recorder at a time.

## Connect

Build with `npm.cmd ci` and `npm.cmd run build:bridge` from this directory. Connect the built stdio server using your local Codex configuration, then reload the MCP connection in the recreation chat. A fresh checkout can use the example configuration in the [setup guide](README.md#connect-to-codex).

Use `emulator_status` and a fresh `emulator_screenshot` to establish the starting state before capture. The phone must be ready, Portrait, at native 1:1 zoom. Coordinates below are native guest pixels for the 480×800 phone. Do not move, resize, minimize, rotate, or close the emulator while recording.

## Focused navigation cases

Run `npm.cmd run record:navigation` and open the local URL printed by the helper. Click **Start recording**, wait for **Recording**, use the mouse to navigate, then click **Stop and save** after the animation settles. The maximum is three minutes per case, with a 4 GiB master-video limit. The case name is optional. No bug notes, expected-behavior text, or manually maintained page labels are required. The panel works independently of the current MCP connection; recordings remain discoverable by the recreation chat's `emulator_recording_list`.

If XDE is running as administrator, the manual observer must have matching privileges. Right-click [record-navigation-as-admin.cmd](record-navigation-as-admin.cmd), select **Run as administrator**, and approve the normal Windows prompt. Only the recording helper needs this; the Codex app and ordinary SDK input tools can stay unelevated. A manual privilege mismatch is rejected before video starts. The pointer-event counter must increase when navigating the phone; an allocated hook handle alone is not proof of event delivery. The recorder now saves aggregate observer health without storing unrelated pointer positions.

The recorder saves observations while you navigate. After capture stops, it selects original frames around gestures and at one-second intervals, runs local Windows OCR, proposes app/page labels conservatively, and creates `scenario.json`. The scenario contains observed input paths/timing and expected native-frame checkpoints for the other agent to compare against its webpage. It never treats an inferred page label as a verified test assertion.

Each complete press also adds held checkpoints strictly between its down and release: `during_contact` for display contacts, and `during_frame_contact` for observed emulator-skin contacts. These sample at a target 100 ms interval, with additional original frames at path extrema, direction changes, and pixel-change boundaries. Stationary holds get checks too; separate double-tap contacts never include the released gap. Each checkpoint records the last observed pointer position, held button, contact offset, original frame PTS and pixel hash. Skin coordinates remain relative to the display and may lie outside it; they never establish a hardware-button identity or enable a display-touch replay. Compare the pressed shape and response while replaying the complete held path, including tilt near tile edges. Before/after comparisons alone miss transient behavior, and swipe/drag labels are only path heuristics.

Selection is bounded to 64 frames per contact. `heldContactCoverage` reports the selected/candidate counts, limits and actual maximum gaps; the full native video remains available between checks. Replay reports retain separate images for every held checkpoint and report whether the browser input observer still saw the pointer held when sampled. Browser screenshot timing is asynchronous and remains a measured capture bracket rather than an exact render-time guarantee.

`after_release` checkpoints also sample continuing native motion after a complete isolated contact, strictly before the next input, video end, or three-second observation bound. The first 750 ms have target 50 ms samples; later offsets and original pixel-change boundaries cover longer transitions. These checks are bounded to 32 per step and expose the actual gaps and any truncation in `postReleaseCoverage`. They describe visible evidence, including recovery or inertial motion, without claiming that release caused every pixel change or that an animation finished. The existing before/release/750 ms observation endpoints remain available.

Each complete contact also has a `browserReplay` fixture with original native coordinates and time offsets. It preserves drags outside the phone; map points against the webpage phone's content rectangle and keep pointer capture. The separate `replay` field describes native SDK limits, which reject points outside the guest display. Do not clamp a reference path merely to satisfy those SDK limits.

To regenerate derived navigation artifacts after a tool upgrade, run `npm.cmd run analyze:navigation -- <recording-id>`. This verifies original evidence hashes before analysis and leaves the video/raw journals unchanged. The rebuilt dataset includes `NAVIGATION.md`. Reopen the recording helper after upgrading JavaScript code so later recordings use the new exporter.

Saving a long case can take a few minutes because the full master is decoded and checked losslessly before offline OCR. Capture elapsed time freezes when FFmpeg exits; finalization duration is reported separately. No-input manual cases cannot pass the complete navigation-reference check, even when their video is valid.

Every native video sample remains available in `capture.mkv` and `frame-index.jsonl`. Periodic OCR is an index, not a replacement for the full video. Frame references include native coordinates, source PTS and raw-pixel hashes. Use MCP frame/extract tools for any additional frame. Gesture replay hints preserve observed path/timing within the supported input limits; host mouse observations do not prove which guest touch packets were processed. Skin/frame interactions are retained as such rather than assigned an invented hardware-button identity. Physical keyboard input is not hooked.

`evidence-index.json` hashes the original master and raw journals. Derived files are `navigation-events.jsonl` (tap/hold/swipe/drag/double-tap/wheel and scripted actions), `screen-telemetry.jsonl` (OCR text/word boxes and exact frame IDs), `screen-states.jsonl` (app/page candidates with evidence), and `scenario.json` (automatic steps and expected checkpoints). The inspected public XDE API has no direct guest foreground-app/page getter; `ScreenText` is only the host boot/status overlay. Unknown screen labels therefore remain unknown.

## Find and hand off a saved case

Open **Saved recordings** in the navigation recorder. Its history is loaded from disk and remains available after restarting the helper. The section shows the full recording root folder (`reference-assets/emulator-recordings` in this repository); each case shows its recording ID and session folder. Wait for the new case to finish saving, then choose:

- **Copy agent prompt** to copy instructions for the recreation chat, including the ID, local session path and which evidence to compare. Paste this into the other chat; both chats can read the same local files.
- **Copy ID** to use the case with MCP recording tools.
- **Open folder** to open the session in Windows Explorer.
- The artifact links to inspect the scenario, manifest, quality report, handoff, frame overview or journals that exist for that case. **Download native video** downloads the original `capture.mkv`.

Use **Refresh saved recordings** to reload the list when another chat saves a case. Read the quality report before using a case as a reference; a saved video can still lack input events or fail timing checks.

Choose **Delete** to review repository references before removing a saved case. The dialog lists matching test, fixture, development-script and documentation references. Referenced cases, or cases whose reference scan is incomplete, require an acknowledgement. Confirming **Move to Recycle Bin** sends the entire recording folder to the Windows Recycle Bin; restore that folder there to recover it. Active recordings cannot be deleted. The recorder never falls back to permanent deletion if recycling is unavailable.

Some originals are development dependencies. The webpage and core tests use copied fixture data, while native comparisons, optional source round-trip checks and measurement/fixture regeneration use the original recording folders. Deleting a source can remove evidence or cause those checks to skip. The reference scan only covers this repository; it cannot discover use in other chats or external tools.

## Capture load and animation fidelity

Recording can affect animation when CPU, GPU, memory or disk resources are constrained. It does not intentionally reduce emulator speed. WGC sample rate alone does not prove the guest rendered at its normal speed. OCR, image analysis and scenario generation run only after capture stops. During capture, the persistent worker samples host CPU/memory and helper CPU counters once per second, without screenshots or guest input.

Read `quality.captureLoad`, `resources-aligned.jsonl`, original PTS gaps and compositor coverage. High host CPU or low available memory produces warnings. GPU load, disk latency and guest-internal render timing are unobserved; `guestAnimationUnaffected` remains `null`. Process CPU percentages are normalized across the worker runtime's logical processors; XDE CPU is the host UI process, not VM render time. A cadence gap is reported even if both independent capture streams observed the same gap. The timing/pixel verification flag does not imply that capture had no effect on the guest.

## Scripted run

Call `emulator_record_sequence` with this argument object:

```json
{
  "label": "start-to-app-list",
  "max_duration_ms": 10000,
  "max_fps": 144,
  "manual_gestures": false,
  "pre_roll_ms": 1200,
  "post_roll_ms": 1000,
  "actions": [
    {"at_ms": 0, "action": {"type": "button", "button": "Start"}},
    {"at_ms": 1000, "action": {"type": "swipe", "from_x": 420, "from_y": 450, "to_x": 60, "to_y": 450, "duration_ms": 400, "steps": 40}},
    {"at_ms": 2800, "action": {"type": "button", "button": "Start"}}
  ]
}
```

The call returns a `recordingId` after an actual captured frame and verified clock alignment. The plan then runs asynchronously. Poll `emulator_recording_status` with `{"recording_id":"<id>"}` until `completed` or `failed`. Each action offset is relative to the pre-roll; actual dispatch times and lateness are recorded. A slow pipe or late startup stays visible in the measurements instead of silently shifting the timeline.

For nonlinear finger motion, use `touch_path`:

```json
{"type":"touch_path","points":[
  {"x":240,"y":650,"at_ms":0},
  {"x":240,"y":630,"at_ms":60},
  {"x":240,"y":500,"at_ms":150},
  {"x":240,"y":250,"at_ms":250}
]}
```

Points form one contact: down at the first point, intermediate moves, and up at the last. Offsets must start at zero and strictly increase. Swipes generate evenly spaced points; the persistent worker dispatches each point without starting another process. Hardware buttons, literal text, and key chords are also supported typed actions.

## Manual gestures and mixed runs

Call `emulator_recording_start`:

```json
{"label":"manual-app-list-fling","max_duration_ms":30000,"max_fps":144,"manual_gestures":true}
```

Once it returns `recording`, use the mouse on the native phone. The observer records mouse events over this emulator and drags that begin there. No keyboard hook is installed; idle pointer movement over unrelated windows is excluded. Events carry physical desktop coordinates, frame/display coordinates, QPC timestamps, scope, button, and injected-event flags. These are host observations; touchscreens, pen, and direct guest touch delivery are not measured by this mouse hook.

You can add scripted input during a manual recording with `emulator_recording_action`:

```json
{"recording_id":"<id>","action":{"type":"swipe","from_x":240,"from_y":650,"to_x":240,"to_y":200,"duration_ms":500,"steps":40}}
```

Omit `at_ms` for immediate input. If supplied, it is relative to the first video frame, not relative to the action request. Release the mouse and let the animation or inertia finish before calling `emulator_recording_stop`; stopping ends the video promptly while contact cleanup can continue afterward. Poll status through `stopping`/`finalizing`. The duration limit also stops it automatically. Stop is independent of the action queue; cleanup attempts to release held contacts and keys. An interrupted or failed session retains its journals and failure manifest.

## Read the evidence

Call `emulator_recording_list` to find sessions from another chat or a restarted server. Each session contains:

| Artifact | Use |
| --- | --- |
| `manifest.json` | Atomic finalized state, capture geometry, environment, artifact paths and warnings. |
| `capture.mkv` | Native-size FFV1 BGRA master; lossless pixels, no frame-rate conversion. |
| `frames.jsonl` | Original pre-encoder source PTS and rational time base. |
| `clock-frames.jsonl` | Independent absolute WGC compositor timestamp observations. |
| `frame-index.jsonl` | Source/container timestamps, aligned compositor times, pixel SHA256 and repeats. |
| `events.jsonl` | Raw requested actions, dispatch brackets, manual mouse observations and cleanup. |
| `events-aligned.jsonl` | Host QPC event fields mapped onto the video timeline. |
| `quality.json` | Fidelity, clock join, source/encoder mapping, coverage, timing, input failures and file integrity. |
| `contact-sheet.png` | Frame-index/PTS overview for navigation. |
| `frames/*.png` | Original full-resolution selected frames. |
| `HANDOFF.md` | Session-specific measurement instructions and warnings. |

`emulator_recording_frame` takes `recording_id` and `frame_index`, returning an inline native PNG. `emulator_recording_extract` takes `recording_id` and `frame_indices` (1–120 indices), returning paths and hashes. Exports preserve decoded pixels without resizing or interpolation. Use the full-resolution PNGs for geometric measurements; the contact sheet is only an overview.

Read `quality.preciseReferenceChecksPassed`, the warnings, and input lateness before fitting an animation. Duration is the difference between original rational source PTS values. Do not compute it from frame count divided by requested FPS or the player's container timestamps. This machine's compositor is approximately 144 Hz; Windows 10 may ignore the requested update cap. Repeated pixel hashes can be valid static samples.

The clock observer and FFmpeg each capture the same window. A unique exact timestamp-sequence join establishes a shared host timeline. Quality checks compare independently observed samples inside the encoded interval and verify the encoder received the original source sequence. Source-to-decoded pixel checksums and per-frame SHA256 detect changed pixels; the master file SHA256 supports copy verification. These checks describe captured compositor samples. Guest-internal frame generation and guest input-processing acknowledgements remain unobserved.

Measure visible positions, clipping, opacity, easing, gesture response and settling time, then reproduce them with the minimal webpage's HTML/CSS/JavaScript. Reference captures belong in the analysis workflow; do not embed screenshot/video sequences as the recreated UI.

Long `tap` holds send stationary contact updates every 25 ms after 300 ms. The worker logs these updates and retains the requested release deadline.
