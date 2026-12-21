import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { config } from "./config.js";
import { RconClient } from "./rcon.js";
import { BridgeClient } from "./bridgeClient.js";
import { CdpClient } from "./cdpClient.js";
import { registerAllTools } from "./tools/index.js";
import { SERVER_VERSION } from "./version.js";

export const SERVER_NAME = "fivem-ai-mcp";
/** Lights the in-game "agent is working" frame for every tool call, whichever tool it is. */
function showActivity(server: McpServer, cdp: CdpClient) {
  const tool = server.tool.bind(server) as (...a: any[]) => any;
  (server as any).tool = (...args: any[]) => {
    const run = args.pop();
    return tool(...args, (...a: any[]) => cdp.screen.during(() => run(...a)));
  };
}


export function createFivemMcpServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const rcon = new RconClient({ host: config.fxServer.host, port: config.fxServer.port, password: config.fxServer.rconPassword });
  const cdp = new CdpClient();
  showActivity(server, cdp);
  registerAllTools(server, rcon, new BridgeClient(), cdp);
  return server;
}
