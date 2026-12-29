// The pre-flight guard. Link, hard-link and inspection failures are simulated through injected metadata: creating
// real links is not allowed in this repository's tests, so these cases prove the decision logic, not the OS.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../../lib/config.mjs";
import { runPatch } from "../../lib/patch-core.mjs";
import { inspectWrites, nativeIO, posixAttributes } from "../../lib/safety.mjs";
import { makeRoot, runDir, targets, tree, writeConfig, testBasePath } from "../helpers.mjs";

const REPARSE_POINT = 0x400;
const fold = (file) => path.resolve(file).toLowerCase();
const hit = (list, file) => (list ?? []).some((item) => fold(item) === fold(file));

function simulated(overrides = {}) {
  return {
    lstat(file) {
      if (hit(overrides.unreadable, file)) throw Object.assign(new Error("denied"), { code: "EACCES" });
      const stat = nativeIO.lstat(file);
      if (hit(overrides.hardlink, file)) stat.nlink = 3n;
      return stat;
    },
    realpath(file) {
      if (hit(overrides.redirect, file)) return path.join(path.dirname(path.dirname(file)), "elsewhere", path.basename(file));
      return nativeIO.realpath(file);
    },
    attributes(files) {
      if (overrides.attributesUnavailable) throw new Error("attribute query failed (exit 1)");
      const flags = nativeIO.attributes(files);
      for (const file of files) {
        if (hit(overrides.reparse, file)) flags.set(file, (flags.get(file) ?? 0) | REPARSE_POINT);
        if (hit(overrides.noAttributes, file)) flags.set(file, null);
      }
      return flags;
    },
  };
}

const applyBoth = () => writeConfig({ video: true, list: true, poster: true });
const noTemp = (root) => Object.keys(tree(root)).filter((file) => file.includes(".t3wp-tmp"));

function refused(name, overridesOf, { mode = "apply", prepare, leftover = [] } = {}) {
  const root = makeRoot(`guard-${name}`);
  const config = applyBoth();
  prepare?.(root, config);
  const before = tree(root);
  const result = runPatch({ root, mode, cfg: loadConfig(config), io: simulated(overridesOf(root)) });
  assert.ok(result.problem, `${name}: the run is refused`);
  assert.ok(result.refusals.length > 0, `${name}: at least one path is refused`);
  assert.deepEqual(tree(root), before, `${name}: not one file changes`);
  assert.deepEqual(
    Object.keys(tree(root)).filter((file) => file.includes(".t3wp-tmp") && !leftover.includes(file)),
    [],
    `${name}: no temporary file is left behind`,
  );
  assert.ok(result.rows.filter((row) => row.writes.length).every((row) => row.state === "not written"), `${name}: every folder reports not written`);
  return result;
}

test("guard refuses a reparse point on the app root, above it, inside it and on the target itself", () => {
  for (const [label, pick] of Object.entries({
    root: (dir) => dir,
    "an ancestor above the root": (dir) => path.dirname(dir),
    "a folder inside the root": (dir) => path.join(dir, "apps", "web"),
    "the media folder": (dir) => path.join(dir, targets[1], "wallpapers"),
    "the script itself": (dir) => path.join(dir, targets[1], "m3-wallpaper.js"),
  })) {
    const result = refused(`reparse-${label}`, (dir) => ({ reparse: [pick(dir)] }));
    assert.ok(result.refusals.some((item) => /reparse point/.test(item.reason)), `${label}: reported as a reparse point`);
  }
});

test("guard refuses hard links, redirects, unreadable paths and unknown attributes", () => {
  const cases = {
    hardlink: [(dir) => ({ hardlink: [path.join(dir, targets[0], "m3-wallpaper.js")] }), /hard links/],
    redirect: [(dir) => ({ redirect: [path.join(dir, targets[0], "wallpapers")] }), /another location/],
    unreadable: [(dir) => ({ unreadable: [path.join(dir, targets[0], "m3-wallpaper.js")] }), /cannot be inspected/],
    "unknown attributes": [(dir) => ({ noAttributes: [path.join(dir, targets[0], "m3-wallpaper.js")] }), /no file attributes returned/],
    "attribute query failure": [() => ({ attributesUnavailable: true }), /attribute query failed/],
  };
  for (const [label, [overridesOf, reason]] of Object.entries(cases)) {
    const result = refused(`metadata-${label}`, overridesOf);
    assert.ok(result.refusals.some((item) => reason.test(item.reason)), `${label}: ${result.refusals.map((item) => item.reason).join("; ")}`);
  }
});

