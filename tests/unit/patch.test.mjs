import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { makeRoot, repo, runDir, runPatch, states, targets, tree, writeConfig } from "../helpers.mjs";

const ALL = (state) => (result) => assert.deepEqual(states(result), targets.map(() => state));
const scripts = (root) => targets.map((relative) => path.join(root, relative, "m3-wallpaper.js"));
const added = (root) => Object.keys(tree(root)).filter((file) => file.includes("t3wp-"));

for (const [label, features] of Object.entries({
  "video only": { video: true, list: false },
  "phone list only": { video: false, list: true },
  "video and phone list": { video: true, list: true },
})) {
  test(`apply, check, re-apply and restore with ${label}`, () => {
    const root = makeRoot(label);
    const config = writeConfig(features);
    const before = tree(root);
    const first = runPatch(root, "apply", config);
    ALL("applied")(first);
    assert.equal(first.status, 0);
    ALL("applied")(runPatch(root, "check", config));
    const applied = tree(root);
    if (features.video) assert.deepEqual(added(root).sort(), targets.flatMap((dir) => ["t3wp-video-mobile.mp4", "t3wp-video.mp4"].map((name) => `${dir}/wallpapers/${name}`)).sort());
    else assert.deepEqual(added(root), []);
    const again = runPatch(root, "apply", config);
    ALL("unchanged")(again);
    assert.equal(again.status, 0);
    assert.deepEqual(tree(root), applied, "re-apply writes nothing");
    const restored = runPatch(root, "restore", config);
    ALL("restored")(restored);
    assert.equal(restored.status, 0);
    assert.deepEqual(tree(root), before, "restore returns every file byte for byte");
    assert.equal(runPatch(root, "check", config).status, 0);
    ALL("not applied")(runPatch(root, "check", config));
    ALL("not applied")(runPatch(root, "restore", config));
  });
}

test("features can be switched on and off in place", () => {
  const root = makeRoot("switch");
  const before = tree(root);
  const video = writeConfig({ video: true, mobile: false, poster: true });
  const both = writeConfig({ video: true, list: true });
  const list = writeConfig({ list: true });
  ALL("applied")(runPatch(root, "apply", video));
  ALL("stale")(runPatch(root, "check", both));
  assert.equal(runPatch(root, "check", both).status, 1);
  ALL("applied")(runPatch(root, "apply", both));
  ALL("unchanged")(runPatch(root, "apply", both));
  ALL("applied")(runPatch(root, "apply", list));
  assert.deepEqual(added(root), [], "clips and poster are removed when the config no longer lists them");
  ALL("restored")(runPatch(root, "restore", list));
  assert.deepEqual(tree(root), before);
});

test("a changed setting is reported as stale and applied on the next run", () => {
  const root = makeRoot("stale");
  const first = writeConfig({ list: true, extra: { mobileListVeil: 55 } });
  const second = writeConfig({ list: true, extra: { mobileListVeil: 40 } });
  ALL("applied")(runPatch(root, "apply", first));
  ALL("applied")(runPatch(root, "check", first));
  const stale = runPatch(root, "check", second);
  ALL("stale")(stale);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /run apply again/);
  ALL("applied")(runPatch(root, "apply", second));
  assert.ok(/var\(--background\)\) 40%,transparent\)!important/.test(fs.readFileSync(scripts(root)[1], "utf8")), "new value is in the block");
  ALL("restored")(runPatch(root, "restore", second));
});

test("a script another video patch already touched is left alone", () => {
  const root = makeRoot("foreign");
  fs.appendFileSync(scripts(root)[0], 'v.className = "m3-wp-layer m3-wp-video";\n');
  const before = tree(root);
  const config = writeConfig({ video: true, list: true });
  const apply = runPatch(root, "apply", config);
  assert.equal(apply.status, 1);
  assert.deepEqual(states(apply), ["blocked", "not written", "not written"]);
  assert.deepEqual(tree(root), before, "nothing is written when one folder is blocked");
  assert.match(apply.stderr, /another video wallpaper patch/);
  assert.deepEqual(states(runPatch(root, "restore", config)), ["blocked", "not applied", "not applied"]);
});

