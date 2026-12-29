import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { serve, waitFor } from "../harness.mjs";
import { makeRoot, repo, runDir, tree, writeConfig } from "../helpers.mjs";
import { FACTS, browserOrSkip, REFUSAL } from "./support.mjs";

const PAGE = `(async () => {
  const canvas = getComputedStyle(document.querySelector("main.relative"));
  return {
    canvas: canvas.backgroundColor,
    before: getComputedStyle(document.documentElement, "::before").backgroundImage,
    oldFetch: globalThis.__oldVideo ? await fetch(globalThis.__oldVideo).then(() => "alive", () => "revoked") : "none",
    appliedAt: globalThis.__t3wp ? globalThis.__t3wp.appliedAt : null,
  };
})()`;

function runInject(port, config, ...flags) {
  const result = spawnSync(process.execPath, [path.join(repo, "inject.mjs"), "--port", String(port), "--config", config, ...flags], { encoding: "utf8", timeout: 60000 });
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

async function stockPage(t, name, { refusal = false } = {}) {
  const root = makeRoot(name, { stock: true });
  const server = await serve(path.join(root, "apps/web/dist"));
  const browser = await browserOrSkip(t, { name });
  if (!browser) {
    await server.close();
    return null;
  }
  if (refusal) await browser.addInitScript(REFUSAL);
  await browser.navigate(`${server.url}/`);
  return { root, server, browser };
}

test("inject: apply, re-apply and restore on the running page without touching files", async (t) => {
  const open = await stockPage(t, "inject");
  if (!open) return;
  const { root, server, browser } = open;
  const config = writeConfig({ video: true, list: true, extra: { image: path.join(repo, "wallpaper.jpg") } });
  try {
    const before = tree(root);
    const baseline = await browser.evaluate(PAGE);
    assert.equal(baseline.before, "none");
    const first = runInject(browser.port, config);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /^applied: http:\/\/127\.0\.0\.1:\d+\/ \(video: desktop, playing\)$/);
    const state = await browser.state();
    assert.equal(state.status, "playing");
    assert.equal(state.src, "blob:");
    const facts = await browser.evaluate(FACTS);
    const page = await browser.evaluate(PAGE);
    assert.equal(facts.styles, 1);
    assert.equal(facts.videos, 1);
    assert.equal(facts.objectFit, "cover");
    assert.match(page.before, /^url\("data:image\/jpeg;base64,/);
    assert.notEqual(page.canvas, baseline.canvas, "the veil replaces the opaque canvas");
    await browser.evaluate("globalThis.__oldVideo = document.querySelector('video').currentSrc");
    const second = runInject(browser.port, config);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /applied: .*\(video: desktop, playing\)/);
    const reapplied = await browser.evaluate(PAGE);
    assert.ok(reapplied.appliedAt > page.appliedAt, "a fresh instance replaced the old one");
    assert.equal(await reapplied.oldFetch, "revoked", "the previous clip data is released");
    const again = await browser.evaluate(FACTS);
    assert.deepEqual([again.styles, again.videos], [1, 1]);
    const check = runInject(browser.port, config, "--check");
    assert.equal(check.status, 0);
    assert.match(check.stdout, /"status":"playing"/);
    const restored = runInject(browser.port, config, "--restore");
    assert.equal(restored.status, 0, restored.stderr);
    assert.match(restored.stdout, /^restored: http/);
    assert.equal(await browser.state(), null);
    const clean = await browser.evaluate(PAGE);
    const cleanFacts = await browser.evaluate(FACTS);
    assert.equal(cleanFacts.styles + cleanFacts.videos, 0);
    assert.equal(clean.before, "none");
    assert.equal(clean.canvas, baseline.canvas, "the page is back to its original colours");
    const twice = runInject(browser.port, config, "--restore");
    assert.equal(twice.status, 0);
    assert.match(twice.stdout, /^not applied: http/);
    assert.deepEqual(tree(root), before, "inject mode leaves every file as it was");
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await server.close();
  }
});

test("inject: refused autoplay reports a waiting clip and a key press starts it", async (t) => {
  const open = await stockPage(t, "inject-refused", { refusal: true });
  if (!open) return;
  const { server, browser } = open;
  const config = writeConfig({ video: true, mobile: false, list: false });
  try {
    const result = runInject(browser.port, config);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\(video: desktop, waiting for a click or key press\)/);
    assert.equal((await browser.state()).status, "waiting-for-gesture");
    assert.equal((await browser.evaluate(FACTS)).opacity, "0");
    await browser.pressEnter();
    await waitFor(async () => (await browser.state())?.status === "playing", { label: "the clip to start on a key press" });
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await server.close();
  }
});

test("inject: a phone-sized window gets the lighter clip", async (t) => {
  const open = await stockPage(t, "inject-phone", { width: 390, height: 844, name: "inject-phone" });
  if (!open) return;
  const { server, browser } = open;
  const config = writeConfig({ video: true, list: true });
  try {
    await browser.viewport({ width: 390, height: 844, mobile: true, scale: 2 });
    const result = runInject(browser.port, config);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\(video: mobile, playing\)/);
    const state = await browser.state();
    assert.equal(state.mobile, true);
    assert.deepEqual([state.videoWidth, state.videoHeight], [540, 960]);
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await server.close();
  }
});

test("inject: the shipped config applies the still image and the phone list only", async (t) => {
  const open = await stockPage(t, "inject-default");
  if (!open) return;
  const { server, browser } = open;
  try {
    const result = runInject(browser.port, path.join(repo, "config.json"));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\(video: off\)/);
    assert.equal((await browser.state()).status, "static");
    const facts = await browser.evaluate(FACTS);
    assert.equal(facts.videos, 0);
    assert.equal(facts.styles, 1);
    assert.match((await browser.evaluate(PAGE)).before, /^url\("data:image\/jpeg;base64,/);
    assert.match(await browser.evaluate("document.getElementById('t3wp-style').textContent"), /body:has\(\[data-mobile="true"\]/);
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await server.close();
  }
});

test("inject: a clip that cannot be decoded leaves the image in place", async (t) => {
  const open = await stockPage(t, "inject-broken");
  if (!open) return;
  const { server, browser } = open;
  const clip = path.join(runDir, "user media", "broken clip.mp4");
  fs.mkdirSync(path.dirname(clip), { recursive: true });
  fs.writeFileSync(clip, "this is not a video");
  const config = writeConfig({ list: false, extra: { video: clip, image: path.join(repo, "wallpaper.jpg") } });
  try {
    const result = runInject(browser.port, config);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\(video: failed, showing the image\)/);
    assert.equal((await browser.state()).status, "failed");
    assert.equal((await browser.evaluate(FACTS)).videos, 0);
    assert.match((await browser.evaluate(PAGE)).before, /^url\("data:image\/jpeg;base64,/);
  } finally {
    assert.ok(await browser.close(), "the browser exits");
    await server.close();
  }
});
