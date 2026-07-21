#!/usr/bin/env node

import process from "node:process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { createCommandServer } from "./server.js";

export { executeCommand } from "./command.js";
export type { ExecuteCommandOptions, ExecuteCommandResult, ShellName } from "./command.js";
export { createCommandServer } from "./server.js";

type TransportName = "stdio" | "http";

function getTransportName(): TransportName {
  if (process.argv.includes("--http")) {
    return "http";
  }
  if (process.argv.includes("--stdio")) {
    return "stdio";
  }

  const configured = (process.env.MCP_TRANSPORT || (process.env.PORT ? "http" : "stdio")).toLowerCase();
  if (configured !== "stdio" && configured !== "http") {
    throw new Error(`Unsupported MCP_TRANSPORT: ${configured}`);
  }
  return configured;
}

async function startStdio(): Promise<void> {
  const server = createCommandServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("universal-command-mcp is running over stdio");
}

async function startHttp(): Promise<void> {
  const host = process.env.MCP_HOST || process.env.HOST || "0.0.0.0";
  const rawPort = process.env.MCP_PORT || process.env.PORT || "3000";
  const port = Number(rawPort);
  const path = process.env.MCP_PATH || "/mcp";

  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid MCP_PORT/PORT: ${rawPort}`);
  }
  if (!path.startsWith("/")) {
    throw new Error("MCP_PATH must start with /");
  }

  const app = createMcpExpressApp({ host });

  app.get("/health", (_request: Request, response: Response) => {
    response.json({ status: "ok", name: "universal-command-mcp" });
  });

  app.post(path, async (request: Request, response: Response) => {
    const server = createCommandServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    response.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(request, response, request.body);
    } catch (error) {
      console.error("MCP HTTP request failed:", error);
      if (!response.headersSent) {
        response.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  const methodNotAllowed = (_request: Request, response: Response) => {
    response.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed" },
      id: null,
    });
  };
  app.get(path, methodNotAllowed);
  app.delete(path, methodNotAllowed);

  const httpServer = app.listen(port, host, () => {
    console.error(`universal-command-mcp is listening on http://${host}:${port}${path}`);
  });

  const shutdown = () => {
    httpServer.close(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

async function main(): Promise<void> {
  if (getTransportName() === "http") {
    await startHttp();
  } else {
    await startStdio();
  }
}

const modulePath = path.resolve(fileURLToPath(import.meta.url));
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const isEntryPoint = process.platform === "win32"
  ? modulePath.toLowerCase() === invokedPath.toLowerCase()
  : modulePath === invokedPath;
if (isEntryPoint) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
