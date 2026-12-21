import { spawnSync } from "node:child_process";
import path from "node:path";
import { PACKAGE_ROOT } from "./bridge.js";

const result = spawnSync(process.execPath, ["--test", path.join(PACKAGE_ROOT, "test", "live.test.mjs")], {
  cwd: PACKAGE_ROOT,
  env: { ...process.env, WINDOWS_PHONE_MCP_LIVE: "1" },
  stdio: "inherit",
  windowsHide: true,
});
if (result.error) process.stderr.write(`Live test could not start: ${result.error.message}\n`);
process.exitCode = result.status ?? 1;
