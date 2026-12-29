// Page attach: a served build that has no wallpaper script gets a script file of its own and one marked line.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../../lib/config.mjs";
import { runPatch } from "../../lib/patch-core.mjs";
import { nativeIO } from "../../lib/safety.mjs";
import { makeRoot, repo, runPatch as cli, states, targets, tree, writeConfig } from "../helpers.mjs";

const ALL = (state) => (result) => assert.deepEqual(states(result), targets.map(() => state));
const LINE = '<!-- t3code-wallpaper:v1 --><script src="/t3code-wallpaper.js" defer></script><!-- /t3code-wallpaper:v1 -->';
const pageConfig = (features, extra = {}) => writeConfig({ ...features, extra: { image: path.join(repo, "wallpaper.jpg"), ...extra } });
const page = (root, index = 0) => path.join(root, targets[index], "index.html");

for (const [label, features] of Object.entries({
  "video only": { video: true, list: false },
  "phone list only": { video: false, list: true },
  "video and phone list": { video: true, list: true },
})) {
  test(`page attach without a wallpaper script: apply, check, re-apply and restore with ${label}`, () => {
    const root = makeRoot(`page-${label}`, { stock: true });
    const config = pageConfig(features);
    const before = tree(root);
    const first = cli(root, "apply", config);
    ALL("applied")(first);
    assert.equal(first.status, 0);
    assert.ok(first.report.results.every((row) => row.attach === "page"));
    assert.equal(cli(root, "check", config).status, 0);
    ALL("applied")(cli(root, "check", config));
    const applied = tree(root);
    for (const dir of targets) {
      assert.ok(fs.readFileSync(path.join(root, dir, "index.html"), "utf8").includes(`${LINE}\n</head>`), "one marked line before </head>");
      assert.ok(fs.existsSync(path.join(root, dir, "t3code-wallpaper.js")));
      assert.ok(fs.existsSync(path.join(root, dir, "wallpapers", "t3wp-image.jpg")), "the still image is placed too");
    }
    assert.equal(Object.keys(applied).length - Object.keys(before).length, (features.video ? 4 : 2) * targets.length, "script file and media per folder");
    ALL("unchanged")(cli(root, "apply", config));
    assert.deepEqual(tree(root), applied, "re-apply writes nothing");
    ALL("restored")(cli(root, "restore", config));
    assert.deepEqual(tree(root), before, "page, script file and media are byte for byte as before");
    ALL("not applied")(cli(root, "check", config));
    ALL("not applied")(cli(root, "restore", config));
  });
}

test("auto chooses the script when the build has one and the page when it does not", () => {
  const mixed = makeRoot("page-mixed", { stock: true });
  fs.copyFileSync(path.join(repo, "tests/fixtures/site/m3-wallpaper.js"), path.join(mixed, targets[1], "m3-wallpaper.js"));
  const before = tree(mixed);
  const config = pageConfig({ list: true });
  const result = cli(mixed, "apply", config);
  assert.equal(result.status, 0);
  assert.deepEqual(result.report.results.map((row) => row.attach), ["page", "script", "page"]);
  assert.ok(!fs.readFileSync(page(mixed, 1), "utf8").includes(LINE), "a build with its own wallpaper script keeps its page untouched");
  assert.ok(fs.readFileSync(path.join(mixed, targets[1], "m3-wallpaper.js"), "utf8").includes("/* t3code-wallpaper:v1 {"), "the block went into its wallpaper script");
  ALL("restored")(cli(mixed, "restore", config));
  assert.deepEqual(tree(mixed), before);
});

test("a page with Windows line endings is restored byte for byte", () => {
  const root = makeRoot("page-crlf", { stock: true });
  for (const dir of targets) {
    const file = path.join(root, dir, "index.html");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/\n/g, "\r\n"));
  }
  const config = pageConfig({ list: true });
  const before = tree(root);
  ALL("applied")(cli(root, "apply", config));
  assert.ok(fs.readFileSync(page(root), "utf8").includes(`${LINE}\r\n</head>`));
  ALL("unchanged")(cli(root, "apply", config));
  ALL("restored")(cli(root, "restore", config));
  assert.deepEqual(tree(root), before);
});

test("a page without </head>, a foreign script file and a leftover temp file stop before the first write", () => {
  const cases = {
    "no head": (root) => fs.writeFileSync(page(root, 1), fs.readFileSync(page(root, 1), "utf8").replace("</head>", "")),
    "foreign script file": (root) => fs.writeFileSync(path.join(root, targets[2], "t3code-wallpaper.js"), "console.log('not ours');\n"),
    "leftover temp file": (root) => fs.writeFileSync(`${page(root, 0)}.t3wp-tmp`, "old"),
  };
  for (const [label, damage] of Object.entries(cases)) {
    const root = makeRoot(`page-stopped-${label}`, { stock: true });
    damage(root);
    const before = tree(root);
    const result = cli(root, "apply", pageConfig({ video: true, list: true }));
    assert.equal(result.status, 1, label);
    assert.ok(states(result).every((state) => ["blocked", "not written"].includes(state)), `${label}: ${states(result)}`);
    assert.deepEqual(tree(root), before, `${label}: not one file changes`);
  }
});

