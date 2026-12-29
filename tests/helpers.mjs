// Shared helpers for the unit and browser tests. Test roots are written to a fresh folder on every run and left in place.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

export const repo = fileURLToPath(new URL("..", import.meta.url));
export const site = path.join(repo, "tests", "fixtures", "site");
export const samples = path.join(repo, "samples");
export const targets = ["apps/web/public", "apps/web/dist", "apps/server/dist/client"];
export const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
export function testBasePath(override, temp, realpath = fs.realpathSync.native) {
  return override ?? path.join(realpath(temp), "t3code-wallpaper-tests");
}

const testBase = testBasePath(process.env.T3WP_TEST_TMP, os.tmpdir());
fs.mkdirSync(testBase, { recursive: true });
export const runDir = fs.mkdtempSync(path.join(testBase, "w"));
export const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");

const CRC = new Int32Array(256).map((_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});
const crc32 = (data) => {
  let value = -1;
  for (const byte of data) value = CRC[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ -1) >>> 0;
};

export function png(width, height, top, bottom) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 3; channel++) {
        raw[row + 1 + x * 3 + channel] = Math.round(top[channel] + ((bottom[channel] - top[channel]) * y) / (height - 1) + (x / (width - 1) - 0.5) * 14);
      }
    }
  }
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "ascii");
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// Builds an app root whose three folders hold the fixture site. Each copy of the wallpaper script differs in
// line endings and trailing newline, so a byte-exact restore is checked per folder.
export function makeRoot(name, { script = "m3-wallpaper.js", stock = false } = {}) {
  const root = path.join(runDir, "roots", name);
  targets.forEach((relative, index) => {
    const dir = path.join(root, relative);
    fs.mkdirSync(dir, { recursive: true });
    for (const entry of fs.readdirSync(site)) {
      if (entry === "m3-wallpaper.js" || (stock && entry.startsWith("m3-wallpaper"))) continue;
      fs.copyFileSync(path.join(site, entry), path.join(dir, entry));
    }
    if (stock) {
      const index = path.join(dir, "index.html");
      fs.writeFileSync(index, fs.readFileSync(index, "utf8").replace(/^.*m3-wallpaper.*\n/gm, ""));
    }
    fs.mkdirSync(path.join(dir, "wallpapers"));
    fs.writeFileSync(path.join(dir, "wallpapers", "fixture-a.png"), png(64, 64, [40, 70, 110], [96, 126, 166]));
    fs.writeFileSync(path.join(dir, "wallpapers", "fixture-b.png"), png(64, 64, [120, 60, 80], [170, 110, 130]));
    let text = fs.readFileSync(path.join(site, "m3-wallpaper.js"), "utf8") + `// copy ${index}\n`;
    if (index === 1) text = text.trimEnd().replace(/\n/g, "\r\n") + "\r\n// copy 1";
    if (index === 2) text = text.trimEnd();
    if (!stock) fs.writeFileSync(path.join(dir, script), text);
  });
  return root;
}

let configCount = 0;
export function writeConfig(features = {}) {
  const dir = path.join(runDir, "configs");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `config-${++configCount}.json`);
  const config = {
    video: features.video ? path.join(samples, "sample-video.mp4") : undefined,
    mobileVideo: features.video && features.mobile !== false ? path.join(samples, "sample-video-mobile.mp4") : undefined,
    poster: features.poster ? path.join(samples, "sample-poster.jpg") : undefined,
    mobileList: features.list ?? false,
    ...features.extra,
  };
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
  return file;
}

export function runPatch(root, mode, config, ...extra) {
  const result = spawnSync(process.execPath, [path.join(repo, "patch.mjs"), root, mode, "--config", config, "--json", ...extra], {
    encoding: "utf8",
    timeout: 30000,
  });
  let report = null;
  try {
    report = JSON.parse(result.stdout);
  } catch {}
  return { status: result.status, report, stderr: result.stderr.trim() };
}

export function states(result) {
  return result.report.results.map((row) => row.state);
}

export function tree(root) {
  const out = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[path.relative(root, full).split(path.sep).join("/")] = sha256(fs.readFileSync(full));
    }
  };
  walk(root);
  return out;
}

export function findBrowser() {
  const candidates = [
    process.env.T3WP_TEST_BROWSER,
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
    process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Microsoft", "Edge", "Application", "msedge.exe"),
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Microsoft", "Edge", "Application", "msedge.exe"),
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}