test("restore keeps a clip that was replaced after the patch", () => {
  const root = makeRoot("replaced");
  const config = writeConfig({ video: true, mobile: false });
  ALL("applied")(runPatch(root, "apply", config));
  const clip = path.join(root, targets[2], "wallpapers", "t3wp-video.mp4");
  fs.writeFileSync(clip, "user file");
  assert.equal(runPatch(root, "check", config).status, 1);
  const restored = runPatch(root, "restore", config);
  assert.equal(restored.status, 0);
  assert.equal(fs.readFileSync(clip, "utf8"), "user file");
  assert.match(restored.report.results[2].notes.join(" "), /kept t3wp-video\.mp4/);
  assert.match(fs.readFileSync(scripts(root)[2], "utf8"), /copy 2$/);
});

test("restore removes only the block when the script changed elsewhere", () => {
  const root = makeRoot("edited");
  const config = writeConfig({ list: true });
  ALL("applied")(runPatch(root, "apply", config));
  const script = scripts(root)[1];
  fs.writeFileSync(script, "// edited by hand\r\n" + fs.readFileSync(script, "utf8"));
  assert.equal(runPatch(root, "check", config).status, 1);
  const blocked = runPatch(root, "apply", config);
  assert.equal(blocked.status, 1);
  assert.equal(states(blocked)[1], "blocked");
  const restored = runPatch(root, "restore", config);
  assert.equal(restored.status, 0);
  const text = fs.readFileSync(script, "utf8");
  assert.match(text, /^\/\/ edited by hand/);
  assert.match(text, /copy 1$/);
  assert.doesNotMatch(text, /t3code-wallpaper/);
});

test("a media folder that did not exist is created and removed again", () => {
  const root = makeRoot("media-folder");
  const config = writeConfig({ video: true, mobile: false, extra: { patch: { mediaUrl: "/media/wallpapers" } } });
  ALL("applied")(runPatch(root, "apply", config));
  assert.ok(fs.existsSync(path.join(root, targets[0], "media", "wallpapers", "t3wp-video.mp4")));
  ALL("unchanged")(runPatch(root, "apply", config));
  ALL("restored")(runPatch(root, "restore", config));
  assert.ok(!fs.existsSync(path.join(root, targets[0], "media")));
});

test("custom folders and script name", () => {
  const root = makeRoot("custom", { script: "loop.js" });
  const config = writeConfig({ list: true, extra: { patch: { dirs: ["apps/web/dist"], script: "loop.js" } } });
  assert.deepEqual(states(runPatch(root, "apply", config)), ["applied"]);
  assert.match(fs.readFileSync(path.join(root, "apps/web/dist/loop.js"), "utf8"), /t3code-wallpaper:v1/);
  assert.deepEqual(states(runPatch(root, "restore", config)), ["restored"]);
});

test("dry run reports the plan and writes nothing", () => {
  const root = makeRoot("dry-run");
  const before = tree(root);
  const config = writeConfig({ video: true, list: true });
  const result = runPatch(root, "apply", config, "--dry-run");
  ALL("applied")(result);
  assert.equal(result.status, 0);
  assert.ok(result.report.results.every((row) => row.notes.includes("dry run: nothing written")));
  assert.deepEqual(tree(root), before);
});

test("nothing to apply and usage errors exit with 1", () => {
  const root = makeRoot("nothing");
  assert.equal(runPatch(root, "apply", writeConfig({})).status, 1);
  assert.equal(runPatch(root, "apply", path.join(runDir, "missing.json")).status, 1);
  assert.equal(runPatch(root, "dance", writeConfig({ list: true })).status, 1);
  assert.equal(runPatch(path.join(runDir, "no-such-root"), "apply", writeConfig({ list: true })).status, 1);
});

