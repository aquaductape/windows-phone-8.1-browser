import { spawn } from "node:child_process";

export class BridgeError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
    this.details = details;
  }
}

export interface ProcessOutput {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}

export interface ProcessOptions {
  input?: string;
  timeoutMs: number;
  maxOutputBytes?: number;
  cwd?: string;
}

/** Run a fixed executable directly. Neither arguments nor stdin pass through a shell. */
export function runJsonProcess(
  command: string,
  args: readonly string[],
  options: ProcessOptions,
): Promise<ProcessOutput> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      windowsHide: true,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let outputBytes = 0;
    let settled = false;
    const limit = options.maxOutputBytes ?? 32 * 1024 * 1024;

    const finishError = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      reject(error);
    };
    const timer = setTimeout(() => {
      finishError(new BridgeError("BRIDGE_TIMEOUT", `The emulator bridge exceeded ${options.timeoutMs} ms.`));
    }, options.timeoutMs);

    const collect = (target: Buffer[], chunk: Buffer) => {
      outputBytes += chunk.byteLength;
      if (outputBytes > limit) {
        finishError(new BridgeError("BRIDGE_OUTPUT_LIMIT", "The emulator bridge exceeded its output limit."));
      } else {
        target.push(chunk);
      }
    };
    child.stdout.on("data", (chunk: Buffer) => collect(stdout, chunk));
    child.stderr.on("data", (chunk: Buffer) => collect(stderr, chunk));
    child.once("error", (error) => finishError(new BridgeError("BRIDGE_START_FAILED", error.message)));
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      // A bridge can reject a request and close stdin before the write completes.
      // Its exit status and JSON response remain the authoritative result.
      if (error.code !== "EPIPE") finishError(error);
    });
    child.once("close", (exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        exitCode,
      });
    });
    child.stdin.end(options.input ?? "");
  });
}
