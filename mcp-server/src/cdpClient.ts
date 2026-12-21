import puppeteer, { Browser, Frame, HTTPRequest, Page } from "puppeteer-core";
import { config } from "./config.js";
import { Screen, type Button, type Point } from "./screen.js";

export interface ConsoleLogEntry {
  seq: number;
  type: string;
  text: string;
  url: string;
  timestamp: number;
}

export interface NuiCallbackEntry {
  seq: number;
  resource: string;
  callback: string;
  url: string;
  method: string;
  postData?: string;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  status?: number;
  error?: string;
}

export interface InteractiveElement {
  selector: string;
  tag: string;
  role?: string;
  type?: string;
  text?: string;
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  bounds: { x: number; y: number; w: number; h: number };
}

const MAX_LOGS = 1000;
const MAX_CALLBACKS = 300;

// https://cfx-nui-<res>/... (normal ui_page) or nui://<res>/... (legacy / DUI)
const resourceOf = (url: string) => url.match(/^(?:https?:\/\/cfx-nui-|nui:\/\/)([^/]+)/i)?.[1]?.toLowerCase() ?? null;

// NUI -> Lua RegisterNUICallback requests go to https://<res>/<callback> (not cfx-nui-<res>)
const parseNuiCallbackUrl = (url: string): { resource: string; callback: string } | null => {
  const m = url.match(/^https?:\/\/(?!cfx-nui-|127\.0\.0\.1(?::|\/|$)|localhost(?::|\/|$))([a-z0-9_.-]+)\/(.+)$/i);
  if (!m) return null;
  // Ignore external web domains containing a dot unless it's a resource name without TLD-like host;
  // FiveM resource names rarely end with common public TLDs, but check against asset extensions too.
  const host = m[1].toLowerCase();
  const cb = m[2];
  if (/\.(com|net|org|io|gg|dev|co|me|app|googleapis|gstatic|cloudflare)$/i.test(host)) return null;
  if (/\.(png|jpg|jpeg|webp|gif|svg|woff2?|ttf|css|js|mp3|ogg|wav)(\?|$)/i.test(cb)) return null;
  return { resource: host, callback: cb };
};

/**
 * FiveM NUI = one CEF page (nui://game/ui/root.html) with each resource's ui_page
 * loaded as an iframe at https://cfx-nui-<resource>/... — so resources are frames, not pages.
 */
export class CdpClient {
  private browser: Browser | null = null;
  private logs: ConsoleLogEntry[] = [];
  private logSeq = 0;
  private callbacks: NuiCallbackEntry[] = [];
  private inFlight = new Map<HTTPRequest, NuiCallbackEntry>();
  private cbSeq = 0;
  private watched = new WeakSet<Page>();
  readonly screen = new Screen(() => this.rootPage());

  constructor() {
    // Best-effort background attach so console errors & NUI callbacks are captured from startup if game is open.
    void this.tryAttachBackground();
  }

  async tryAttachBackground(): Promise<boolean> {
    try {
      await this.pages();
      return true;
    } catch {
      return false;
    }
  }

  getLogCursor(): number {
    return this.logSeq;
  }

