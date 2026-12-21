#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createFivemMcpServer, SERVER_NAME } from "./mcpServer.js";
import { SERVER_VERSION } from "./version.js";

// stdout is the MCP channel: log to stderr only.
await createFivemMcpServer().connect(new StdioServerTransport());
console.error(`[${SERVER_NAME} v${SERVER_VERSION}] ready on stdio`);
