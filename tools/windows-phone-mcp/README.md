# Windows Phone Emulator MCP

Local MCP tools for the installed Microsoft Windows Phone 8.1 emulator. A TypeScript stdio server calls an x86 .NET bridge that uses Microsoft's installed automation APIs. The package is independent of the web recreation in the repository root.

## Build

Requirements:

- Windows with the Windows Phone 8.1 SDK/emulator and Hyper-V already installed.
- Node.js 20 or newer and npm.
- The .NET Framework 4 compiler at `%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe`.

From this directory:

```powershell
npm.cmd ci
npm.cmd run build:bridge
npm.cmd test
npm.cmd run test:live
```

The build produces `dist/index.js` and `build/bridge/EmulatorBridge.exe`. Microsoft DLLs stay in their installed SDK directory; they are not redistributed. No PowerShell execution-policy change is needed.

The `.cmd` shims also work from PowerShell with Restricted execution policy. `npm.cmd start` starts the MCP stdio transport. It waits for an MCP client rather than presenting an interactive shell. Configure MCP clients with the direct `node` entrypoint below so npm's own banners do not enter the protocol stream.

## Connect to Codex

Project-local configuration belongs in `.codex/config.toml` and stays untracked because it contains machine-specific paths. Reload the project's MCP connection after building. The recreation chat must reload its tools or reconnect before the new recording tools appear. Shared recordings are discoverable across server instances with `emulator_recording_list`.

To register this checkout from the repository root in PowerShell, run

```powershell
$server = (Resolve-Path -LiteralPath '.\tools\windows-phone-mcp\dist\index.js').Path
codex.cmd mcp add windows-phone -- node "$server"
```

Alternatively, adapt the absolute paths in the example configuration. It allows 240 seconds for individual calls, including actions scheduled late in a three-minute recording and network-workaround cleanup. [Codex configuration example](examples/codex.toml)

For another MCP client, adapt [examples/mcp.json](examples/mcp.json). It uses the same local stdio process. See the [Codex MCP configuration guide](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) for the supported client configuration options.

Trusted process configuration is optional:

| Environment variable | Meaning |
| --- | --- |
| `WINDOWS_PHONE_XDE_DIR` | SDK/XDE installation directory; defaults to the installed 8.1 directory. |
| `WINDOWS_PHONE_VM_NAME` | Explicit default VM name; overrides the local target file. |
| `WINDOWS_PHONE_FFMPEG_PATH` | Absolute path to an existing FFmpeg build with `gfxcapture` and FFV1; this machine uses `D:\Program Files\ShareX\ffmpeg.exe`. |
| `WINDOWS_PHONE_RECORDING_DIR` | Absolute recording artifact root; defaults to this repository's `reference-assets/emulator-recordings`. |

Both the MCP process and navigation recorder read the ignored, machine-local `local-emulator.json` in this package when `WINDOWS_PHONE_VM_NAME` is unset. Its entire format is `{"vmName":"Exact Hyper-V VM name"}`. If neither setting exists, the legacy default remains `Windows Phone 8.1`; malformed or unreadable configuration stops startup instead of choosing another phone. This file selects a VM name and does not assert its observed memory, resolution, or readiness.

The MCP server and both administrator launchers use the same target selection. After changing profiles, restart the recorder and reload the MCP connection. Check your client configuration for an explicit `WINDOWS_PHONE_VM_NAME` override.

## Tools

