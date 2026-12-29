// Browser harness for the end-to-end tests: a static file server and a headless Chromium driven over the
// DevTools protocol with Node.js built-ins only. Profiles stay under the test run folder.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { connect, evaluate, listPages } from "../lib/cdp.mjs";
import { findBrowser, runDir } from "./helpers.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitFor(fn, { timeout = 10000, interval = 100, label = "condition" } = {}) {
  const deadline = Date.now() + timeout;
  for (let tries = 0; Date.now() <= deadline; tries++) {
    const value = await fn();
    if (value) return value;
    await sleep(interval);
    if (tries > timeout / interval + 2) break;
  }
  throw new Error(`timed out waiting for ${label}`);
}

export async function serve(folder, { range = true } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname);
    requests.push(pathname);
    const file = path.resolve(folder, `.${pathname.endsWith("/") ? `${pathname}index.html` : pathname}`);
    if (path.relative(folder, file).startsWith("..")) return res.writeHead(403).end("forbidden");
    fs.stat(file, (error, stat) => {
      if (error || !stat.isFile()) return res.writeHead(404).end("not found");
      const headers = { "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", "Cache-Control": "no-store" };
      const match = range ? /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "") : null;
      if (match) {
        const start = Number(match[1]);
        const end = Math.min(match[2] ? Number(match[2]) : stat.size - 1, stat.size - 1);
        if (start > end) return res.writeHead(416, { "Content-Range": `bytes */${stat.size}` }).end();
        res.writeHead(206, { ...headers, "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": end - start + 1 });
        fs.createReadStream(file, { start, end }).pipe(res);
      } else {
        res.writeHead(200, { ...headers, "Content-Length": stat.size });
        fs.createReadStream(file).pipe(res);
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, port, requests, close: () => new Promise((resolve) => server.close(resolve)) };
}

let launched = 0;
export async function launch({ autoplay = "no-user-gesture-required", width = 1440, height = 900, name = "browser", reducedMotion = false } = {}) {
  const browser = findBrowser();
  if (!browser) throw Object.assign(new Error("no Chromium-based browser found; set T3WP_TEST_BROWSER"), { code: "NO_BROWSER" });
  const profile = path.join(runDir, "profiles", `${name}-${++launched}`);
  fs.mkdirSync(profile, { recursive: true });
  const proc = spawn(
    browser,
    [
      "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
      "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--mute-audio",
      `--autoplay-policy=${autoplay}`, `--window-size=${width},${height}`, "--hide-scrollbars", "--force-device-scale-factor=1",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const exited = new Promise((resolve) => proc.once("close", resolve));
  const portFile = path.join(profile, "DevToolsActivePort");
  const [port] = await waitFor(() => (fs.existsSync(portFile) ? fs.readFileSync(portFile, "utf8").trim().split("\n") : null), { timeout: 25000, label: "the browser debug port" });
  const target = await waitFor(async () => (await listPages(Number(port), 1000).catch(() => []))[0], { label: "the browser page" });
  const cdp = await connect(target.webSocketDebuggerUrl);
  const motion = reducedMotion ? "reduce" : "no-preference";
  try {
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion }] });
    if (!(await evaluate(cdp, `matchMedia("(prefers-reduced-motion: ${motion})").matches`))) {
      throw new Error(`Browser did not apply prefers-reduced-motion: ${motion}`);
    }
  } catch (error) {
    await cdp.send("Browser.close", {}, 3000).catch(() => {});
    cdp.close();
    throw error;
  }
  const page = {
    cdp,
    port: Number(port),
    profile,
    send: (method, params) => cdp.send(method, params),
    evaluate: (expression) => evaluate(cdp, expression),
    async navigate(url) {
      const loaded = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("page load timed out")), 20000);
        const off = cdp.on("Page.loadEventFired", () => {
          clearTimeout(timer);
          off();
          resolve();
        });
      });
      await cdp.send("Page.enable");
      await cdp.send("Page.navigate", { url });
      await loaded;
    },
    async viewport({ width: viewWidth, height: viewHeight, mobile = false, scale = 1 }) {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: viewWidth, height: viewHeight, deviceScaleFactor: scale, mobile });
      await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: 5 });
    },
    async screenshot(file) {
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      const png = Buffer.from(data, "base64");
      if (file) fs.writeFileSync(file, png);
      return png;
    },
    async click(x, y) {
      for (const type of ["mousePressed", "mouseReleased"]) {
        await cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      }
    },
    async pressEnter() {
      await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    },
    addInitScript: (source) => cdp.send("Page.addScriptToEvaluateOnNewDocument", { source }),
    state: () => evaluate(cdp, "globalThis.__t3wp ? globalThis.__t3wp.state() : null"),
    async close() {
      try {
        await Promise.race([cdp.send("Browser.close", {}, 3000), sleep(3000)]);
      } catch {}
      cdp.close();
      if (proc.exitCode === null) {
        await Promise.race([exited, sleep(5000)]);
        if (proc.exitCode === null) {
          if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
          else proc.kill("SIGKILL");
          await Promise.race([exited, sleep(5000)]);
        }
      }
      return proc.exitCode !== null || proc.signalCode !== null;
    },
  };
  return page;
}
