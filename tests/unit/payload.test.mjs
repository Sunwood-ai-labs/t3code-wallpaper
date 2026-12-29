import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../../lib/config.mjs";
import {
  buildInjectOptions,
  buildMobileListCss,
  buildPatchPlan,
  buildStaticCss,
  buildVideoCss,
  imageDataUri,
  RUNTIME_VERSION,
  runtimeSource,
} from "../../lib/payload.mjs";
import { repo, runDir, samples } from "../helpers.mjs";

const cfg = loadConfig(path.join(repo, "config.json"));
const withVideo = loadConfig(writeJson({
  image: path.join(repo, "wallpaper.jpg"),
  video: path.join(samples, "sample-video.mp4"),
  mobileVideo: path.join(samples, "sample-video-mobile.mp4"),
  poster: path.join(samples, "sample-poster.jpg"),
}));
const digest = { sha256: "a".repeat(64), bytes: 10 };

function writeJson(value) {
  const dir = path.join(runDir, "payload-configs");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "config.json");
  fs.writeFileSync(file, JSON.stringify(value));
  return file;
}

test("still image CSS keeps the veil, the readable canvas and the frosted sidebar", () => {
  const css = buildStaticCss({ ...cfg, veil: 66.5, sidebar: true, sidebarVeil: 40, sidebarBlur: 0 }, "data:image/png;base64,AAAA");
  assert.match(css, /background:url\("data:image\/png;base64,AAAA"\) center\/cover no-repeat/);
  assert.match(css, /main\.relative\{[^}]*color-mix\(in oklab,var\(--app-theme-canvas,var\(--background\)\) 66\.5%,transparent\)!important\}/);
  assert.ok(css.includes('[data-slot="sidebar-inner"]{background-image:none!important;background-color:color-mix(in oklab,var(--app-theme-canvas,var(--background)) 40%,transparent)!important;-webkit-backdrop-filter:blur(0px) saturate(1.15);backdrop-filter:blur(0px) saturate(1.15)}'));
  const plain = buildStaticCss({ ...cfg, sidebar: false }, "");
  assert.ok(!plain.includes("sidebar-inner"));
  assert.ok(!plain.includes("html::before"));
  for (const text of [css, plain, buildVideoCss(withVideo, true), buildMobileListCss({ mobileList: { enabled: true, veil: 55, blur: 4, backdrop: 8, hideBehind: true } })]) {
    assert.equal(text.split("{").length, text.split("}").length, "every rule is closed");
  }
});

test("runtime CSS keeps the clip behind the app, covering the window", () => {
  const css = buildVideoCss(withVideo, true);
  assert.match(css, /\.t3wp-video\{position:fixed;inset:0;z-index:-1;pointer-events:none;width:100%;height:100%;object-fit:cover;object-position:center;opacity:0;transition:opacity 600ms ease\}/);
  assert.match(css, /\.m3-wp-layer:not\(\.t3wp-video\)\{z-index:-2\}/);
  assert.ok(!buildVideoCss(withVideo, false).includes("m3-wp-layer"));
});

test("phone list CSS follows the settings", () => {
  const css = buildMobileListCss({ mobileList: { enabled: true, veil: 61.5, blur: 7, backdrop: 12, hideBehind: true } });
  assert.match(css, /\[data-mobile="true"\]\[data-sidebar="sidebar"\]\{background-color:color-mix\(in srgb,var\(--sidebar,var\(--background\)\) 61\.5%,transparent\)!important;-webkit-backdrop-filter:blur\(7px\);backdrop-filter:blur\(7px\)\}/);
  assert.ok(css.includes('[data-slot="sheet-backdrop"]:has(+ [data-slot="sheet-viewport"] [data-mobile="true"][data-sidebar="sidebar"]){background:rgb(0 0 0 / 12%)!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}'));
  assert.match(css, /body:has\(\[data-mobile="true"\]\[data-sidebar="sidebar"\]\[data-open\]\) \[data-slot="sidebar-wrapper"\]\{opacity:0\}/);
  assert.ok(!buildMobileListCss({ mobileList: { enabled: true, veil: 55, blur: 4, backdrop: 8, hideBehind: false } }).includes("opacity"));
});