| Tool | Purpose |
| --- | --- |
| `emulator_discover` | Find the SDK, emulator processes, and available emulator configuration. |
| `emulator_status` | Read VM, shell, Tools tab, and connection readiness. |
| `emulator_launch` | Start or attach to the native emulator. |
| `emulator_close` | Close the emulator and shut down its VM; can discard unsaved guest work. |
| `emulator_screenshot` | Return a PNG of the emulated display as MCP image content. |
| `emulator_tap` | Tap a point on the emulated display. |
| `emulator_swipe` | Send a complete swipe gesture. |
| `emulator_button` | Press a supported phone hardware button. |
| `emulator_text` | Type text into the guest's currently focused control. |
| `emulator_key` | Send guest key-down/up events, including bounded modifier combinations. |
| `emulator_accelerometer` | Set emulated accelerometer values. |
| `emulator_location` | Set emulated location data. |
| `emulator_orientation` | Change display orientation. |
| `emulator_tools_open` | Open the native Additional Tools panel after checking readiness and host adapter data. |
| `emulator_tools_select_tab` | Select an initialized Tools tab. |
| `emulator_recording_start` | Start a bounded capture with optional manual mouse gesture observation. |
| `emulator_record_sequence` | Record a repeatable sequence of timed taps, swipes, touch paths, buttons, text, or keys. |
| `emulator_recording_action` | Send an action through the active recorder and log every dispatch. |
| `emulator_recording_status` / `emulator_recording_stop` | Read progress or request stop independently of a pending gesture. |
| `emulator_recording_list` | Discover saved recordings across chats or server restarts. |
| `emulator_recording_frame` / `emulator_recording_extract` | Return an original native PNG or export selected frame indices. |

The MCP schemas describe exact arguments and limits. Tap/swipe currently require **Portrait** orientation and use native guest display pixels, not desktop coordinates or phone-frame positions. The default WVGA display is 480×800. Capture a fresh screenshot before choosing coordinates. A resized PNG reports `width`/`height` alongside `nativeWidth`/`nativeHeight`: convert a PNG point with `nativeX = imageX × nativeWidth / width` and the equivalent formula for Y. Text and input act on whatever is currently focused inside the guest.

Suggested workflow:

1. Call `emulator_discover`, then `emulator_status` for the chosen VM.
2. Launch the emulator if necessary and wait for its connection readiness.
3. Capture `emulator_screenshot`, then send a bounded tap, swipe, button, or text action.
4. Capture another screenshot to verify the result.

Use `emulator_text` for printable characters. `emulator_key` sends low-level guest key events, not text composition; shortcuts and navigation depend on the guest application. In live checks, Backspace edited the native App List search, while Ctrl+A and Left were ignored by that control. A `sent` result confirms delivery through the SDK pipe, not that a control acted on the event.

## Animation and gesture recording

For a focused navigation case, run `npm.cmd run record:navigation` and open the loopback URL it prints. Use the mouse to navigate the native phone for up to **three minutes**. The panel generates `scenario.json` from recorded gestures, original frame checkpoints, and OCR. Checkpoints cover the press, movement while held, release and subsequent motion when the recording contains those phases. The recreation chat can use these artifacts without manual bug notes or page labels.

The panel's **Saved recordings** section lists saved cases again after restarting the helper. It shows the recording root folder, each recording ID and session folder. Use **Copy agent prompt** to hand a case to the recreation chat, **Copy ID** for MCP calls, or **Open folder** to inspect its files. Available artifact links open the scenario, manifest, quality report, handoff and frame overview; **Download native video** saves the original `capture.mkv`. Wait for saving to finish before handing off a new case. **Delete** first checks repository references, then asks you to move the folder to the Windows Recycle Bin. Referenced cases require an acknowledgement because native comparisons and regeneration can depend on their originals.

Video and raw input/timestamp journals are the source of truth. `evidence-index.json` hashes the originals. Semantic labels and tap/swipe classifications are derived observations, with unknowns preserved. OCR and page analysis run after capture stops. `resources.jsonl` logs lightweight host CPU/memory counters during capture; pressure and cadence gaps are reported without claiming that guest animation was unaffected.

See [RECORDING.md](RECORDING.md) for the recreation-agent workflow and complete examples. Both scripted runs and manual mouse gestures share a native-resolution lossless recording pipeline. This requires Windows Graphics Capture, Windows 10 SDK `Windows.winmd` plus .NET WinRT facades, and an existing FFmpeg build with `gfxcapture`/FFV1. These prerequisites are installed on this machine. The separate clock helper builds on first recording use; a missing recording prerequisite does not disable basic emulator tools.

