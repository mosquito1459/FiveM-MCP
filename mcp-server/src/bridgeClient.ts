import { config } from "./config.js";

export interface BridgeEvalResponse {
  success: boolean;
  result?: unknown;
  error?: string;
  executionTimeMs?: number;
}

export interface ConsoleLine {
  seq: number;
  channel: string;
  message: string;
}

export interface CleanupResponse {
  success: boolean;
  playerOnline: boolean;
  client?: {
    deletedClientEntities: number;
    remainingNetIds: number[];
    wasNuiFocused: boolean;
    nuiFocusReset: boolean;
    overlayCleared: boolean;
    clientTraceStopped: boolean;
  };
  clientError?: string;
  deletedServerEntities: number;
  serverTraceStopped: boolean;
}

export interface StateBagsResponse {
  success: boolean;
  targetPlayer?: number;
  syncDeltaMeters?: number | null;
  server: Record<string, unknown>;
  client?: Record<string, unknown>;
}

/** HTTP client for the ai_dev_bridge resource (served by FXServer at /ai_dev_bridge/*). */
export class BridgeClient {
  private endpoint = config.fxServer.bridgeEndpoint.replace(/\/+$/, "");

  private async request<T>(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 25000): Promise<T> {
    if (!config.fxServer.bridgeToken) throw new Error("AI_BRIDGE_TOKEN is not set (must match `set ai_bridge_token` in server.cfg).");
    let response: Response;
    try {
      response = await fetch(`${this.endpoint}${path}`, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.fxServer.bridgeToken}` },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err: any) {
      throw new Error(`Cannot reach ${this.endpoint} (is FXServer running with ai_dev_bridge started?): ${err.message}`);
    }
    const text = await response.text();
    if (!response.ok) throw new Error(`Bridge ${path} failed (${response.status}): ${text}`);
    return JSON.parse(text) as T;
  }

  evalServerLua(code: string, timeoutMs = 25000) {
    return this.request<BridgeEvalResponse>("POST", "/eval", { code }, timeoutMs);
  }

  /** targetPlayer omitted = first connected player. */
  evalClientLua(code: string, targetPlayer?: number, timeoutMs?: number) {
    const httpTimeout = Math.max((timeoutMs ?? 15000) + 5000, 25000);
    return this.request<BridgeEvalResponse>("POST", "/client-eval", { code, targetPlayer, timeoutMs }, httpTimeout);
  }

  triggerClientEvent(event: string, targetPlayer?: number, args: unknown[] = []) {
    return this.request<unknown>("POST", "/client-trigger", { event, targetPlayer, args });
  }

  /** Returns a data URI (data:image/webp;base64,...). */
  async captureScreenshot(targetPlayer?: number): Promise<string> {
    const r = await this.request<{ image: string }>("POST", "/screenshot", { targetPlayer });
    return r.image;
  }

  getConsole(since = 0, limit = 200) {
    return this.request<{ lines: ConsoleLine[]; lastSeq: number }>("POST", "/console", { since, limit });
  }

  getStatus() {
    return this.request<{
      players: Array<{ id: number; name: string; ping: number; coords: { x: number; y: number; z: number } }>;
      resources: Array<{ name: string; state: string }>;
      consoleSeq: number;
    }>("GET", "/status");
  }

  cleanupSession(opts: { targetPlayer?: number; resetNuiFocus?: boolean; stopTraces?: boolean; netIds?: number[] } = {}) {
    return this.request<CleanupResponse>("POST", "/cleanup", opts);
  }

  inspectStateBags(opts: {
    targetPlayer?: number;
    netId?: number;
    includeGlobal?: boolean;
    compareClient?: boolean;
    keys?: string[];
  } = {}) {
    return this.request<StateBagsResponse>("POST", "/statebags", opts);
  }
}
