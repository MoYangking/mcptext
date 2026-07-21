import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import process from "node:process";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

async function waitForHealth(url: string, child: ChildProcess, getLogs: () => string): Promise<void> {
  const deadline = Date.now() + 8_000;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`HTTP MCP server exited early with code ${child.exitCode}: ${getLogs()}`);
    }

    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // Server is still starting.
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error(`Timed out waiting for HTTP MCP server: ${getLogs()}`);
}

test("serves execute_command over Streamable HTTP", async () => {
  const port = 31_000 + (process.pid % 1_000);
  let logs = "";
  const environment = { ...process.env, PORT: String(port) };
  delete environment.MCP_TRANSPORT;
  delete environment.MCP_HOST;
  delete environment.MCP_PORT;
  delete environment.HOST;
  const child = spawn(process.execPath, [path.resolve("dist/index.js"), "--http"], {
    env: environment,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout?.on("data", (chunk: Buffer) => (logs += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => (logs += chunk.toString()));

  const client = new Client({ name: "command-http-test", version: "1.0.0" });

  try {
    await waitForHealth(`http://127.0.0.1:${port}/health`, child, () => logs);
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`));
    await client.connect(transport);

    const result = await client.callTool({
      name: "execute_command",
      arguments: { command: "echo http-ok" },
    });

    assert.equal(result.isError, false);
    assert.match((result.structuredContent as { stdout: string }).stdout, /http-ok/);
  } finally {
    await client.close().catch(() => undefined);
    child.kill();
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null) {
        resolve();
        return;
      }
      child.once("close", () => resolve());
      setTimeout(resolve, 2_000).unref();
    });
  }
});
