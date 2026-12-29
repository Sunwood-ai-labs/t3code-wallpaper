import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { runDir, runPatch } from "../helpers.mjs";
import { serve, sleep, waitFor } from "../harness.mjs";
import { changedRatio, decodePng, sample } from "../png.mjs";
import { browserOrSkip, covers, FACTS, patchedSite, pathOf } from "./support.mjs";

test("desktop: the clip plays behind the app, covers the window and sits above the still images", async (t) => {
  const site = await patchedSite("e2e-desktop", { video: true, list: true });
  const browser = await browserOrSkip(t);
  if (!browser) return site.server.close();
  try {
    await browser.navigate(`${site.server.url}/`);
    const state = await waitFor(async () => (await browser.state())?.status === "playing" && (await browser.state()), { label: "the clip to play" });
    const facts = await browser.evaluate(FACTS);
    assert.equal(pathOf(state.src), "/wallpapers/t3wp-video.mp4");
    assert.equal(state.mobile, false);
    assert.ok(state.currentTime > 0, "playback moves");
    assert.equal(state.videoWidth, 1280);
    assert.equal(state.videoHeight, 720);
    assert.equal(facts.styles, 1, "one style element");
    assert.equal(facts.videos, 1, "one video element");
    assert.equal(facts.muted, true);
    assert.equal(facts.mutedAttribute, true);
    assert.equal(facts.playsInline, true);
    assert.equal(facts.playsinlineAttribute, true);
    assert.equal(facts.loop, true);
    assert.equal(facts.ariaHidden, "true");
    assert.equal(facts.objectFit, "cover");
    assert.equal(facts.objectPosition, "50% 50%");
    await waitFor(async () => (await browser.evaluate(FACTS)).opacity === "1", { label: "the clip to fade in" });
    assert.equal(facts.pointerEvents, "none");
    assert.equal(facts.position, "fixed");
    assert.ok(Number(facts.zIndexVideo) > Number(facts.zIndexStill), "the clip paints above the app's still images");
    const cover = covers(state, facts);
    assert.ok(cover.boxFillsWindow, "the video box fills the window");
    assert.ok(cover.shownWidth >= cover.viewWidth - 0.5 && cover.shownHeight >= cover.viewHeight - 0.5, "cover crops instead of letterboxing");
    fs.mkdirSync(path.join(runDir, "evidence"), { recursive: true });
    const first = sample(decodePng(await browser.screenshot(path.join(runDir, "evidence", "desktop-a.png"))), 24, 15, [0.36, 0.05, 0.98, 0.97]);
    await sleep(900);
    const second = sample(decodePng(await browser.screenshot(path.join(runDir, "evidence", "desktop-b.png"))), 24, 15, [0.36, 0.05, 0.98, 0.97]);
    const ratio = changedRatio(first, second);
    t.diagnostic(`changed pixel ratio between two screenshots: ${(ratio * 100).toFixed(1)}%`);
    assert.ok(ratio > 0.05, "the rendered pixels move with the clip");
    await waitFor(async () => (await browser.state()).currentTime < 0.5 && (await browser.state()).currentTime > 0, { timeout: 12000, label: "the loop to restart" });
    assert.equal((await browser.state()).status, "playing");
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});

test("a broken clip leaves the still images in place", async (t) => {
  const site = await patchedSite("e2e-broken", { video: true, mobile: false });
  const browser = await browserOrSkip(t);
  if (!browser) return site.server.close();
  try {
    await browser.navigate(`${site.server.url}/`);
    await waitFor(async () => (await browser.state())?.status === "playing", { label: "the clip to play" });
    const clip = path.join(site.root, "apps/web/dist/wallpapers/t3wp-video.mp4");
    fs.writeFileSync(clip, "this is not a video");
    await browser.navigate(`${site.server.url}/`);
    const state = await waitFor(async () => (await browser.state())?.status === "failed" && (await browser.state()), { label: "the failure state" });
    await waitFor(() => browser.evaluate("getComputedStyle(document.getElementById('m3-wp-layer-a')).opacity === '1'"), { label: "the still image to fade in" });
    const facts = await browser.evaluate(FACTS);
    assert.equal(state.status, "failed");
    assert.equal(facts.videos, 0, "the failed video element is gone");
    assert.equal(facts.styles, 1);
    assert.equal(facts.stillOpacity, "1", "the app's still image shows");
    assert.ok(site.server.requests.includes("/wallpapers/t3wp-video.mp4"), "the clip was requested");
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});

test("after restore the page loads without the wallpaper block", async (t) => {
  const site = await patchedSite("e2e-restored", { video: true, list: true });
  assert.equal(runPatch(site.root, "restore", site.config).status, 0);
  const browser = await browserOrSkip(t);
  if (!browser) return site.server.close();
  try {
    await browser.navigate(`${site.server.url}/`);
    await waitFor(() => browser.evaluate("!!document.getElementById('m3-wp-layer-a')?.classList.contains('is-active')"), { label: "the still image" });
    assert.equal(await browser.state(), null);
    const facts = await browser.evaluate(FACTS);
    assert.equal(facts.styles, 0);
    assert.equal(facts.videos, 0);
    assert.equal(facts.wrapperOpacity, "1");
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});

test("a server without byte-range support still plays the clip", async (t) => {
  const site = await patchedSite("e2e-no-range", { video: true, mobile: false });
  await site.server.close();
  const server = await serve(path.join(site.root, "apps/web/dist"), { range: false });
  const browser = await browserOrSkip(t);
  if (!browser) return server.close();
  try {
    await browser.navigate(`${server.url}/`);
    const state = await waitFor(async () => (await browser.state())?.status === "playing" && (await browser.state()), { label: "the clip to play" });
    assert.equal(pathOf(state.src), "/wallpapers/t3wp-video.mp4");
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await server.close();
  }
});

test("reduced motion keeps the still image without requesting a clip", async (t) => {
  const site = await patchedSite("e2e-reduced", { video: true, list: true });
  const browser = await browserOrSkip(t, { reducedMotion: true });
  if (!browser) return site.server.close();
  try {
    await browser.navigate(`${site.server.url}/`);
    await waitFor(() => browser.evaluate("getComputedStyle(document.getElementById('m3-wp-layer-a')).opacity === '1'"), { label: "the still image" });
    const state = await browser.state();
    assert.equal(state.reducedMotion, true);
    assert.equal(state.status, "reduced-motion");
    assert.equal((await browser.evaluate(FACTS)).videos, 0);
    assert.ok(!site.server.requests.some((url) => url.endsWith(".mp4")));
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});
