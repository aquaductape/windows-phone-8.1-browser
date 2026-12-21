# Repository instructions

The webpage lives in `src/` and `public/`. The emulator and recorder are a separate package in `tools/windows-phone-mcp/`. Use the [test guide](tests/README.md) for commands and the [recording guide](tools/windows-phone-mcp/RECORDING.md) for capture and handoff.

## Visual and interaction changes

1. **Establish the reference.** Resolve a supplied recording ID through the recorder or `emulator_recording_list`. Read the case handoff (`RECREATION.md` or `NAVIGATION.md` when present), scenario, manifest, and quality report. Step through the affected sequence in the original frames. OCR labels and contact sheets help locate a moment. The full-resolution pixels and input journal establish what was visible and when.
2. **Review the affected surface.** Before editing, identify the controls, neighboring elements, other uses of the changed component, and transient states that need checking. Reproduce the starting state in the actual browser, including scroll, theme, content viewport, zoom, and device pixel ratio. Capture the existing behavior. Fix clear related discrepancies you find within scope without waiting for the user to list them.
3. **Check small details at their actual size.** Inspect the whole screen for spacing, clipping, text, contrast, and every visible icon on the affected tile grid or command bar. Compare corresponding original-size crops as well. For a soft icon such as the Games controller, inspect the browser’s loaded asset, its intrinsic size and transparent padding, the glyph’s rendered device pixels, and any scaling, filters, masks or transforms. Recheck at the reference viewport and other affected scales.
4. **Check the gesture in motion.** Replay original coordinates and timing, including movement while held, release, and settling. Map against the phone’s content rectangle and preserve outside-display points. Inspect the applicable `during_contact`, `during_frame_contact`, and `after_release` checkpoints and any supplied target region. A Start tile can tilt while held. Calendar’s date button can flash blue around release. Inspect intervening original frames when checkpoints skip a change. Confirm browser input receipt and the timing of the compared captures.
5. **Verify the result.** Repeat the same browser capture after editing. Compare before, after, and source side by side. Add a targeted regression when existing coverage would pass with the defect present. Report what matched, any remaining difference or unobserved phase, and link the recording/frame and representative browser capture. A passing suite or a small full-screen pixel difference can miss a visibly wrong control.

Use original or authorized assets and keep designs visually distinct from proprietary interfaces unless reproduction is authorized. Keep recording frames and videos in reference or test tooling.

When asked to explore, drive the running WVGA emulator yourself. Use `emulator_status` and a native screenshot to locate controls, then `emulator_record_sequence` with a `touch_path` to hold a finger in place, move it and release. Probe an edge and an interior point, a quick pan and a pan after a stationary hold. Check neighboring enabled and disabled controls, nested labels, hardware Back and the screen reached on release. Use the recorded dispatch journal and native pixels to distinguish tilt, accent fill, ordinary scrolling and no response. Test real browser touch as well as mouse when pointer capture is involved.

Measure persistent screen details independently of the gesture. Compare full-size crops of the status tray, command icons and task-switcher close mark at rest and while pressed. Check light, dark and overlay contexts where the same glyph appears. Report the controls actually probed and any sampling limits, so another chat can tell which screens still need exploration.

For a walkthrough, take the same ordinary route on the emulator and in the browser: leave an app, go Back, and reopen its preview. Compare the preview to the screen just left (live tile frame, crop, scroll, and accent). Follow at least one unprompted branch and check the destination after Cancel or Back. A label such as “Tap the screen” is a hypothesis about the hit area; verify it by trying a blank part of the screen.

When a row opens a detail page, hold the same edge before opening it and again after Back, then try a neighbor. Compare the rendered label or border while held: a fired pointer event or a press attribute can coexist with a motionless row. After a drawer swipe, also try a fresh tap as soon as the native control accepts it.

## Development and cleanup

- Preserve concurrent work. For browser tests while another chat edits the app, use the test guide’s immutable development snapshot and a unique port.
- Match validation to the change. Run the relevant unit and browser tests for runtime work, and `npm run test:mcp` for recorder changes. Use `npm run check` for changes spanning the app. Documentation-only edits need working links and accurate commands.
- When removing code or assets, check dynamic routes and icon mappings, development inspection scenes, test helpers, and evidence generators for callers. Keep original recordings, independent fixtures, and cited evidence. Write transient reports and screenshots under ignored test-output paths.