test("restore removes only the marked line and keeps an edit made elsewhere in the page", () => {
  const root = makeRoot("page-edited", { stock: true });
  const config = pageConfig({ list: true });
  ALL("applied")(cli(root, "apply", config));
  fs.writeFileSync(page(root), fs.readFileSync(page(root), "utf8").replace("<body>", "<body><!-- edited by hand -->"));
  const restored = cli(root, "restore", config);
  assert.equal(restored.status, 0);
  const after = fs.readFileSync(page(root), "utf8");
  assert.ok(after.includes("<!-- edited by hand -->") && !after.includes(LINE));
  assert.ok(!fs.existsSync(path.join(root, targets[0], "t3code-wallpaper.js")));
});

test("the page script paints the still image and carries no local path", () => {
  const root = makeRoot("page-block", { stock: true });
  ALL("applied")(cli(root, "apply", pageConfig({ video: true, list: true })));
  const script = fs.readFileSync(path.join(root, targets[0], "t3code-wallpaper.js"), "utf8");
  assert.ok(script.startsWith('\n/* t3code-wallpaper:v1 {"page":"index.html","createdDirs":'));
  assert.doesNotMatch(script, /(?:^|[^A-Za-z])[A-Za-z]:[\\/]|\/Users\/|\/home\/|AppData|roots|configs/);
  for (const needle of ["/wallpapers/t3wp-image.jpg", "center/cover no-repeat", '"url":"/wallpapers/t3wp-video.mp4"', "[data-slot=", "object-fit:cover"]) {
    assert.ok(script.includes(needle), needle);
  }
});

test("guard refusals in page attach leave everything untouched (simulated metadata)", () => {
  const root = makeRoot("page-guard", { stock: true });
  const cfg = loadConfig(pageConfig({ video: true, list: true }));
  const before = tree(root);
  const fold = (file) => path.resolve(file).toLowerCase();
  for (const [kind, chosen] of [["reparse", page(root, 1)], ["hardlink", page(root, 2)]]) {
    const io = {
      lstat: (file) => {
        const stat = nativeIO.lstat(file);
        if (kind === "hardlink" && fold(file) === fold(chosen)) stat.nlink = 2n;
        return stat;
      },
      realpath: (file) => nativeIO.realpath(file),
      attributes: (files) => {
        const flags = nativeIO.attributes(files);
        for (const file of files) if (kind === "reparse" && fold(file) === fold(chosen)) flags.set(file, (flags.get(file) ?? 0) | 0x400);
        return flags;
      },
    };
    const result = runPatch({ root, mode: "apply", cfg, io });
    assert.ok(result.problem, `${kind} on ${path.basename(chosen)} is refused`);
    assert.deepEqual(tree(root), before);
  }
  assert.equal(runPatch({ root, mode: "apply", cfg }).problem, null);
});

test("restore keeps what other patches added to the page, and an altered marked line is refused", () => {
  const config = pageConfig({ list: true });
  const shared = makeRoot("page-other-patch", { stock: true });
  ALL("applied")(cli(shared, "apply", config));
  for (const dir of targets) {
    const file = path.join(shared, dir, "index.html");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("</head>", '<script src="/other-patch.js"></script>\n</head>'));
  }
  const afterOther = tree(shared);
  ALL("applied")(cli(shared, "check", config));
  ALL("unchanged")(cli(shared, "apply", config));
  assert.deepEqual(tree(shared), afterOther, "re-apply leaves the other patch's element alone");
  const restored = cli(shared, "restore", config);
  assert.equal(restored.status, 0);
  for (const dir of targets) {
    const html = fs.readFileSync(path.join(shared, dir, "index.html"), "utf8");
    assert.ok(html.includes('<script src="/other-patch.js"></script>'), "the other patch's element survives the restore");
    assert.ok(!html.includes("t3code-wallpaper"), "only this tool's line is gone");
  }
  const altered = makeRoot("page-altered-line", { stock: true });
  ALL("applied")(cli(altered, "apply", config));
  const file = page(altered);
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(`${LINE}\n`, `${LINE.replace(" defer></script>", "></script>")}\n`));
  const before = tree(altered);
  assert.equal(cli(altered, "apply", config).status, 1, "apply refuses an altered marked line");
  assert.equal(cli(altered, "restore", config).status, 1, "restore refuses an altered marked line");
  assert.deepEqual(tree(altered), before);
});
