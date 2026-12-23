# Regression checks

Install dependencies with `npm ci` and Chromium with `npx playwright install chromium`. Run `npm run check` to test the app, build it, and check the compressed size of the emitted JavaScript and CSS. The current limits live in [check-size.mjs](../tools/check-size.mjs).

| Command | Coverage |
| --- | --- |
| `npm run test:unit` | Layout, motion, transition lifetimes, replay contracts and tooling |
| `npm run test:production` | After a build, verify the actual requests for apps and Settings screens, the rendered styles, and resuming Photos from Recents. |
| `npm run test:browser` | Chromium interactions in fresh browser contexts, including browser errors and Solid diagnostics |
| `npm run test:browser -- tests/browser/app-context.spec.js` | One browser spec |
| `npm run test:mcp` | The emulator connector, after installing its dependencies with `npm ci --prefix tools/windows-phone-mcp`. Live emulator tests are opt-in. |

Browser tests open a 480×853 page: the emulator's 480×800 display above the 53 px navigation bar. Emulator replays use an 884 px tall page, where the runner stretches the bar to 84 px so recorded Back and Start presses land on its buttons.

Each Playwright invocation starts and stops its own Vite server. The default uses port 5187 with failure screenshots and traces in `test-results/` and an HTML report in `playwright-report/`. Set a distinct `WINDOWS_PHONE_TEST_PORT` for each concurrent run to isolate servers and output directories. In PowerShell, use `npm.cmd` and `npx.cmd` if script execution is restricted.

## Download budgets

`npm run test:size` measures gzip separately for each shipped file, as downloaded. Existing routes include the shell and the deferred apps. These include the contact form and phone screens, the photo picker and camera, and the Calendar event editor. The startup and existing ceilings were raised on 2026-12-11 to the measured sizes plus a little headroom. The existing JavaScript ceiling was raised again on 2026-12-12 for the App list launch and return motion, the Alarms page transitions and the Calendar Month and event editor motion. Later that day the startup and existing JavaScript ceilings rose by 0.5 KiB for the status bar's Battery Status API hookup. On 2026-12-16 the startup JavaScript ceiling rose to 122 KiB and the existing one to 172.5 KiB for the shared on-screen keyboard used by the alarm name, the voicemail number, the Office find bar and the edited Office document. On 2026-12-22 the startup and existing CSS ceilings rose by 0.1 KiB for the App list's pinned letter, and the startup JavaScript ceiling rose to 125.5 KiB and the existing one to 176.5 KiB to fit the size the app had already reached. Later that day both JavaScript ceilings rose by another 0.5 KiB for the haptics of the Back, Start and Search buttons. The Settings allowance is for the measured Lock screen, tone picker and Photos/Search preferences. The OneNote allowance is for the deferred OneNote app, which the user chose to keep on 2026-12-11. The three route groups partition the whole build, and the all-routes ceiling is the sum of their budgets. Startup is also checked independently.

| Scope | JavaScript, KiB gzip | CSS, KiB gzip |
| --- | ---: | ---: |
| Cold Start | 127.5 | 21.9 |
| Existing routes and everything outside the named deferred routes | 178.5 | 35.9 |
| Three deferred Settings views combined | 6 | 2.5 |
| Deferred OneNote app | 2 | 1.5 |
| All routes combined | 186.5 | 39.9 |

The checker charges only the manifest entries for `ApplicationSettings.jsx`, `LockSettings.jsx`, `TonePicker.jsx`, and their exclusively shared `InlineSetting` control to the Settings allowance, and only the `OneNote.jsx` entry to the OneNote allowance. Startup files, assets shared with other apps, unrecognized chunks and files outside the manifest stay in the existing group. Non-code assets are counted in each group's other bytes; no group excludes them from the reported build size.

## Immutable development snapshots

Use a copied DEV source tree when other work may edit the app during a browser check:

```powershell
$env:WINDOWS_PHONE_TEST_PORT='5188'
$env:WINDOWS_PHONE_TEST_SNAPSHOT='1'
npm run test:browser
```

The source SHA-256 is printed and saved in
`test-results-dev-snapshots/<port>-<unique-id>/snapshot.json`. These copies are
outside Playwright's result directory, which it clears at startup. Test results
and HTML reports keep their normal per-port locations.

Only `src`, `public`, entry HTML, Vite config and package manifests are copied.
The helper checks the original before/after fingerprint against the copied tree
and retries a concurrent save before publishing the directory atomically.
Later original-source edits cannot hot reload the copy. DEV inspection URLs and
Solid diagnostics remain enabled. Each copy uses a junction to the existing
root dependencies. Its `.vite-cache/` contains generated Vite files and can
be regenerated after that server stops. Playwright owns and closes the helper/Vite process
tree on its strict port. Unset `WINDOWS_PHONE_TEST_SNAPSHOT` to use the live source
again.

## Recorded input and reference frames

The [geometry fixtures](fixtures/native-geometry.json) identify the source videos and frames for browser assertions. Keep expected values tied to measured source evidence. A complete capture requires observing the matching browser press and release for every supported contact. Review the images and timing to assess the behavior.

For a new recording, resolve its local folder through the recorder, read its handoff, and use its saved browser fixture or scenario with the replay helpers. Keep the recording ID and frame timestamps with new expectations. [Recorder documentation](../tools/windows-phone-mcp/RECORDING.md)
