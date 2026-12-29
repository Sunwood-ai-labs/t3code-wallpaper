// Renders the README screenshots with the bundled test page in a headless Chromium-based browser.
// Run from the repository root: node tools/capture-screenshots.mjs   (set T3WP_TEST_BROWSER if none is found)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../lib/config.mjs";
import { runPatch } from "../lib/patch-core.mjs";
import { FACTS } from "../tests/e2e/support.mjs";
import { launch, serve, sleep, waitFor } from "../tests/harness.mjs";
import { repo, runDir, site } from "../tests/helpers.mjs";

const target = path.join(runDir, "capture-root", "apps", "web", "dist");
fs.mkdirSync(target, { recursive: true });
for (const entry of fs.readdirSync(site)) {
  if (!entry.startsWith("m3-wallpaper")) fs.copyFileSync(path.join(site, entry), path.join(target, entry));
}
const index = path.join(target, "index.html");
fs.writeFileSync(index, fs.readFileSync(index, "utf8").replace(/^.*m3-wallpaper.*\n/gm, ""));
const config = path.join(runDir, "capture-config.json");
fs.writeFileSync(
  config,
  JSON.stringify({
    image: path.join(repo, "wallpaper.jpg"),
    video: path.join(repo, "samples", "sample-video.mp4"),
    mobileVideo: path.join(repo, "samples", "sample-video-mobile.mp4"),
    patch: { dirs: ["apps/web/dist"] },
  }),
);
const result = runPatch({ root: path.join(runDir, "capture-root"), mode: "apply", cfg: loadConfig(config) });
if (result.problem) throw new Error(result.problem);

const server = await serve(target);
const browser = await launch({ name: "capture" });
const shot = async (file) => {
  const png = await browser.screenshot(path.join(repo, "docs", file));
  console.log(`docs/${file} ${png.length} bytes`);
};
try {
  await browser.navigate(`${server.url}/`);
  await waitFor(async () => (await browser.state())?.status === "playing", { label: "the clip to play" });
  await waitFor(async () => (await browser.evaluate(FACTS)).opacity === "1", { label: "the clip to fade in" });
  await sleep(2200);
  await shot("screenshot-video-desktop.png");
  await browser.viewport({ width: 390, height: 844, mobile: true, scale: 2 });
  await browser.navigate(`${server.url}/`);
  await waitFor(async () => (await browser.state())?.status === "playing", { label: "the phone clip to play" });
  const facts = await browser.evaluate(FACTS);
  await browser.click(...facts.trigger);
  await waitFor(async () => (await browser.evaluate(FACTS)).listOpen, { label: "the thread list to open" });
  await sleep(1200);
  await shot("screenshot-phone-list.png");
} finally {
  await browser.close();
  await server.close();
}
