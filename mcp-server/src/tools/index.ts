import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { RconClient } from "../rcon.js";
import { BridgeClient } from "../bridgeClient.js";
import { CdpClient } from "../cdpClient.js";
import { registerServerTools } from "./serverTools.js";
import { registerClientTools } from "./clientTools.js";
import { registerNuiTools } from "./nuiTools.js";
import { registerVisualTools } from "./visualTools.js";
import { registerScreenTools } from "./screenTools.js";
import { registerFrameworkTools } from "./frameworkTools.js";

export function registerAllTools(server: McpServer, rcon: RconClient, bridge: BridgeClient, cdp: CdpClient) {
  registerServerTools(server, rcon, bridge, cdp);
  registerClientTools(server, bridge, cdp);
  registerNuiTools(server, cdp, bridge);
  registerVisualTools(server, bridge, cdp);
  registerScreenTools(server, bridge, cdp);
  registerFrameworkTools(server, bridge);
}
