import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../../lib/config.mjs";
import { repo, runDir, samples } from "../helpers.mjs";

let count = 0;
function config(object) {
  const dir = path.join(runDir, "config-cases", String(++count));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "config.json");
  fs.writeFileSync(file, typeof object === "string" ? object : JSON.stringify(object));
  return file;
}

test("mobile list contrast accepts only a boolean", () => {
  for (const highContrast of [true, false]) {
    const cfg = loadConfig(config({ mobileListHighContrast: highContrast }));
    assert.equal(cfg.mobileList.highContrast, highContrast);
    assert.deepEqual(cfg.warnings, []);
  }
  assert.throws(() => loadConfig(config({ mobileListHighContrast: "true" })), /mobileListHighContrast/);
});

test("defaults", () => {
  const cfg = loadConfig(config({}));
  assert.equal(cfg.image, null);
  assert.deepEqual(
    [cfg.veil, cfg.sidebar, cfg.sidebarVeil, cfg.sidebarBlur, cfg.port],
    [78, true, 55, 18, 9333],
  );
  assert.equal(cfg.video, null);
  assert.deepEqual(cfg.mobileList, { enabled: true, veil: 55, blur: 4, backdrop: 8, highContrast: false, hideBehind: true });
  assert.deepEqual(cfg.patch, {
    attach: "auto",
    dirs: ["apps/web/public", "apps/web/dist", "apps/server/dist/client"],
    script: "m3-wallpaper.js",
    file: "t3code-wallpaper.js",
    page: "index.html",
    mediaUrl: "/wallpapers",
  });
});

test("values are clamped to their range", () => {
  const cfg = loadConfig(config({ veil: 200, sidebarVeil: -5, sidebarBlur: "wide", port: 70000, mobileList: false, mobileListBlur: 999, mobileListBackdrop: -1 }));
  assert.deepEqual([cfg.veil, cfg.sidebarVeil, cfg.sidebarBlur, cfg.port], [100, 0, 18, 65535]);
  assert.deepEqual([cfg.mobileList.enabled, cfg.mobileList.blur, cfg.mobileList.backdrop], [false, 60, 0]);
});

test("video files are described by type, size and digest", () => {
  const cfg = loadConfig(config({ video: path.join(samples, "sample-video.mp4"), mobileVideo: path.join(samples, "sample-video-mobile.mp4"), videoBreakpoint: 0 }));
  const desktop = fs.readFileSync(path.join(samples, "sample-video.mp4"));
  assert.equal(cfg.video.desktop.type, "video/mp4");
  assert.equal(cfg.video.desktop.size, desktop.length);
  assert.equal(cfg.video.desktop.sha256, crypto.createHash("sha256").update(desktop).digest("hex"));
  assert.equal(cfg.video.mobile.type, "video/mp4");
  assert.deepEqual([cfg.video.breakpoint, cfg.video.fadeMs, cfg.video.reducedMotion, cfg.video.blobRetry], [0, 600, "static", true]);
  const same = loadConfig(config({ mobileVideo: path.join(samples, "sample-video-mobile.mp4"), videoOnReducedMotion: "video", videoBlobRetry: false, videoFadeMs: 99999 }));
  assert.equal(same.video.desktop, null);
  assert.deepEqual([same.video.fadeMs, same.video.reducedMotion, same.video.blobRetry], [10000, "video", false]);
});

test("unknown keys are reported and ignored", () => {
  const cfg = loadConfig(config({ colour: "blue", patch: { tone: "warm" } }));
  assert.deepEqual(cfg.warnings, ['config.json: unknown key "colour" is ignored', 'config.json: unknown key "patch.tone" is ignored']);
});

test("settings that cannot be read stop with a clear message", () => {
  const cases = [
    ["{", /invalid JSON/],
    [{ video: path.join(samples, "notes.txt") }, /video: unsupported file type/],
    [{ video: path.join(samples, "missing.mp4") }, /video: file not found/],
    [{ image: "missing.jpg" }, /image: file not found/],
    [{ videoOnReducedMotion: "maybe" }, /videoOnReducedMotion/],
    [{ mobileList: "yes" }, /mobileList: expected true or false/],
    [{ patch: { script: "../m3-wallpaper.js" } }, /patch\.script/],
    [{ patch: { mediaUrl: "wallpapers" } }, /patch\.mediaUrl/],
    [{ patch: { dirs: [] } }, /patch\.dirs/],
    [{ patch: { attach: "inline" } }, /patch\.attach/],
    [{ patch: { file: "m3-wallpaper.js" } }, /patch\.file and patch\.script/],
    [{ patch: { page: "../index.html" } }, /patch\.page/],
    ["[]", /expected an object/],
  ];
  for (const [value, message] of cases) assert.throws(() => loadConfig(config(value)), message);
});

test("the shipped config.json loads", () => {
  const cfg = loadConfig(path.join(repo, "config.json"));
  assert.ok(cfg.image && fs.existsSync(cfg.image.file), "the default still image exists");
  for (const item of [cfg.video?.desktop, cfg.video?.mobile, cfg.poster].filter(Boolean)) assert.ok(fs.existsSync(item.file), item.file);
});
