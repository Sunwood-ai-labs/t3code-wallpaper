// Shared steps for the browser tests: build an app root, patch it, serve one folder, open a headless browser.
import assert from "node:assert/strict";
import path from "node:path";
import { launch, serve } from "../harness.mjs";
import { makeRoot, runPatch, writeConfig } from "../helpers.mjs";

export async function patchedSite(name, features) {
  const root = makeRoot(name);
  const config = writeConfig(features);
  const result = runPatch(root, "apply", config);
  assert.equal(result.status, 0, JSON.stringify(result.report));
  const server = await serve(path.join(root, "apps/web/dist"));
  return { root, config, server };
}

export async function browserOrSkip(t, options) {
  const browser = await launch(options).catch((error) => {
    if (error.code === "NO_BROWSER") return null;
    throw error;
  });
  if (!browser) {
    t.diagnostic("skipped: no Chromium-based browser found; set T3WP_TEST_BROWSER to run the browser tests");
    t.skip();
  }
  return browser;
}

export const FACTS = `(() => {
  const video = document.getElementById("t3wp-video");
  const rect = video ? video.getBoundingClientRect() : null;
  const css = (node) => (node ? getComputedStyle(node) : null);
  const v = css(video);
  const popup = document.querySelector('[data-mobile="true"][data-sidebar="sidebar"]');
  const backdrop = document.querySelector('[data-slot="sheet-backdrop"]');
  const wrapper = document.querySelector('[data-slot="sidebar-wrapper"]');
  return {
    styles: document.querySelectorAll("#t3wp-style").length,
    videos: document.querySelectorAll("video").length,
    muted: video?.muted, loop: video?.loop, playsInline: video?.playsInline,
    mutedAttribute: video?.hasAttribute("muted"), playsinlineAttribute: video?.hasAttribute("playsinline"),
    ariaHidden: video?.getAttribute("aria-hidden"),
    objectFit: v?.objectFit, objectPosition: v?.objectPosition, opacity: v?.opacity, pointerEvents: v?.pointerEvents, position: v?.position,
    zIndexVideo: v?.zIndex, zIndexStill: css(document.getElementById("m3-wp-layer-a"))?.zIndex,
    stillOpacity: css(document.getElementById("m3-wp-layer-a"))?.opacity,
    rect: rect ? [rect.left, rect.top, rect.width, rect.height] : null,
    viewport: [innerWidth, innerHeight],
    listOpen: popup.hasAttribute("data-open"),
    listBackground: css(popup).backgroundColor, listBlur: css(popup).backdropFilter,
    backdropBackground: css(backdrop).backgroundColor, backdropBlur: css(backdrop).backdropFilter,
    wrapperOpacity: css(wrapper).opacity,
    still: getComputedStyle(document.documentElement, "::before").backgroundImage,
    canvas: css(document.querySelector("main.relative")).backgroundColor,
    sidebar: css(document.querySelector('[data-slot="sidebar-inner"]')).backdropFilter,
    trigger: (() => { const r = document.querySelector('[data-slot="sidebar-trigger"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })(),
    close: (() => { const r = document.querySelector("[data-sheet-close]").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })(),
  };
})()`;

export function alpha(color) {
  const modern = /\/\s*([\d.]+)(%)?\s*\)$/.exec(color ?? "");
  if (modern) return Number(modern[1]) / (modern[2] ? 100 : 1);
  const legacy = /^rgba\(([^)]+)\)$/.exec(color ?? "");
  return legacy && legacy[1].split(",").length === 4 ? Number(legacy[1].split(",")[3]) : 1;
}

export const pathOf = (url) => new URL(url).pathname;

// Chromium lets muted clips autoplay even under its strictest policy flag, so the refusal is simulated the way
// iOS Low Power Mode or an enterprise policy behaves: play() rejects until the user has interacted.
export const REFUSAL = `(() => {
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    return navigator.userActivation.isActive ? play.call(this) : Promise.reject(new DOMException("blocked until the user interacts", "NotAllowedError"));
  };
})()`;

export function covers(state, facts) {
  const [left, top, width, height] = facts.rect;
  const [viewWidth, viewHeight] = facts.viewport;
  const scale = Math.max(viewWidth / state.videoWidth, viewHeight / state.videoHeight);
  return {
    boxFillsWindow: left === 0 && top === 0 && width === viewWidth && height === viewHeight,
    shownWidth: state.videoWidth * scale,
    shownHeight: state.videoHeight * scale,
    viewWidth,
    viewHeight,
  };
}
