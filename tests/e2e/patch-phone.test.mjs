import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { runDir } from "../helpers.mjs";
import { sleep, waitFor } from "../harness.mjs";
import { alpha, browserOrSkip, covers, FACTS, patchedSite, pathOf, REFUSAL } from "./support.mjs";

const PHONE = { width: 390, height: 844, mobile: true, scale: 2 };
const shot = (name) => path.join(runDir, "evidence", name);

test("phone: the lighter clip plays and the thread list shows the wallpaper instead of the conversation", async (t) => {
  const site = await patchedSite("e2e-phone", { video: true, list: true });
  const browser = await browserOrSkip(t, { ...PHONE, name: "phone" });
  if (!browser) return site.server.close();
  try {
    fs.mkdirSync(path.join(runDir, "evidence"), { recursive: true });
    await browser.viewport(PHONE);
    await browser.navigate(`${site.server.url}/`);
    const state = await waitFor(async () => (await browser.state())?.status === "playing" && (await browser.state()), { label: "the phone clip to play" });
    assert.equal(state.mobile, true);
    assert.equal(pathOf(state.src), "/wallpapers/t3wp-video-mobile.mp4");
    assert.equal(state.videoWidth, 540);
    assert.equal(state.videoHeight, 960);
    assert.ok(!site.server.requests.includes("/wallpapers/t3wp-video.mp4"), "the large clip is never downloaded on a phone");
    const closed = await browser.evaluate(FACTS);
    const cover = covers(state, closed);
    assert.ok(cover.boxFillsWindow && cover.shownWidth >= cover.viewWidth - 0.5 && cover.shownHeight >= cover.viewHeight - 0.5);
    assert.equal(closed.listOpen, false);
    assert.equal(closed.wrapperOpacity, "1", "the conversation shows while the list is closed");
    await browser.screenshot(shot("phone-closed.png"));
    await browser.click(...closed.trigger);
    const open = await waitFor(async () => {
      const facts = await browser.evaluate(FACTS);
      return facts.listOpen && Math.abs(parseFloat(facts.wrapperOpacity)) === 0 && facts;
    }, { label: "the thread list to open" });
    await sleep(500);
    const settled = await browser.evaluate(FACTS);
    assert.equal(alpha(settled.listBackground), 0.55, "the list is 55% theme colour");
    assert.equal(settled.listBlur, "blur(4px)");
    assert.equal(alpha(settled.backdropBackground), 0.08, "the backdrop dims the wallpaper only slightly");
    assert.equal(settled.backdropBlur, "none", "the backdrop no longer blurs the wallpaper");
    assert.equal(settled.wrapperOpacity, "0", "the conversation behind the list is hidden");
    assert.equal(open.listOpen, true);
    await browser.screenshot(shot("phone-list-open.png"));
    await browser.click(...settled.close);
    await waitFor(async () => (await browser.evaluate(FACTS)).wrapperOpacity === "1", { label: "the conversation to return" });
    assert.equal((await browser.evaluate(FACTS)).listOpen, false);
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});

test("phone list only: the list styles apply without any clip", async (t) => {
  const site = await patchedSite("e2e-phone-list-only", { video: false, list: true });
  const browser = await browserOrSkip(t, { ...PHONE, name: "phone-list-only" });
  if (!browser) return site.server.close();
  try {
    await browser.viewport(PHONE);
    await browser.navigate(`${site.server.url}/`);
    await waitFor(() => browser.evaluate("!!document.getElementById('m3-wp-layer-a')?.classList.contains('is-active')"), { label: "the still image" });
    assert.equal((await browser.state()).status, "static");
    const closed = await browser.evaluate(FACTS);
    await browser.click(...closed.trigger);
    await waitFor(async () => (await browser.evaluate(FACTS)).listOpen, { label: "the thread list to open" });
    await sleep(500);
    const facts = await browser.evaluate(FACTS);
    assert.equal(facts.videos, 0);
    assert.equal(alpha(facts.listBackground), 0.55);
    assert.equal(alpha(facts.backdropBackground), 0.08);
    assert.equal(facts.wrapperOpacity, "0");
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});

test("video only: the thread list keeps the app's own styling", async (t) => {
  const site = await patchedSite("e2e-video-only", { video: true, mobile: true, list: false });
  const browser = await browserOrSkip(t, { ...PHONE, name: "video-only" });
  if (!browser) return site.server.close();
  try {
    await browser.viewport(PHONE);
    await browser.navigate(`${site.server.url}/`);
    await waitFor(async () => (await browser.state())?.status === "playing", { label: "the clip to play" });
    const closed = await browser.evaluate(FACTS);
    await browser.click(...closed.trigger);
    await waitFor(async () => (await browser.evaluate(FACTS)).listOpen, { label: "the thread list to open" });
    await sleep(500);
    const facts = await browser.evaluate(FACTS);
    assert.equal(alpha(facts.listBackground), 1, "the list stays opaque");
    assert.equal(facts.wrapperOpacity, "1", "the conversation stays visible behind the list");
    assert.equal(facts.videos, 1);
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});

test("when the browser refuses autoplay the still image stays until the first click", async (t) => {
  const site = await patchedSite("e2e-refused", { video: true, mobile: false, list: true });
  const browser = await browserOrSkip(t, { name: "refused" });
  if (!browser) return site.server.close();
  try {
    await browser.addInitScript(REFUSAL);
    await browser.navigate(`${site.server.url}/`);
    const state = await waitFor(async () => (await browser.state())?.status === "waiting-for-gesture" && (await browser.state()), { label: "the refused state" });
    assert.equal(state.armed, true, "a gesture listener is armed");
    await waitFor(() => browser.evaluate("getComputedStyle(document.getElementById('m3-wp-layer-a')).opacity === '1'"), { label: "the still image to fade in" });
    const waiting = await browser.evaluate(FACTS);
    assert.equal(waiting.opacity, "0", "the clip is hidden");
    assert.equal(waiting.stillOpacity, "1", "the still image shows instead");
    assert.equal(waiting.videos, 1);
    await sleep(800);
    assert.equal((await browser.state()).status, "waiting-for-gesture", "it does not retry by itself");
    await browser.click(waiting.viewport[0] / 2, waiting.viewport[1] - 60);
    await waitFor(async () => (await browser.state())?.status === "playing", { label: "the clip to resume" });
    await sleep(800);
    const playing = await browser.evaluate(FACTS);
    assert.equal(playing.opacity, "1");
    assert.equal((await browser.state()).armed, false);
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await site.server.close();
  }
});
