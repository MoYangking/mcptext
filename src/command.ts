import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import process from "node:process";
import { TextDecoder } from "node:util";
import iconv from "iconv-lite";

export const shellNames = ["auto", "cmd", "powershell", "pwsh", "sh", "bash"] as const;

export type ShellName = (typeof shellNames)[number];

export interface ExecuteCommandOptions {
  command: string;
  shell?: ShellName;
  cwd?: string;
  env?: Record<string, string>;
  inheritEnv?: boolean;
  stdin?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  outputEncoding?: string;
  signal?: AbortSignal;
}

export interface ExecuteBase64CommandOptions extends Omit<ExecuteCommandOptions, "command"> {
  commandBase64: string;
}

export interface ExecuteCommandResult {
  success: boolean;
  command: string;
  shell: Exclude<ShellName, "auto">;
  executable: string;
  cwd: string;
  exitCode: number | null;
  exitSignal: string | null;
  timedOut: boolean;
  cancelled: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  spawnError: string | null;
}

interface ResolvedShell {
  name: Exclude<ShellName, "auto">;
  executable: string;
  args: string[];
  windowsVerbatimArguments?: boolean;
}

interface OutputCollector {
  chunks: Buffer[];
  bytes: number;
  truncated: boolean;
}

const DEFAULT_TIMEOUT_MS = readNonNegativeInteger("MCP_COMMAND_TIMEOUT_MS", 120_000);
const DEFAULT_MAX_OUTPUT_BYTES = readNonNegativeInteger("MCP_COMMAND_MAX_OUTPUT_BYTES", 10 * 1024 * 1024);
const DEFAULT_ENCODING = process.env.MCP_COMMAND_ENCODING || "utf8";

function readNonNegativeInteger(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }

  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function resolveShell(shell: ShellName, command: string): ResolvedShell {
  const selected = shell === "auto" ? (process.platform === "win32" ? "cmd" : "sh") : shell;

  switch (selected) {
    case "cmd":
      return {
        name: "cmd",
        executable: process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : "cmd",
        args: ["/d", "/s", "/c", process.platform === "win32" ? `"${command}"` : command],
        windowsVerbatimArguments: process.platform === "win32",
      };
    case "powershell":
      return {
        name: "powershell",
        executable: process.platform === "win32" ? "powershell.exe" : "powershell",
        args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
      };
    case "pwsh":
      return {
        name: "pwsh",
        executable: "pwsh",
        args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command],
      };
    case "bash":
      return { name: "bash", executable: "bash", args: ["-c", command] };
    case "sh":
      return { name: "sh", executable: process.platform === "win32" ? "sh" : "/bin/sh", args: ["-c", command] };
  }
}

function appendOutput(collector: OutputCollector, chunk: Buffer, limit: number): void {
  if (limit === 0) {
    collector.chunks.push(chunk);
    collector.bytes += chunk.length;
    return;
  }

  const remaining = limit - collector.bytes;
  if (remaining <= 0) {
    collector.truncated = true;
    return;
  }

  if (chunk.length <= remaining) {
    collector.chunks.push(chunk);
    collector.bytes += chunk.length;
    return;
  }

  collector.chunks.push(chunk.subarray(0, remaining));
  collector.bytes += remaining;
  collector.truncated = true;
}

function terminateProcessTree(child: ChildProcessWithoutNullStreams): void {
  if (!child.pid || child.killed) {
    return;
  }

  if (process.platform === "win32") {
    const killer = spawn("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore",
      windowsHide: true,
    });
    killer.on("error", () => child.kill());
    return;
  }

  try {
    process.kill(-child.pid, "SIGTERM");
    const forceKillTimer = setTimeout(() => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // The process group has already exited.
      }
    }, 2_000);
    forceKillTimer.unref();
  } catch {
    child.kill("SIGTERM");
  }
}

function decodeOutput(collector: OutputCollector, encoding: string): string {
  return iconv.decode(Buffer.concat(collector.chunks), encoding);
}

