/**
 * Page-side code, serialized by puppeteer and run in FiveM's root NUI page (root.html), so everything it draws or
 * reads stays inside the FiveM process. It must be self-contained: no imports, no outer variables.
 *
 * Installs `window.__fivemMcp`: the agent cursor + "agent is working" frame, and a reader for the live game picture.
 */
export function installOverlay(build: string, idleMs: number) {
  const w = window as any;
  if (w.__fivemMcp?.build === build) return;
  w.__fivemMcp?.destroy();

  const host = document.createElement("div");
  host.id = "fivem-mcp-agent";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;opacity:0;transition:opacity .35s ease-out;contain:strict";
  const root = host.attachShadow({ mode: "open" });
  // Only opacity/transform animate, so the glow is composited and does not repaint the full screen every frame.
  root.innerHTML = `
<style>
  .glow { position:absolute; inset:0; border-radius:3px; animation:breathe 2.4s ease-in-out infinite alternate;
    box-shadow: inset 0 0 0 3px rgba(74,163,255,.95), inset 0 0 30px 6px rgba(41,128,255,.7), inset 0 0 90px 8px rgba(41,128,255,.32); }
  @keyframes breathe { from { opacity:.5 } to { opacity:1 } }
  .cursor { position:absolute; left:0; top:0; opacity:0; transition:opacity .2s; will-change:transform; }
  .cursor.on { opacity:1; }
  .arrow { position:absolute; left:-2px; top:-2px; transform-origin:2px 2px; transition:transform .09s ease-out; }
  .cursor.down .arrow { transform:scale(.8); }
  .chip { position:absolute; left:20px; top:24px; display:flex; align-items:center; gap:6px; padding:4px 9px 4px 7px;
    border-radius:4px 10px 10px 10px; background:#1d6fe0; color:#fff; font:600 13px/18px "Segoe UI","Leelawadee UI",sans-serif;
    white-space:nowrap; box-shadow:0 2px 8px rgba(0,0,0,.35); }
  .chip.flipx { left:auto; right:8px; border-radius:10px 4px 10px 10px; } .chip.flipy { top:auto; bottom:12px; }
  .chip span { max-width:320px; overflow:hidden; text-overflow:ellipsis; }
  .chip svg { display:none; flex:none; }
  .chip[data-btn] svg { display:block; }
  .btn { fill:transparent; }
  .chip[data-btn=left] .l, .chip[data-btn=right] .r, .chip[data-btn=middle] .m { fill:#fff; }
  .ring { position:absolute; left:-18px; top:-18px; width:36px; height:36px; box-sizing:border-box; border-radius:50%;
    border:3px solid #4aa3ff; opacity:0; }
  .ring.right { border-color:#ffb020; } .ring.middle { border-color:#4ade80; }
  .ring.go { animation:ring .5s ease-out; }
  @keyframes ring { from { opacity:1; transform:scale(.25) } to { opacity:0; transform:scale(1.5) } }
</style>
<div class="glow"></div>
<div class="cursor">
  <div class="ring"></div>
  <svg class="arrow" width="26" height="30" viewBox="0 0 26 30"><path d="M2 2 L2 23 L7.6 18 L11.4 26.6 L15.4 24.8 L11.7 16.4 L19.4 16 Z" fill="#2f8bff" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>
  <div class="chip"><svg width="12" height="16" viewBox="0 0 12 16"><path class="btn l" d="M1 7V6a5 5 0 0 1 4.5-5V7Z"/><path class="btn r" d="M11 7V6a5 5 0 0 0-4.5-5V7Z"/><rect class="btn m" x="4.7" y="2.5" width="2.6" height="4" rx="1.3"/><rect x=".75" y=".75" width="10.5" height="14.5" rx="5.25" fill="none" stroke="#fff" stroke-width="1.3"/><path d="M1 7.2H11" stroke="#fff" stroke-width="1"/></svg><span></span></div>
</div>`;
  document.documentElement.appendChild(host);

  const $ = (s: string) => root.querySelector(s) as HTMLElement;
  const cursor = $(".cursor");
  const chip = $(".chip");
  const ring = $(".ring");
  let pos = { x: innerWidth / 2, y: innerHeight / 2 };
  let timer: any;
  let gameTimer: any;

  const place = () => {
    cursor.style.transform = `translate(${pos.x}px,${pos.y}px)`;
    chip.classList.toggle("flipx", pos.x > innerWidth - 240);
    chip.classList.toggle("flipy", pos.y > innerHeight - 70);
  };
  place();

  // ---- live game picture -------------------------------------------------------------------------------------
  // CitizenFX swaps a WebGL texture for the game's own back buffer when it sees this exact wrap-mode sequence
  // (the trick screenshot-basic/screencapture use). No window capture, so it works while other apps cover FiveM.
  let game: { gl: WebGLRenderingContext; canvas: HTMLCanvasElement } | null = null;
  const openGame = async (width: number, height: number) => {
    if (game && !game.gl.isContextLost() && game.canvas.width === width && game.canvas.height === height) return game;
    closeGame();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error("WebGL is not available in the FiveM NUI page.");
    const program = gl.createProgram()!;
    const add = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(program, s);
    };
    add(gl.VERTEX_SHADER, "attribute vec2 a;varying vec2 t;void main(){t=a*.5+.5;gl_Position=vec4(a,0.,1.);}");
    add(gl.FRAGMENT_SHADER, 
      // 4 taps per pixel: the texture has to stay NEAREST, and the game renders larger than the frame
      "precision highp float;varying vec2 t;uniform sampler2D s;uniform vec2 d;void main(){gl_FragColor=vec4((texture2D(s,t+d).rgb+texture2D(s,t-d).rgb+texture2D(s,t+vec2(d.x,-d.y)).rgb+texture2D(s,t-vec2(d.x,-d.y)).rgb)*.25,1.);}"
    );
    gl.bindAttribLocation(program, 0, "a");
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.uniform2f(gl.getUniformLocation(program, "d"), 0.25 / width, 0.25 / height);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const T = gl.TEXTURE_2D;
    gl.bindTexture(T, gl.createTexture());
    gl.texImage2D(T, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.texParameterf(T, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameterf(T, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameterf(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    for (const mode of [gl.CLAMP_TO_EDGE, gl.MIRRORED_REPEAT, gl.REPEAT, gl.CLAMP_TO_EDGE]) gl.texParameterf(T, gl.TEXTURE_WRAP_T, mode);
    game = { gl, canvas };
    // The game's picture arrives some frames after the swap and draws are black until then. How many varies, so wait
    // for a lit pixel; the limit is for scenes that really are black (loading, fade-out).
    const px = new Uint8Array(4);
    const lit = () => {
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      for (let i = 1; i < 64; i++) {
        gl.readPixels(Math.floor((width * (i % 8)) / 8), Math.floor((height * i) / 64), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (px[0] + px[1] + px[2] > 0) return true;
      }
      return false;
    };
    for (const end = performance.now() + 1500; !lit() && performance.now() < end; ) await new Promise((r) => setTimeout(r, 50));
    return game;
  };
  const closeGame = () => {
    clearTimeout(gameTimer);
    game?.gl.getExtension("WEBGL_lose_context")?.loseContext();
    game = null;
  };

  const api = {
    build,
    /** Shows the frame (and restarts the idle countdown that hides it, so it cannot outlive a dead agent). */
    touch() {
      clearTimeout(timer);
      host.style.opacity = "1";
      timer = setTimeout(() => api.hide(), idleMs);
    },
    hide() {
      clearTimeout(timer);
      host.style.opacity = "0";
      cursor.classList.remove("on");
      closeGame();
    },
    label(text: string, button?: string) {
      api.touch();
      chip.querySelector("span")!.textContent = text;
      if (button) chip.dataset.btn = button;
      else delete chip.dataset.btn;
      cursor.classList.add("on");
    },
    /** Glides to a point; resolves on arrival so the real input lands exactly where the cursor is seen. */
    async move(x: number, y: number) {
      api.touch();
      const ms = Math.round(Math.min(450, 120 + Math.hypot(x - pos.x, y - pos.y) * 0.4));
      pos = { x, y };
      cursor.style.transition = `transform ${ms}ms cubic-bezier(.3,.7,.2,1), opacity .2s`;
      cursor.classList.add("on");
      place();
      await new Promise((r) => setTimeout(r, ms));
    },
    down(button: string) {
      cursor.classList.add("down");
      ring.className = "ring " + button;
      void ring.offsetWidth; // restart the animation
      ring.classList.add("go");
    },
    up() {
      cursor.classList.remove("down");
    },
    /** One frame of what the player sees: game picture with the given transparent NUI PNG on top, as jpeg base64. */
    async frame(nuiPng: string, width: number, height: number): Promise<string> {
      const { gl, canvas } = await openGame(width, height);
      clearTimeout(gameTimer);
      gameTimer = setTimeout(closeGame, idleMs);
      const out = document.createElement("canvas");
      out.width = width;
      out.height = height;
      const ctx = out.getContext("2d")!;
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      ctx.drawImage(canvas, 0, 0);
      const nui = new Image();
      nui.src = "data:image/png;base64," + nuiPng;
      await nui.decode();
      ctx.drawImage(nui, 0, 0, width, height);
      return out.toDataURL("image/jpeg", 0.85).split(",")[1];
    },
    destroy() {
      api.hide();
      host.remove();
    },
  };
  w.__fivemMcp = api;
}