test("guard refuses a leftover temporary file instead of overwriting it", () => {
  const leftover = `${targets[1]}/m3-wallpaper.js.t3wp-tmp`;
  const result = refused("leftover-temp", () => ({}), {
    leftover: [leftover],
    prepare: (dir) => fs.writeFileSync(path.join(dir, leftover), "old temporary content"),
  });
  assert.ok(result.refusals.some((item) => /already exists/.test(item.reason)));
});

test("guard refuses a target folder outside the app root", () => {
  const root = makeRoot("guard-outside");
  const outside = makeRoot("guard-outside-neighbour");
  const before = tree(outside);
  const config = writeConfig({ list: true, extra: { patch: { dirs: ["../guard-outside-neighbour/apps/web/public"] } } });
  const result = runPatch({ root, mode: "apply", cfg: loadConfig(config), io: simulated() });
  assert.match(result.problem, /outside the app root/);
  assert.deepEqual(tree(outside), before);
  assert.deepEqual(result.writes, [], "nothing is even planned");
});

test("guard re-checks every path before a re-apply replaces clips", () => {
  const clip = (dir) => path.join(dir, targets[2], "wallpapers", "t3wp-video.mp4");
  const result = refused("reapply-hardlink", (dir) => ({ hardlink: [clip(dir)] }), {
    prepare: (dir, config) => {
      assert.equal(runPatch({ root: dir, mode: "apply", cfg: loadConfig(config) }).problem, null);
      const changed = JSON.parse(fs.readFileSync(config, "utf8"));
      changed.video = path.join(path.dirname(changed.video), "sample-video-mobile.mp4");
      fs.writeFileSync(config, JSON.stringify(changed));
    },
  });
  assert.ok(result.refusals.some((item) => fold(item.path) === fold(clip(path.join(runDir, "roots", "guard-reapply-hardlink"))) && /hard links/.test(item.reason)));
});

const fakeStat = (kind, nlink = 1n) => ({ isFile: () => kind === "file", isDirectory: () => kind === "dir", nlink });

function fakeWorld({ existing = [], reparse = [], hardlink = [], redirect = [], unreadable = [], attributesFail = false, noAttributes = [] } = {}) {
  const exists = (file) => hit(existing, file);
  return {
    io: {
      lstat: (file) => {
        if (exists(file)) return fakeStat(/\.(js|mp4)$/.test(file) ? "file" : "dir", hit(hardlink, file) ? 2n : 1n);
        throw Object.assign(new Error("missing"), { code: "ENOENT" });
      },
      realpath: (file) => (hit(redirect, file) ? file + "-elsewhere" : file),
      attributes: (files) => {
        if (attributesFail) throw new Error("attribute query failed (exit 1)");
        return new Map(files.map((file) => [file, hit(unreadable, file) || hit(noAttributes, file) ? null : hit(reparse, file) ? REPARSE_POINT : 0]));
      },
    },
  };
}

test("inspectWrites applies each rule on its own (pure metadata, no file system)", () => {
  const drive = path.parse(path.resolve(".")).root;
  const R = path.join(drive, "app");
  const script = path.join(R, "apps", "m3-wallpaper.js");
  const temp = `${script}.t3wp-tmp`;
  const world = (options = {}) => fakeWorld({ existing: [drive, R, path.join(R, "apps"), script], ...options });
  const run = (options, writes) => inspectWrites({ root: R, writes, io: world(options).io });
  const reasons = (options, writes) => run(options, writes).map((item) => item.reason).join(" | ");
  const standard = [{ path: temp, kind: "file", action: "create" }, { path: script, kind: "file", action: "replace" }];
  assert.deepEqual(run({}, standard), []);
  assert.match(reasons({ reparse: [drive] }, standard), /reparse point/);
  assert.match(reasons({ reparse: [path.join(R, "apps")] }, standard), /reparse point/);
  assert.match(reasons({ hardlink: [script] }, standard), /hard links/);
  assert.match(reasons({ redirect: [script] }, standard), /another location/);
  assert.match(reasons({ noAttributes: [script] }, standard), /no file attributes returned/);
  assert.match(reasons({ attributesFail: true }, standard), /attribute query failed/);
  assert.match(reasons({ existing: [drive, R, path.join(R, "apps"), script, temp] }, standard), /already exists/);
  assert.match(reasons({}, [{ path: path.join(drive, "outside.js"), kind: "file", action: "create" }]), /outside the app root/);
  assert.match(reasons({}, [{ path: R, kind: "file", action: "replace" }]), /outside the app root/);
  assert.match(reasons({}, [{ path: path.join(R, "missing", "clip.mp4"), kind: "file", action: "create" }]), /parent folder that does not exist/);
  assert.match(reasons({}, [{ path: path.join(R, "apps", "gone.mp4"), kind: "file", action: "remove" }]), /does not exist/);
  assert.match(reasons({}, [{ path: path.join(R, "apps"), kind: "file", action: "replace" }]), /is not a regular file/);
});