Recordings preserve original BGRA pixels, original source timestamps, and independently observed WGC timestamps. The analysis accepts an input/video clock origin only when a unique exact match covers every encoded sample. Each session includes decoded pixel hashes, encoder/source sequence checks, compositor coverage, actual input dispatch lateness, a contact sheet, full-resolution frame exports, and a handoff document.

These are precise observations of presented compositor samples. They cannot prove that every frame generated internally by the guest was presented or that a host input event was processed at that instant. Manual gestures are scoped mouse observations, not guest touch acknowledgements. Read `quality.json` before treating a session as a precise reference; `completed` means finalization succeeded, while `preciseReferenceChecksPassed` describes the measurement checks.

Recording requires Portrait orientation and a native 1:1 display. Keep the emulator window in place; moving, resizing, minimizing, rotating, or closing it aborts the session. Captures stop automatically within three minutes or at the master size limit of 4 GiB. The cursor and other desktop windows are excluded. While a VM is recording, ordinary mutations and screenshots are blocked; use `emulator_recording_action` so input stays in the trace. Status and stop remain responsive. Recording does not alter Tailscale or other network settings.

## Opening Additional Tools with Tailscale

The installed legacy XDE code assumes each IP-enabled host adapter has a MAC address. A Tailscale tunnel can return a missing MAC address, causing `ConvertWmiNetworkAdapterConfig` to throw and terminate XDE when the Tools Network panel initializes.

`emulator_tools_open` checks the host adapter data before opening that panel. Host-network changes require the explicit `manage_tailscale` option and administrator privileges. The workaround briefly stops the Tailscale **service**, opens Tools on a ready emulator, selects Accelerometer, then restores its previous service/backend state. Temporarily disabling only the adapter was insufficient on the development machine.

If the server returns `ADMIN_REQUIRED`, right-click the Tools launcher and select **Run as administrator**. It opens Tools for the configured VM and prints the bridge result. The launcher works with Restricted PowerShell execution policy, and the MCP client can stay unelevated. [Open Tools launcher](open-tools-as-admin.cmd)

The transaction verifies these five connections before opening Tools:

- Simple Commands
- Accelerometer
- SD card
- Location
- Notification Simulation

Shell readiness alone is insufficient: XDE silently ignores `LaunchXdeTools` while its Tools button is disabled. Success requires an initialized Tools tab and a verified Accelerometer selection before Tailscale is restored.

Keep the test/server process running until cleanup completes. The bridge also starts an independent restoration watchdog for the network transaction, so a killed worker does not rely solely on its own `finally` block. It restores the original connection intent; a previously disconnected Tailscale instance is not deliberately connected. A cleanup failure is returned explicitly rather than reported as success.

After reconnecting Tailscale, visiting the **Network** tab or its **Refresh** button can reproduce the legacy crash. Opening Tools through this MCP server is a workaround; it does not patch Microsoft binaries. `AutomationClient.Dispose()` disconnects the automation client; `Close()` shuts down the emulator, so ordinary tool calls use `Dispose()`.

## Verification

`npm test` checks schemas, MCP tool dispatch, errors, process handling, and image responses without changing a running emulator. `npm run test:live` exercises the built server through the MCP stdio transport against the installed emulator using read-only operations. Live tests require Windows and the SDK.

For capture fidelity or manual input, check the individual recording’s quality report, frame timeline, and input journal. Launch, shutdown, sensor changes, and privileged service restoration require separate live verification.

Input and sensor operations change guest state. Closing the emulator shuts down the VM. The Tailscale workaround changes host connectivity briefly and is opt-in. No tool accepts arbitrary shell commands or source code.

The server uses the official [MCP TypeScript SDK](https://ts.sdk.modelcontextprotocol.io/v2/get-started/packages). The native API integration is tied to the installed Windows Phone 8.1 SDK; another XDE version may require adapting the bridge.
