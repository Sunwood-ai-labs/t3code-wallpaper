// 配信ビルド向けパッチ: 壁紙スクリプト (既定 m3-wallpaper.js) の末尾に目印付きブロックを追記し、動画ファイルを置く。
// ブロック以外の既存コード、共有 CSS、index.html、壁紙の設定ファイルには触れない。
//   node patch.mjs <アプリのルート> apply     適用（同じ内容なら何も書き込まない）
//   node patch.mjs <アプリのルート> check     現在の状態と設定との一致を確認
//   node patch.mjs <アプリのルート> restore   ブロックと追加したファイルを元に戻す
// オプション: --config <path>  --json  --dry-run
// 書き込み先 (ルート・祖先・一時ファイル・動画ファイルを含む) を最初の変更前にすべて検査し、リンク (ジャンクション・
// シンボリックリンクなどの再解析ポイント)、ハードリンク、境界外、判定不能のパスが1つでもあれば何も書き込まない。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./lib/config.mjs";
import { describe, publicRows, runPatch } from "./lib/patch-core.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const MODES = ["apply", "check", "restore"];

function parseArgs(argv) {
  const options = { json: false, dryRun: false, config: undefined };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") options.json = true;
    else if (argv[i] === "--dry-run") options.dryRun = true;
    else if (argv[i] === "--config") options.config = argv[++i];
    else if (argv[i].startsWith("--")) throw new Error(`unknown option ${argv[i]}`);
    else positional.push(argv[i]);
  }
  const mode = positional.find((value) => MODES.includes(value));
  const root = positional.find((value) => !MODES.includes(value));
  if (!root || !mode || positional.length !== 2) {
    throw new Error("usage: node patch.mjs <app root> apply|check|restore [--config config.json] [--json] [--dry-run]");
  }
  return { root, mode, ...options };
}

function main() {
  const { root, mode, json, dryRun, config } = parseArgs(process.argv.slice(2));
  const cfg = loadConfig(path.resolve(config ?? path.join(dir, "config.json")));
  if (mode !== "restore" && !cfg.video && !cfg.poster && !cfg.mobileList.enabled) throw new Error("nothing to apply: set video or mobileList in config.json");
  const result = runPatch({ root, mode, cfg, dryRun });
  const rows = publicRows(result.rows);
  const writes = result.writes.length;
  if (json) {
    console.log(JSON.stringify({ mode, features: describe(cfg), ok: !result.problem, problem: result.problem, refusals: result.refusals, results: rows }, null, 2));
  } else {
    for (const row of rows) console.log(`${row.dir}: ${row.state}${row.notes.length ? ` (${row.notes.join("; ")})` : ""}`);
    if (writes) console.log(`${writes} path${writes === 1 ? "" : "s"} to change were checked before writing${result.refusals.length ? `: ${result.refusals.length} refused` : dryRun ? "" : ", none refused"}`);
    if (dryRun && writes) for (const row of rows) for (const write of row.writes) console.log(`  ${write.action.padEnd(6)} ${write.kind.padEnd(4)} ${write.path}`);
  }
  if (result.problem) console.error(result.problem);
  process.exitCode = result.problem ? 1 : 0;
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