test("a real run on this disk inspects its paths with real metadata", () => {
  const root = makeRoot("guard-real");
  const cfg = loadConfig(writeConfig({ video: true, mobile: false, list: true }));
  const kinds = (result) => [...new Set(result.writes.map((write) => `${write.action} ${write.kind}`))].sort();
  const dry = runPatch({ root, mode: "apply", cfg, dryRun: true });
  assert.equal(dry.problem, null);
  assert.deepEqual(dry.refusals, []);
  assert.deepEqual(kinds(dry), ["create file", "replace file"]);
  assert.equal(runPatch({ root, mode: "apply", cfg }).problem, null);
  const nested = loadConfig(writeConfig({ video: true, mobile: false, list: true, extra: { patch: { mediaUrl: "/media/wallpapers" } } }));
  const plan = runPatch({ root, mode: "apply", cfg: nested, dryRun: true });
  assert.deepEqual(kinds(plan), ["create dir", "create file", "remove file", "replace file"]);
  assert.equal(runPatch({ root, mode: "apply", cfg: nested }).problem, null);
  const restored = runPatch({ root, mode: "restore", cfg: nested });
  assert.equal(restored.problem, null);
  assert.deepEqual(kinds(restored), ["create file", "remove file", "replace file", "rmdir dir"]);
  assert.ok(!fs.existsSync(path.join(root, targets[0], "media")));
});

test("Windows checks planned paths before writing any folder", { skip: process.platform !== "win32" }, () => {
  for (const length of [259, 260, 269]) {
    const root = makeRoot("w" + length, { stock: true });
    const before = tree(root);
    const suffix = "t3wp-video-mobile.mp4.t3wp-tmp";
    const padding = length - path.join(root, targets[2], "x", suffix).length + 1;
    const mediaUrl = "/" + "a".repeat(padding);
    const cfg = loadConfig(writeConfig({ video: true, list: true, extra: { patch: { mediaUrl } } }));
    const result = runPatch({ root, mode: "apply", cfg });
    if (length === 259) {
      assert.equal(result.problem, null);
      assert.equal(runPatch({ root, mode: "restore", cfg }).problem, null);
    } else {
      assert.ok(result.refusals.some(item => item.path.length === length && item.path.endsWith(suffix)));
      assert.ok(result.rows.every(row => row.state === "not written"));
      for (const target of targets) assert.ok(!fs.existsSync(path.join(root, target, mediaUrl)));
    }
    assert.deepEqual(tree(root), before);
  }
});

test("POSIX attributes distinguish absent names from links and inspection failures", () => {
  const missing = path.join(runDir, "absent.t3wp-tmp");
  const attrs = posixAttributes([runDir, missing]);
  assert.equal(attrs.get(runDir), 0);
  assert.equal(attrs.get(missing), null);
  assert.equal(posixAttributes(["link"], () => ({ isSymbolicLink: () => true })).get("link"), REPARSE_POINT);
  for (const code of ["EACCES", "ENOTDIR", "EIO"]) {
    assert.throws(() => posixAttributes(["item"], () => { throw Object.assign(new Error(code), { code }); }), { code });
  }
});

test("only the default test temp expands a runner 8.3 alias", () => {
  const short = path.join("Users", "RUNNER~1", "Temp");
  const full = path.join("Users", "runneradmin", "Temp");
  assert.equal(testBasePath(undefined, short, (value) => {
    assert.equal(value, short);
    return full;
  }), path.join(full, "t3code-wallpaper-tests"));
  assert.equal(testBasePath(short, short, assert.fail), short);
});