  private async connect(): Promise<Browser> {
    if (this.browser?.connected) return this.browser;
    try {
      this.browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${config.cefPort}`, defaultViewport: null });
    } catch (err: any) {
      throw new Error(`FiveM CEF DevTools not reachable on 127.0.0.1:${config.cefPort} (is the game running?): ${err.message}`);
    }
    this.browser.on("disconnected", () => {
      this.browser = null;
      this.inFlight.clear();
    });
    this.browser.on("targetcreated", () => {
      void this.tryAttachBackground();
    });
    return this.browser;
  }

  private async pages(): Promise<Page[]> {
    const pages = await (await this.connect()).pages();
    for (const page of pages) this.watch(page);
    return pages;
  }

  private pushLog(e: Omit<ConsoleLogEntry, "seq">) {
    this.logSeq += 1;
    this.logs.push({ seq: this.logSeq, ...e });
    if (this.logs.length > MAX_LOGS) this.logs.shift();
  }

  private watch(page: Page) {
    if (this.watched.has(page)) return;
    this.watched.add(page);

    page.on("console", (msg) =>
      this.pushLog({ type: msg.type(), text: msg.text(), url: msg.location()?.url ?? "", timestamp: Date.now() })
    );
    page.on("pageerror", (err) =>
      this.pushLog({ type: "pageerror", text: String(err), url: "", timestamp: Date.now() })
    );

    // Enable CDP Log domain to also receive buffered browser/network log entries emitted prior to attach
    void page
      .createCDPSession()
      .then(async (cdp) => {
        cdp.on("Log.entryAdded", ({ entry }: any) => {
          if (entry && (entry.level === "error" || entry.level === "warning")) {
            this.pushLog({
              type: `browser:${entry.level}`,
              text: String(entry.text ?? ""),
              url: String(entry.url ?? ""),
              timestamp: Date.now(),
            });
          }
        });
        await cdp.send("Log.enable").catch(() => {});
      })
      .catch(() => {});

    // Track NUI -> Lua callbacks (https://<res>/<cb>) to catch hanging callbacks when Lua errors before cb()
    page.on("request", (req) => {
      const parsed = parseNuiCallbackUrl(req.url());
      if (!parsed) return;
      this.cbSeq += 1;
      const postData = req.postData();
      const entry: NuiCallbackEntry = {
        seq: this.cbSeq,
        resource: parsed.resource,
        callback: parsed.callback,
        url: req.url(),
        method: req.method(),
        postData: postData ? postData.slice(0, 500) : undefined,
        startedAt: Date.now(),
      };
      this.inFlight.set(req, entry);
      this.callbacks.push(entry);
      if (this.callbacks.length > MAX_CALLBACKS) this.callbacks.shift();
    });

    page.on("requestfinished", (req) => {
      const entry = this.inFlight.get(req);
      if (!entry) return;
      this.inFlight.delete(req);
      entry.endedAt = Date.now();
      entry.durationMs = entry.endedAt - entry.startedAt;
      entry.status = req.response()?.status();
    });

    page.on("requestfailed", (req) => {
      const entry = this.inFlight.get(req);
      if (!entry) return;
      this.inFlight.delete(req);
      entry.endedAt = Date.now();
      entry.durationMs = entry.endedAt - entry.startedAt;
      entry.error = req.failure()?.errorText ?? "request failed";
    });
  }

  async listFrames(): Promise<Array<{ resource: string | null; url: string }>> {
    const out: Array<{ resource: string | null; url: string }> = [];
    for (const page of await this.pages()) {
      for (const frame of page.frames()) {
        out.push({ resource: resourceOf(frame.url()), url: frame.url() });
      }
    }
    return out;
  }

  /** resource = name of a resource with a ui_page, or "root" for the whole NUI overlay. */
  private async frameFor(resource: string): Promise<{ page: Page; frame: Frame }> {
    const pages = await this.pages();
    const want = resource.toLowerCase() === "root" ? "game" : resource.toLowerCase(); // root.html is nui://game/ui/root.html
    for (const page of pages) {
      for (const frame of page.frames()) {
        if (resourceOf(frame.url()) === want) return { page, frame };
      }
    }
    const urls = pages.flatMap((p) => p.frames().map((f) => f.url()));
    throw new Error(`No NUI frame for '${resource}'. Loaded frames: ${JSON.stringify(urls)}`);
  }

  /** The full-screen NUI page: root.html in a server, FiveM's own menu page outside one. */
  async rootPage(): Promise<Page> {
    const pages = await this.pages();
    const page = pages.find((p) => resourceOf(p.url()) === "game") ?? pages[0];
    if (!page) throw new Error("FiveM has no NUI page yet (still starting?).");
    return page;
  }

  /** False in FiveM's main menu or while connecting: no player, no bridge, no per-resource frames. */
  async inServer(): Promise<boolean> {
    return resourceOf((await this.rootPage()).url()) === "game";
  }

  /**
   * Mouse events go to whichever full-screen iframe is on top, which is often another resource.
   * Lifts the target frame above the rest while `fn` runs so the event reaches the resource that was asked for.
   */
  private async onTop<T>(frame: Frame, fn: () => Promise<T>): Promise<T> {
    const el = frame.parentFrame() ? await frame.frameElement() : null;
    if (!el) return fn();
    const before = await el.evaluate((e) => {
      const z = (e as HTMLElement).style.zIndex;
      (e as HTMLElement).style.zIndex = "100000";
      return z;
    });
    try {
      return await fn();
    } finally {
      // Leave it alone if the click itself made the game re-order the frames.
      await el
        .evaluate((e, z) => {
          const s = (e as HTMLElement).style;
          if (s.zIndex === "100000") s.zIndex = z;
        }, before)
        .catch(() => {});
    }
  }

  /** Centre of an element in root-page coordinates, scrolled into view. */
  private async pointOf(frame: Frame, selector: string): Promise<Point> {
    const el = await frame.waitForSelector(selector, { timeout: 3000 });
    if (!el) throw new Error(`Selector '${selector}' not found.`);
    await el.scrollIntoView();
    const { x, y } = await el.clickablePoint();
    return { x, y };
  }

  async inspectDOM(resource: string, selector?: string): Promise<string> {
    const { frame } = await this.frameFor(resource);
    if (!selector) return frame.content();
    const html = await frame.$eval(selector, (el) => el.outerHTML).catch(() => null);
    if (html === null) throw new Error(`Selector '${selector}' not found in '${resource}'.`);
    return html;
  }

  /** Compact snapshot of visible interactive elements + key labels inside a resource's NUI frame. */
  async inspectInteractive(
    resource: string,
    opts: { rootSelector?: string; maxItems?: number } = {}
  ): Promise<{ frameUrl: string; viewport: { w: number; h: number }; count: number; elements: InteractiveElement[] }> {
    const { frame } = await this.frameFor(resource);
    const maxItems = opts.maxItems ?? 120;
    const rootSelector = opts.rootSelector ?? null;

    return frame.evaluate(
      (rootSel: string | null, limit: number) => {
        const root = rootSel ? document.querySelector(rootSel) : document.body || document.documentElement;
        if (!root) throw new Error(`Root selector '${rootSel}' not found.`);

        const cssEscape = (s: string) =>
          typeof CSS !== "undefined" && CSS.escape ? CSS.escape(s) : s.replace(/([^\w-])/g, "\\$1");

        const uniqueSelector = (el: Element): string => {
          if (el.id) return `#${cssEscape(el.id)}`;
          for (const attr of ["data-testid", "data-id", "data-slot", "data-action", "name"]) {
            const v = el.getAttribute(attr);
            if (v) {
              const cand = `${el.tagName.toLowerCase()}[${attr}="${v.replace(/"/g, '\\"')}"]`;
              if (document.querySelectorAll(cand).length === 1) return cand;
            }
          }
          const parts: string[] = [];
          let cur: Element | null = el;
          while (cur && cur !== document.body && cur !== document.documentElement && parts.length < 5) {
            if (cur.id) {
              parts.unshift(`#${cssEscape(cur.id)}`);
              break;
            }
            let part = cur.tagName.toLowerCase();
            const parentEl: Element | null = cur.parentElement;
            if (parentEl) {
              const tag = cur.tagName;
              const sameTag = Array.from(parentEl.children).filter((c: Element) => c.tagName === tag);
              if (sameTag.length > 1) {
                part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
              }
            }
            parts.unshift(part);
            cur = parentEl;
          }
          return parts.join(" > ");
        };

        const isVisible = (el: Element): { ok: boolean; rect: DOMRect; style: CSSStyleDeclaration } => {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const ok =
            rect.width >= 2 &&
            rect.height >= 2 &&
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            parseFloat(style.opacity || "1") > 0.02;
          return { ok, rect, style };
        };

        const results: InteractiveElement[] = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
        let node: Node | null = walker.currentNode;

        while (node && results.length < limit) {
          const el = node as HTMLElement;
          const tag = el.tagName.toLowerCase();
          const { ok, rect, style } = isVisible(el);
          if (ok) {
            const role = el.getAttribute("role") || undefined;
            const interactiveTag =
              tag === "button" || tag === "a" || tag === "input" || tag === "select" || tag === "textarea" || tag === "label";
            const interactiveAttr =
              el.hasAttribute("onclick") ||
              el.hasAttribute("data-action") ||
              el.hasAttribute("data-slot") ||
              (el.hasAttribute("tabindex") && el.getAttribute("tabindex") !== "-1") ||
              (role && /^(button|tab|menuitem|option|checkbox|switch|slider|link|textbox)$/i.test(role));
            const pointerCursor = style.cursor === "pointer" && el.children.length <= 4;

            if (interactiveTag || interactiveAttr || pointerCursor) {
              const rawText = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
              const aria = el.getAttribute("aria-label") || el.getAttribute("title") || "";
              const label = (rawText || aria).slice(0, 100) || undefined;
              const inp = el as HTMLInputElement;
              results.push({
                selector: uniqueSelector(el),
                tag,
                role,
                type: tag === "input" ? inp.type || "text" : undefined,
                text: label,
                value: "value" in inp && typeof inp.value === "string" && inp.value !== "" ? inp.value.slice(0, 80) : undefined,
                placeholder: inp.placeholder ? inp.placeholder.slice(0, 60) : undefined,
                disabled: "disabled" in inp && Boolean(inp.disabled) ? true : undefined,
                bounds: {
                  x: Math.round(rect.left),
                  y: Math.round(rect.top),
                  w: Math.round(rect.width),
                  h: Math.round(rect.height),
                },
              });
            }
          }
          node = walker.nextNode();
        }

        return {
          frameUrl: location.href,
          viewport: { w: window.innerWidth, h: window.innerHeight },
          count: results.length,
          elements: results,
        };
      },
      rootSelector,
      maxItems
    );
  }

  async evaluateJS(resource: string, expression: string): Promise<unknown> {
    const { frame } = await this.frameFor(resource);
    return frame.evaluate(expression);
  }

  async screenshot(resource: string, selector?: string, omitBackground = false): Promise<string> {
    const { page, frame } = await this.frameFor(resource);
    const el = selector ? await frame.$(selector) : frame === page.mainFrame() ? null : await frame.frameElement();
    if (selector && !el) throw new Error(`Selector '${selector}' not found in '${resource}'.`);
    const shot = el
      ? await el.screenshot({ encoding: "base64", type: "png", omitBackground })
      : await page.screenshot({ encoding: "base64", type: "png", omitBackground });
    return shot as string;
  }

  /**
   * Composites the 3D game screenshot with the live transparent NUI root overlay using CEF's OffscreenCanvas,
   * requiring zero native Node image dependencies.
   */
  async compositeScreenshot(gameBase64: string, gameMimeType: string): Promise<{ base64: string; mimeType: string; composited: boolean; note?: string }> {
    let page: Page;
    try {
      const root = await this.frameFor("root");
      page = root.page;
    } catch (err: any) {
      return {
        base64: gameBase64,
        mimeType: gameMimeType,
        composited: false,
        note: `NUI composite skipped (CEF not reachable: ${err.message}); returning 3D game screenshot only.`,
      };
    }

    const nuiPngBase64 = (await page.screenshot({ encoding: "base64", type: "png", omitBackground: true })) as string;
    const mergedBase64 = await page.evaluate(
      async (gB64: string, gMime: string, nuiB64: string) => {
        const toBlob = (b64: string, mime: string) => {
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new Blob([bytes], { type: mime });
        };

        const [gameBmp, nuiBmp] = await Promise.all([
          createImageBitmap(toBlob(gB64, gMime)),
          createImageBitmap(toBlob(nuiB64, "image/png")),
        ]);

        const w = gameBmp.width;
        const h = gameBmp.height;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(gameBmp, 0, 0, w, h);
        ctx.drawImage(nuiBmp, 0, 0, w, h);
        gameBmp.close();
        nuiBmp.close();

        const dataUrl = canvas.toDataURL("image/webp", 0.9);
        const idx = dataUrl.indexOf(",");
        return dataUrl.slice(idx + 1);
      },
      gameBase64,
      gameMimeType,
      nuiPngBase64
    );

    return { base64: mergedBase64, mimeType: "image/webp", composited: true };
  }

  async click(resource: string, selector: string, button: Button = "left", count = 1): Promise<void> {
    const { page, frame } = await this.frameFor(resource);
    const p = await this.pointOf(frame, selector);
    await this.onTop(frame, () => this.screen.click(page, p, button, count));
  }

  async type(resource: string, selector: string, text: string, clearFirst = false): Promise<void> {
    const { frame } = await this.frameFor(resource);
    await frame.waitForSelector(selector, { timeout: 3000 });
    if (clearFirst) {
      await frame.$eval(selector, (el) => {
        const inp = el as HTMLInputElement;
        if ("value" in inp) {
          inp.value = "";
          inp.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
    }
    await this.screen.moveTo(await this.pointOf(frame, selector), `Typing "${text}"`);
    await frame.type(selector, text);
  }

  /** Presses a keyboard key inside a resource's NUI frame (works even if the FiveM window is unfocused). */
  async pressKey(resource: string, key: string, selector?: string): Promise<void> {
    const { page, frame } = await this.frameFor(resource);
    await this.screen.label(`Key ${key}`);
    if (selector) {
      await this.screen.moveTo(await this.pointOf(frame, selector), `Key ${key}`);
      await frame.focus(selector);
    } else {
      const iframeEl = frame === page.mainFrame() ? null : await frame.frameElement();
      if (iframeEl) await iframeEl.focus().catch(() => {});
      await frame.evaluate(() => (document.activeElement as HTMLElement | null)?.focus?.() || document.body?.focus?.()).catch(() => {});
    }

    // Track whether native CDP keyboard press reaches the iframe; if CEF is unfocused, synthesize KeyboardEvent cleanly once.
    await frame.evaluate(() => {
      (window as any).__mcpKeySeen = false;
      const fn = () => {
        (window as any).__mcpKeySeen = true;
      };
      window.addEventListener("keydown", fn, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("keydown", fn, { capture: true }), 200);
    });

    await page.keyboard.press(key as any).catch(() => {});

    await frame.evaluate((k: string) => {
      if ((window as any).__mcpKeySeen) return;
      const KEY_CODES: Record<string, number> = {
        Escape: 27, Enter: 13, Tab: 9, Backspace: 8, Delete: 46, Space: 32, " ": 32,
        ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39,
      };
      const keyCode = KEY_CODES[k] ?? (k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0);
      const code = k.length === 1 && /[a-z]/i.test(k) ? `Key${k.toUpperCase()}` : k === " " ? "Space" : k;
      const target = document.activeElement || document.body || window;
      for (const type of ["keydown", "keyup"] as const) {
        const ev = new KeyboardEvent(type, { key: k, code, keyCode, which: keyCode, bubbles: true, cancelable: true });
        target.dispatchEvent(ev);
      }
    }, key);
  }

  /** Drags from sourceSelector to targetSelector inside a resource's NUI frame (supports mouse-move DnD & HTML5 drag events). */
  async dragAndDrop(resource: string, sourceSelector: string, targetSelector: string): Promise<{ from: { x: number; y: number }; to: { x: number; y: number } }> {
    const { page, frame } = await this.frameFor(resource);
    await frame.waitForSelector(sourceSelector, { timeout: 3000 });
    await frame.waitForSelector(targetSelector, { timeout: 3000 });

    let offsetX = 0;
    let offsetY = 0;
    if (frame !== page.mainFrame()) {
      const iframeEl = await frame.frameElement();
      const box = iframeEl ? await iframeEl.boundingBox() : null;
      if (box) {
        offsetX = box.x;
        offsetY = box.y;
      }
    }

    const coords = await frame.evaluate(
      (srcSel: string, dstSel: string) => {
        const s = document.querySelector(srcSel);
        const d = document.querySelector(dstSel);
        if (!s) throw new Error(`Source selector '${srcSel}' not found.`);
        if (!d) throw new Error(`Target selector '${dstSel}' not found.`);
        const sr = s.getBoundingClientRect();
        const dr = d.getBoundingClientRect();
        return {
          src: { x: sr.left + sr.width / 2, y: sr.top + sr.height / 2, draggable: (s as HTMLElement).draggable },
          dst: { x: dr.left + dr.width / 2, y: dr.top + dr.height / 2 },
        };
      },
      sourceSelector,
      targetSelector
    );

    const from = { x: Math.round(offsetX + coords.src.x), y: Math.round(offsetY + coords.src.y) };
    const to = { x: Math.round(offsetX + coords.dst.x), y: Math.round(offsetY + coords.dst.y) };

    await this.onTop(frame, () => this.screen.drag(page, from, to));

    if (coords.src.draggable) {
      await frame.evaluate(
        (srcSel: string, dstSel: string) => {
          const s = document.querySelector(srcSel);
          const d = document.querySelector(dstSel);
          if (!s || !d) return;
          const dt = new DataTransfer();
          s.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
          d.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer: dt }));
          d.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
          d.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
          s.dispatchEvent(new DragEvent("dragend", { bubbles: true, cancelable: true, dataTransfer: dt }));
        },
        sourceSelector,
        targetSelector
      );
    }

    return { from, to };
  }

  async consoleLogs(resource?: string, since = 0): Promise<{ logs: ConsoleLogEntry[]; lastSeq: number }> {
    await this.pages(); // make sure listeners are attached
    const want = resource?.toLowerCase();
    const filtered = this.logs.filter(
      (l) => l.seq > since && (!want || l.url === "" || resourceOf(l.url) === want)
    );
    return { logs: filtered, lastSeq: this.logSeq };
  }

  async getNuiCallbacks(opts: { resource?: string; hangThresholdMs?: number; limit?: number } = {}) {
    await this.pages().catch(() => {});
    const now = Date.now();
    const hangMs = opts.hangThresholdMs ?? 4000;
    const want = opts.resource?.toLowerCase();
    const limit = opts.limit ?? 50;

    const match = (e: NuiCallbackEntry) => !want || e.resource === want;

    const hanging = Array.from(this.inFlight.values())
      .filter((e) => match(e) && now - e.startedAt >= hangMs)
      .map((e) => ({ ...e, pendingMs: now - e.startedAt }));

    const pending = Array.from(this.inFlight.values())
      .filter((e) => match(e) && now - e.startedAt < hangMs)
      .map((e) => ({ ...e, pendingMs: now - e.startedAt }));

    const recent = this.callbacks.filter(match).slice(-limit);

    return { hanging, pending, recent };
  }
}
