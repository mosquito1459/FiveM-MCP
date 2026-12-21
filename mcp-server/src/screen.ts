import { createHash } from "node:crypto";
import type { Page } from "puppeteer-core";
import { installOverlay } from "./overlay.js";

export type Button = "left" | "right" | "middle";
export interface Point {
  x: number;
  y: number;
}

const FRAME_WIDTH = 1280; // screen frames and game_computer coordinates share this space
const IDLE_MS = 30_000; // long enough to stay lit while the agent thinks between two calls
const HEARTBEAT_MS = 10_000;

// Identifies the overlay code, so a page still holding an older build gets replaced.
const BUILD = createHash("sha1").update(installOverlay.toString()).digest("hex").slice(0, 12);

export const BUTTON_LABEL: Record<Button, string> = { left: "Left click", right: "Right click", middle: "Middle click" };

/** The player's screen as the agent uses it: visible cursor, working frame, and live frames. All through CEF DevTools. */
export class Screen {
  enabled = true;

  constructor(private rootPage: () => Promise<Page>) {}

  private async call(method: string, ...args: unknown[]): Promise<any> {
    const page = await this.rootPage();
    const invoke = () =>
      page.evaluate(
        async (build: string, m: string, a: unknown[]) => {
          const api = (window as any).__fivemMcp;
          return api?.build === build ? { value: await api[m](...a) } : null;
        },
        BUILD,
        method,
        args
      );
    let r = await invoke();
    if (!r) {
      await page.evaluate(installOverlay, BUILD, IDLE_MS);
      r = await invoke();
    }
    if (!r) throw new Error("Could not install the agent overlay in the NUI page.");
    return r.value;
  }

  /** The overlay is decoration: a failure to draw it must never fail the action it illustrates. */
  private async draw(method: string, ...args: unknown[]): Promise<void> {
    if (this.enabled) await this.call(method, ...args).catch(() => {});
  }

  /** Keeps the working frame lit while `fn` runs. */
  async during<T>(fn: () => Promise<T>): Promise<T> {
    void this.draw("touch");
    const beat = setInterval(() => void this.draw("touch"), HEARTBEAT_MS);
    try {
      return await fn();
    } finally {
      clearInterval(beat);
    }
  }

  async hide(): Promise<void> {
    await this.call("hide").catch(() => {});
  }

  label(text: string): Promise<void> {
    return this.draw("label", text);
  }

  async moveTo(p: Point, text = "Moving", button?: Button): Promise<void> {
    await this.draw("label", text, button);
    await this.draw("move", p.x, p.y);
  }

  /** Shows a press at the current cursor position around `press`, which performs the real input. */
  async pressing<T>(button: Button, press: () => Promise<T>): Promise<T> {
    await this.draw("down", button);
    try {
      return await press();
    } finally {
      await this.draw("up");
    }
  }

  async click(page: Page, p: Point, button: Button = "left", count = 1): Promise<void> {
    await this.moveTo(p, count > 1 ? "Double click" : BUTTON_LABEL[button], button);
    await page.mouse.move(p.x, p.y);
    await this.pressing(button, () => page.mouse.click(p.x, p.y, { button, count, delay: 60 }));
  }

  async drag(page: Page, from: Point, to: Point, button: Button = "left"): Promise<void> {
    await this.moveTo(from, "Dragging", button);
    await page.mouse.move(from.x, from.y);
    await this.pressing(button, async () => {
      await page.mouse.down({ button });
      try {
        await page.mouse.move(from.x + 5, from.y + 5, { steps: 3 });
        await Promise.all([this.draw("move", to.x, to.y), page.mouse.move(to.x, to.y, { steps: 12 })]);
      } finally {
        await page.mouse.up({ button });
      }
    });
  }

  /** NUI viewport, frame size, and the factor from frame pixels to viewport pixels. */
  async size() {
    const page = await this.rootPage();
    const { w, h } = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    const width = Math.min(FRAME_WIDTH, w);
    return { viewport: { w, h }, width, height: Math.round((h * width) / w), scale: w / width };
  }

  /** One frame of the player's screen (3D + NUI), read inside the FiveM process. */
  async frame(size: Awaited<ReturnType<Screen["size"]>>) {
    const page = await this.rootPage();
    const nui = await page.screenshot({ encoding: "base64", type: "png", omitBackground: true, optimizeForSpeed: true });
    return { base64: (await this.call("frame", nui, size.width, size.height)) as string, mimeType: "image/jpeg", ...size };
  }
}
