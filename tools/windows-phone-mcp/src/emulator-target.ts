import { open } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { DEFAULT_VM_NAME } from "./bridge.js";

export const LOCAL_EMULATOR_CONFIG_PATH = fileURLToPath(new URL("../local-emulator.json", import.meta.url));

function validName(value: unknown, source: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 128 || /[\x00-\x1f\x7f]/.test(value))
    throw new Error(`${source} must contain a nonempty VM name of at most 128 characters.`);
  return value;
}

/** Resolve one fixed target for each new process; never guess from running emulators. */
export async function resolveVmName(options: {
  env?: NodeJS.ProcessEnv;
  configPath?: string;
} = {}): Promise<string> {
  const env = options.env ?? process.env;
  if (env.WINDOWS_PHONE_VM_NAME !== undefined) return validName(env.WINDOWS_PHONE_VM_NAME, "WINDOWS_PHONE_VM_NAME");
  const filename = options.configPath ?? LOCAL_EMULATOR_CONFIG_PATH;
  let handle;
  try { handle = await open(filename, "r"); }
  catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return DEFAULT_VM_NAME;
    throw new Error(`Cannot read the local emulator target at ${filename}.`, { cause });
  }
  try {
    if (!(await handle.stat()).isFile()) throw new Error("The target configuration must be a regular file.");
    const buffer = Buffer.alloc(4097);
    let length = 0;
    while (length < buffer.length) {
      const read = (await handle.read(buffer, length, buffer.length - length, length)).bytesRead;
      if (!read) break;
      length += read;
    }
    if (length > 4096) throw new Error("The target configuration exceeds 4 KiB.");
    const config: unknown = JSON.parse(buffer.subarray(0, length).toString("utf8").replace(/^\uFEFF/, ""));
    if (!config || typeof config !== "object" || Array.isArray(config)
      || Object.keys(config).length !== 1 || !Object.hasOwn(config, "vmName"))
      throw new Error("The target configuration must contain only vmName.");
    return validName((config as { vmName: unknown }).vmName, "Local emulator vmName");
  } catch (cause) {
    throw new Error(`Invalid local emulator target at ${filename}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  } finally { await handle.close(); }
}
