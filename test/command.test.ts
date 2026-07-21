import assert from "node:assert/strict";
import test from "node:test";
import { decodeBase64Command, executeBase64Command, executeCommand } from "../src/command.js";

test("executes a command using the platform default shell", async () => {
  const result = await executeCommand({ command: "echo hello-mcp" });

  assert.equal(result.success, true);
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /hello-mcp/);
});

test("returns stderr and a non-zero exit code", async () => {
  const result = await executeCommand({
    command: 'node -e "process.stderr.write(\'expected-error\'); process.exit(7)"',
  });

  assert.equal(result.success, false);
  assert.equal(result.exitCode, 7);
  assert.match(result.stderr, /expected-error/);
});

test("terminates a command after its timeout", async () => {
  const result = await executeCommand({
    command: 'node -e "setTimeout(() => {}, 5000)"',
    timeoutMs: 100,
  });

  assert.equal(result.success, false);
  assert.equal(result.timedOut, true);
});

test("decodes UTF-8 commands from canonical Base64", () => {
  const command = "echo 你好，MCP";
  const commandBase64 = Buffer.from(command, "utf8").toString("base64");

  assert.equal(decodeBase64Command(commandBase64), command);
});

test("rejects malformed Base64 and invalid UTF-8 commands", () => {
  assert.throws(() => decodeBase64Command("not base64!"), /canonical standard Base64/);
  assert.throws(() => decodeBase64Command("/w=="), /valid UTF-8/);
});

test("executes a locally Base64-encoded command", async () => {
  const command = 'node -e "process.stdout.write(\'base64-ok\')"';
  const result = await executeBase64Command({
    commandBase64: Buffer.from(command, "utf8").toString("base64"),
  });

  assert.equal(result.success, true);
  assert.equal(result.command, command);
  assert.match(result.stdout, /base64-ok/);
});
