import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { serve, sleep, waitFor } from "../harness.mjs";
import { makeRoot, repo, runDir, runPatch, writeConfig } from "../helpers.mjs";
import { changedRatio, decodePng, sample } from "../png.mjs";
import { alpha, browserOrSkip, covers, FACTS, pathOf } from "./support.mjs";

const PHONE = { width: 390, height: 844, mobile: true, scale: 2 };

async function pageSite(name, features) {
  const root = makeRoot(name, { stock: true });
  const config = writeConfig({ ...features, extra: { image: path.join(repo, "wallpaper.jpg") } });
  const result = runPatch(root, "apply", config);
  assert.equal(result.status, 0, JSON.stringify(result.report?.problem));
  const server = await serve(path.join(root, "apps/web/dist"));
  return { root, config, server };
}

async function playing(browser) {
  return waitFor(async () => (await browser.state())?.status === "playing" && (await browser.state()), { label: "the clip to play" });
}

test("page attach on a build without a wallpaper script: still image, veil, frosted sidebar and clip on a desktop window", async (t) => {
  const site = await pageSite("e2e-page-desktop", { video: true, list: true });
  const browser = await browserOrSkip(t, { name: "page-desktop" });
  if (!browser) return site.server.close();
  try {
    await browser.navigate(`${site.server.url}/`);
    const state = await playing(browser);
    assert.equal(pathOf(state.src), "/wallpapers/t3wp-video.mp4");
    await waitFor(async () => (await browser.evaluate(FACTS)).opacity === "1", { label: "the clip to fade in" });
    const facts = await browser.evaluate(FACTS);
    assert.ok(facts.still.endsWith('/wallpapers/t3wp-image.jpg")'), "the still image is painted from the placed file");
    assert.ok(facts.videos === 1 && facts.styles === 1);
    assert.equal(facts.sidebar, "blur(18px) saturate(1.15)");
    assert.ok(alpha(facts.canvas) < 1 && alpha(facts.canvas) > 0.5, "the canvas keeps a readable veil");
    const cover = covers(state, facts);
    assert.ok(cover.boxFillsWindow && cover.shownWidth >= cover.viewWidth - 0.5 && cover.shownHeight >= cover.viewHeight - 0.5);
    fs.mkdirSync(path.join(runDir, "evidence"), { recursive: true });
    const region = [0.36, 0.05, 0.98, 0.97];
    const first = sample(decodePng(await browser.screenshot(path.join(runDir, "evidence", "page-desktop-a.png"))), 24, 15, region);
    await sleep(900);
    const second = sample(decodePng(await browser.screenshot(path.join(runDir, "evidence", "page-desktop-b.png"))), 24, 15, region);
    const ratio = changedRatio(first, second);
    t.diagnostic(`changed pixel ratio between two screenshots: ${(ratio * 100).toFixed(1)}%`);
    assert.ok(ratio > 0.05, "the clip is visible above the still image");
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});

test("page attach on a phone-sized window: lighter clip, still image and translucent thread list", async (t) => {
  const site = await pageSite("e2e-page-phone", { video: true, list: true });
  const browser = await browserOrSkip(t, { ...PHONE, name: "page-phone" });
  if (!browser) return site.server.close();
  try {
    await browser.viewport(PHONE);
    await browser.navigate(`${site.server.url}/`);
    const state = await playing(browser);
    assert.equal(pathOf(state.src), "/wallpapers/t3wp-video-mobile.mp4");
    const closed = await browser.evaluate(FACTS);
    assert.ok(closed.still.endsWith('/wallpapers/t3wp-image.jpg")'));
    assert.equal(closed.wrapperOpacity, "1");
    await browser.click(...closed.trigger);
    await waitFor(async () => (await browser.evaluate(FACTS)).listOpen, { label: "the thread list to open" });
    await sleep(600);
    const open = await browser.evaluate(FACTS);
    assert.equal(alpha(open.listBackground), 0.55);
    assert.equal(open.listBlur, "blur(4px)");
    assert.equal(alpha(open.backdropBackground), 0.08);
    assert.equal(open.wrapperOpacity, "0");
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});
