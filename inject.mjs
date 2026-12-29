// T3 Code 壁紙パッチ: 起動中のアプリに CDP (127.0.0.1 限定) で CSS と動画レイヤーを差し込む。ファイルは書き換えない。
// 依存なし（Node 22+ の組み込み WebSocket を使う）。起動時に一度だけ適用し、監視プロセスは残さない。
//   node inject.mjs             適用（アプリを起動してから一度だけ）
//   node inject.mjs --check     各ページの状態を表示
//   node inject.mjs --restore   差し込んだものを外す
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connect, evaluate, listPages } from "./lib/cdp.mjs";
import { loadConfig } from "./lib/config.mjs";
import { buildInjectOptions, runtimeSource } from "./lib/payload.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const DISCOVERY_ATTEMPTS = 15;
const DISCOVERY_MS = 30000;
const SETTLE_MS = 5000;
const CHUNK_CHARS = 4 * 1024 * 1024;
const MAX_VIDEO_BYTES = 64 * 1024 * 1024;
const SETTLED = ["playing", "waiting-for-gesture", "failed", "reduced-motion", "static"];
const args = process.argv.slice(2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function argument(name) {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

async function discover(port) {
  const deadline = Date.now() + DISCOVERY_MS;
  for (let attempt = 0; attempt < DISCOVERY_ATTEMPTS && Date.now() < deadline; attempt++) {
    try {
      const pages = await listPages(port);
      if (pages.length) return pages;
    } catch {}
    await sleep(2000);
  }
  return [];
}

async function transfer(conn, item) {
  if (item.size > MAX_VIDEO_BYTES) {
    throw new Error(`${path.basename(item.file)} is ${(item.size / 1048576).toFixed(1)} MiB; keep each clip under 64 MiB, or use patch.mjs`);
  }
  const encoded = fs.readFileSync(item.file).toString("base64");
  await evaluate(conn, "globalThis.__t3wpXfer = []");
  for (let offset = 0; offset < encoded.length; offset += CHUNK_CHARS) {
    await evaluate(conn, `globalThis.__t3wpXfer.push(${JSON.stringify(encoded.slice(offset, offset + CHUNK_CHARS))})`);
  }
}

async function apply(conn, cfg, url) {
  let variant = "desktop";
  if (cfg.video) {
    const probe = await evaluate(
      conn,
      `(()=>{return {mobile:matchMedia("(max-width: ${cfg.video.breakpoint}px), (pointer: coarse)").matches,reduced:matchMedia("(prefers-reduced-motion: reduce)").matches}})()`,
    );
    variant = probe.reduced && cfg.video.reducedMotion !== "video" ? "none" : probe.mobile ? "mobile" : "desktop";
  }
  const item = variant === "none" || !cfg.video ? null : variant === "mobile" ? (cfg.video.mobile ?? cfg.video.desktop) : cfg.video.desktop;
  if (item) await transfer(conn, item);
  const options = buildInjectOptions(cfg, variant);
  const expression = `(()=>{const data=globalThis.__t3wpXfer?globalThis.__t3wpXfer.join(""):null;delete globalThis.__t3wpXfer;(${runtimeSource()})(${JSON.stringify(options)},data);return globalThis.__t3wp.state()})()`;
  const first = await evaluate(conn, expression);
  const deadline = Date.now() + SETTLE_MS;
  let state = first;
  while (!SETTLED.includes(state.status) && Date.now() < deadline) {
    await sleep(200);
    state = await evaluate(conn, "globalThis.__t3wp.state()");
  }
  return state;
}

async function treat(page, cfg, mode) {
  const conn = await connect(page.webSocketDebuggerUrl);
  try {
    if (mode === "restore") {
      const removed = await evaluate(conn, "(()=>{const api=globalThis.__t3wp;if(!api||typeof api.dispose!=='function')return false;api.dispose();return true})()");
      return `${removed ? "restored" : "not applied"}: ${page.url}`;
    }
    if (mode === "check") {
      return `${page.url} ${JSON.stringify(await evaluate(conn, "globalThis.__t3wp?globalThis.__t3wp.state():null"))}`;
    }
    const state = await apply(conn, cfg, page.url);
    const video = state.status === "failed" ? "failed, showing the image" : state.status === "reduced-motion" ? "off (reduced motion)" : state.status === "waiting-for-gesture" ? `${state.variant}, waiting for a click or key press` : state.status === "playing" ? `${state.variant}, playing` : "off";
    return `applied: ${page.url} (video: ${video})`;
  } finally {
    conn.close();
  }
}

async function main() {
  const cfg = loadConfig(path.resolve(argument("--config") ?? path.join(dir, "config.json")));
  const port = Number(argument("--port") ?? cfg.port);
  const mode = args.includes("--restore") ? "restore" : args.includes("--check") ? "check" : "apply";
  for (const warning of cfg.warnings ?? []) console.warn(warning);
  const pages = await discover(port);
  if (!pages.length) {
    throw new Error(`No T3 Code page found on 127.0.0.1:${port} within ${DISCOVERY_MS / 1000} seconds. Start the app from launch.bat first.`);
  }
  let failures = 0;
  for (const page of pages) {
    try {
      console.log(await treat(page, cfg, mode));
    } catch (error) {
      failures += 1;
      console.error(`${page.url}: ${error.message}`);
    }
  }
  if (failures) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
