import assert from "node:assert/strict";
import test from "node:test";
import { executeCommand } from "../src/command.js";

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
