import assert from "node:assert/strict";
import path from "node:path";
import process from "node:process";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("exposes and calls execute_command over MCP stdio", async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("dist/index.js")],
    env: { ...process.env, MCP_TRANSPORT: "stdio", PORT: "39999" } as Record<string, string>,
    stderr: "pipe",
  });
  const client = new Client({ name: "command-mcp-test", version: "1.0.0" });

  try {
    await client.connect(transport);
    const tools = await client.listTools();
    assert.ok(tools.tools.some((tool) => tool.name === "execute_command"));
    assert.ok(tools.tools.some((tool) => tool.name === "execute_base64_command"));

    const result = await client.callTool({
      name: "execute_command",
      arguments: { command: "echo integration-ok" },
    });

    assert.equal(result.isError, false);
    assert.equal((result.structuredContent as { success: boolean }).success, true);
    assert.match((result.structuredContent as { stdout: string }).stdout, /integration-ok/);

    const base64Command = 'node -e "process.stdout.write(\'mcp-base64-ok\')"';
    const base64Result = await client.callTool({
      name: "execute_base64_command",
      arguments: { commandBase64: Buffer.from(base64Command, "utf8").toString("base64") },
    });

    assert.equal(base64Result.isError, false);
    assert.equal((base64Result.structuredContent as { command: string }).command, base64Command);
    assert.match((base64Result.structuredContent as { stdout: string }).stdout, /mcp-base64-ok/);
  } finally {
    await client.close();
  }
});
