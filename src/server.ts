import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v4";
import { executeCommand, shellNames } from "./command.js";

const resultSchema = {
  success: z.boolean(),
  command: z.string(),
  shell: z.enum(["cmd", "powershell", "pwsh", "sh", "bash"]),
  executable: z.string(),
  cwd: z.string(),
  exitCode: z.number().int().nullable(),
  exitSignal: z.string().nullable(),
  timedOut: z.boolean(),
  cancelled: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  stdout: z.string(),
  stderr: z.string(),
  stdoutTruncated: z.boolean(),
  stderrTruncated: z.boolean(),
  spawnError: z.string().nullable(),
};

export function createCommandServer(): McpServer {
  const server = new McpServer({
    name: "universal-command-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "execute_command",
    {
      title: "Execute system command",
      description:
        "Execute an arbitrary command on the MCP server host. The command inherits the MCP process permissions. " +
        "On Windows, auto uses cmd.exe; on Linux/macOS, auto uses /bin/sh.",
      inputSchema: {
        command: z.string().min(1).describe("Complete shell command to execute"),
        shell: z.enum(shellNames).default("auto").describe("Shell used to execute the command"),
        cwd: z.string().optional().describe("Working directory; defaults to the MCP process working directory"),
        env: z.record(z.string(), z.string()).optional().describe("Environment variables added to the child process"),
        inheritEnv: z.boolean().default(true).describe("Whether to inherit the MCP process environment"),
        stdin: z.string().optional().describe("Text sent to the command standard input"),
        timeoutMs: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Timeout in milliseconds; 0 disables timeout; default is MCP_COMMAND_TIMEOUT_MS or 120000"),
        maxOutputBytes: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Maximum bytes retained for each output stream; 0 is unlimited; default is 10 MiB"),
        outputEncoding: z
          .string()
          .optional()
          .describe("Output character encoding, such as utf8, gbk, or utf16le"),
      },
      outputSchema: resultSchema,
    },
    async (input, extra) => {
      try {
        const result = await executeCommand({ ...input, signal: extra.signal });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: { ...result },
          isError: !result.success,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to execute command: ${message}` }],
          isError: true,
        };
      }
    },
  );

  return server;
}