test("the runtime source is one function expression that is called with options", () => {
  const source = runtimeSource();
  assert.match(source, /^\(function \(t3wpOptions, t3wpVideoData\) \{/);
  assert.match(source, /\}\)\n$/);
  for (const needle of ['setAttribute("muted", "")', 'setAttribute("playsinline", "")', "v.loop =", '"pointerup", "touchend", "keydown"', "URL.revokeObjectURL", "v.error.code", 'setAttribute("disableremoteplayback", "")']) {
    assert.ok(source.includes(needle), needle);
  }
  assert.doesNotThrow(() => new Function(source));
});

test("inject options carry the image and only the clip the page needs", () => {
  const desktop = buildInjectOptions(withVideo, "desktop");
  assert.match(desktop.css, /data:image\/jpeg;base64,/);
  assert.match(desktop.css, /\.t3wp-video\{/);
  assert.equal(desktop.mobileList, true);
  assert.equal(desktop.video.desktop.type, "video/mp4");
  assert.equal(desktop.video.desktop.url, undefined);
  assert.equal(desktop.video.mobile, null);
  assert.equal(desktop.poster.url.slice(0, 22), "data:image/jpeg;base64");
  const mobile = buildInjectOptions(withVideo, "mobile");
  assert.equal(mobile.video.desktop, null);
  assert.equal(mobile.video.mobile.type, "video/mp4");
  const off = buildInjectOptions(withVideo, "none");
  assert.deepEqual([off.video.desktop, off.video.mobile], [null, null]);
  const none = buildInjectOptions(cfg, "desktop");
  assert.equal(none.video, null);
  assert.ok(JSON.stringify(none).includes(".t3wp-video{"));
  assert.ok(!JSON.stringify(none).includes('"video":{'), "no clip descriptors without a video setting");
  assert.doesNotThrow(() => new Function(`return (${runtimeSource()})(${JSON.stringify(desktop)}, "")`));
});

test("patch plan is a marked, self-describing block", () => {
  const first = buildPatchPlan(withVideo, digest, false);
  const again = buildPatchPlan(withVideo, digest, false);
  assert.equal(first.block, again.block);
  assert.ok(first.block.startsWith(`\n/* t3code-wallpaper:v${RUNTIME_VERSION} {"pristine":{"sha256":"${"a".repeat(64)}","bytes":10},"createdDirs":0,"files":[`));
  assert.ok(first.block.endsWith(`\n/* /t3code-wallpaper:v${RUNTIME_VERSION} */\n`));
  assert.deepEqual(
    first.header.files.map((file) => file.path),
    ["wallpapers/t3wp-video.mp4", "wallpapers/t3wp-video-mobile.mp4", "wallpapers/t3wp-poster.jpg"],
  );
  assert.equal(first.files.length, 3);
  assert.equal(first.options.video.desktop.url, "/wallpapers/t3wp-video.mp4");
  assert.equal(first.options.video.mobile.url, "/wallpapers/t3wp-video-mobile.mp4");
  assert.equal(first.options.poster.url, "/wallpapers/t3wp-poster.jpg");
  assert.match(first.options.css, /\.m3-wp-layer:not\(\.t3wp-video\)\{z-index:-2\}/);
  assert.equal(buildPatchPlan(withVideo, digest, 3).header.createdDirs, 3);
  const listOnly = buildPatchPlan(loadConfig(path.join(repo, "config.json")), digest, false);
  assert.equal(listOnly.options.video, null);
  assert.deepEqual(listOnly.files, []);
});

test("image data URI follows the file type", () => {
  const image = { file: path.join(repo, "wallpaper.jpg") };
  assert.match(imageDataUri(image), /^data:image\/jpeg;base64,\/9j\//);
});