test("the block runs, exposes its API and carries no local path", () => {
  const root = makeRoot("block");
  ALL("applied")(runPatch(root, "apply", writeConfig({ video: true, list: true, poster: true })));
  const script = fs.readFileSync(scripts(root)[0], "utf8");
  const block = script.slice(script.indexOf("\n/* t3code-wallpaper:v1"));
  const body = block.slice(block.indexOf("*/\n") + 3);
  assert.doesNotMatch(block, /(?:^|[^A-Za-z])[A-Za-z]:[\\/]|\/Users\/|\/home\/|AppData|roots|configs/);
  assert.match(block, /"url":"\/wallpapers\/t3wp-video\.mp4"/);
  assert.match(body, /playsinline/);
  assert.match(body, /object-fit:cover/);
  assert.ok(!script.includes(repo));
  assert.ok(!script.includes(".t3wp-tmp"));
  const element = () => ({
    parentNode: null,
    style: {},
    classList: { add() {}, remove() {} },
    setAttribute() {},
    getAttribute: () => null,
    removeAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    load() {},
    play: () => Promise.resolve(),
    appendChild(child) {
      child.parentNode = this;
      return child;
    },
    removeChild(child) {
      child.parentNode = null;
      return child;
    },
  });
  const nodes = [];
  const sandbox = vm.createContext({
    console,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    document: {
      visibilityState: "visible",
      addEventListener() {},
      removeEventListener() {},
      createElement: () => { const node = element(); nodes.push(node); return node; },
      head: element(),
      documentElement: element(),
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  vm.runInContext(body, sandbox);
  assert.equal(typeof sandbox.__t3wp?.dispose, "function", "the block calls the runtime");
  assert.equal(sandbox.__t3wp.state().status, "loading");
  assert.equal(sandbox.__t3wp.state().variant, "desktop");
  assert.equal(sandbox.__t3wp.options.mobileList, true);
  sandbox.__t3wp.dispose();
  assert.equal(sandbox.__t3wp, undefined);
  assert.deepEqual(nodes.filter((node) => node.parentNode), [], "dispose removes what it added");
});

test("user clips at absolute paths outside the repository are copied by content", () => {
  const root = makeRoot("user-media");
  const userDir = path.join(runDir, "user media");
  fs.mkdirSync(userDir, { recursive: true });
  const desktop = path.join(userDir, "My Clip.MP4");
  const mobile = path.join(userDir, "phone clip.mp4");
  fs.copyFileSync(path.join(repo, "samples/sample-video-mobile.mp4"), desktop);
  fs.copyFileSync(path.join(repo, "samples/sample-video.mp4"), mobile);
  const config = writeConfig({ extra: { video: desktop, mobileVideo: mobile } });
  ALL("applied")(runPatch(root, "apply", config));
  assert.deepEqual(fs.readFileSync(path.join(root, targets[0], "wallpapers/t3wp-video.mp4")), fs.readFileSync(desktop));
  assert.deepEqual(fs.readFileSync(path.join(root, targets[0], "wallpapers/t3wp-video-mobile.mp4")), fs.readFileSync(mobile));
  ALL("applied")(runPatch(root, "check", config));
  ALL("restored")(runPatch(root, "restore", config));
});

test("plain output names each folder, its state and the features", () => {
  const root = makeRoot("text-output");
  const config = writeConfig({ video: true, mobile: false, poster: true, list: true });
  const run = (mode) => spawnSync(process.execPath, [path.join(repo, "patch.mjs"), root, mode, "--config", config], { encoding: "utf8", timeout: 30000 });
  const applied = run("apply");
  assert.equal(applied.status, 0);
  for (const relative of targets) assert.ok(applied.stdout.includes(`${relative}: applied (video desktop only, poster, phone list)`));
  assert.ok(run("apply").stdout.includes(": unchanged (video desktop only, poster, phone list)"));
  assert.ok(run("restore").stdout.includes(": restored (original script and added files are back to their pre-patch state)"));
});