export function decodeBase64Command(commandBase64: string): string {
  if (
    commandBase64.length === 0 ||
    commandBase64.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(commandBase64)
  ) {
    throw new Error("commandBase64 must be canonical standard Base64 without whitespace");
  }

  const commandBytes = Buffer.from(commandBase64, "base64");
  if (commandBytes.toString("base64") !== commandBase64) {
    throw new Error("commandBase64 must be canonical standard Base64 without whitespace");
  }

  let command: string;
  try {
    command = new TextDecoder("utf-8", { fatal: true }).decode(commandBytes);
  } catch {
    throw new Error("commandBase64 must decode to valid UTF-8 text");
  }

  if (command.trim().length === 0) {
    throw new Error("Decoded command must not be empty");
  }
  if (command.includes("\0")) {
    throw new Error("Decoded command must not contain null bytes");
  }

  return command;
}

export async function executeBase64Command(options: ExecuteBase64CommandOptions): Promise<ExecuteCommandResult> {
  const { commandBase64, ...executeOptions } = options;
  return await executeCommand({
    ...executeOptions,
    command: decodeBase64Command(commandBase64),
  });
}

export async function executeCommand(options: ExecuteCommandOptions): Promise<ExecuteCommandResult> {
  const shell = resolveShell(options.shell ?? "auto", options.command);
  const cwd = options.cwd || process.cwd();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const outputEncoding = options.outputEncoding || DEFAULT_ENCODING;

  if (!iconv.encodingExists(outputEncoding)) {
    throw new Error(`Unsupported output encoding: ${outputEncoding}`);
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0) {
    throw new Error("timeoutMs must be a non-negative safe integer");
  }
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 0) {
    throw new Error("maxOutputBytes must be a non-negative safe integer");
  }

  const startedAt = Date.now();
  const stdout: OutputCollector = { chunks: [], bytes: 0, truncated: false };
  const stderr: OutputCollector = { chunks: [], bytes: 0, truncated: false };

  if (options.signal?.aborted) {
    return {
      success: false,
      command: options.command,
      shell: shell.name,
      executable: shell.executable,
      cwd,
      exitCode: null,
      exitSignal: null,
      timedOut: false,
      cancelled: true,
      durationMs: 0,
      stdout: "",
      stderr: "Command was cancelled before it started.",
      stdoutTruncated: false,
      stderrTruncated: false,
      spawnError: null,
    };
  }

  return await new Promise<ExecuteCommandResult>((resolve) => {
    let timedOut = false;
    let cancelled = false;
    let spawnError: string | null = null;
    let settled = false;

    const child = spawn(shell.executable, shell.args, {
      cwd,
      env: options.inheritEnv === false ? options.env : { ...process.env, ...options.env },
      detached: process.platform !== "win32",
      windowsHide: true,
      windowsVerbatimArguments: shell.windowsVerbatimArguments,
      stdio: ["pipe", "pipe", "pipe"],
    });

    child.stdout.on("data", (chunk: Buffer) => appendOutput(stdout, chunk, maxOutputBytes));
    child.stderr.on("data", (chunk: Buffer) => appendOutput(stderr, chunk, maxOutputBytes));

    child.stdin.on("error", () => {
      // The process may exit before stdin is written.
    });
    child.stdin.end(options.stdin);

    const timeout = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          terminateProcessTree(child);
        }, timeoutMs)
      : undefined;
    timeout?.unref();

    const onAbort = () => {
      cancelled = true;
      terminateProcessTree(child);
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", (error) => {
      spawnError = error.message;
      appendOutput(stderr, Buffer.from(error.message, "utf8"), maxOutputBytes);
    });

    child.on("close", (exitCode, exitSignal) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timeout) {
        clearTimeout(timeout);
      }
      options.signal?.removeEventListener("abort", onAbort);

      const result: ExecuteCommandResult = {
        success: spawnError === null && !timedOut && !cancelled && exitCode === 0,
        command: options.command,
        shell: shell.name,
        executable: shell.executable,
        cwd,
        exitCode,
        exitSignal,
        timedOut,
        cancelled,
        durationMs: Date.now() - startedAt,
        stdout: decodeOutput(stdout, outputEncoding),
        stderr: decodeOutput(stderr, outputEncoding),
        stdoutTruncated: stdout.truncated,
        stderrTruncated: stderr.truncated,
        spawnError,
      };

      resolve(result);
    });
  });
}
