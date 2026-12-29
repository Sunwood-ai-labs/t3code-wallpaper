// Planning, safety check and execution for the three patch modes. Every path is planned and inspected first;
// one refused path stops the whole run before the first write.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { buildPatchPlan, RUNTIME_VERSION } from "./payload.mjs";
import { inspectWrites, nativeIO } from "./safety.mjs";

const BEGIN = "/* t3code-wallpaper:v";
const END = `/* /t3code-wallpaper:v${RUNTIME_VERSION} */`;
const FOREIGN_MARKERS = ["m3-wp-video", "m3-wallpaper-video.css"];
const MAX_DEPTH = 16;
export const TEMP_SUFFIX = ".t3wp-tmp";
const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");

export function inspect(script) {
  if (!fs.existsSync(script)) return { kind: "missing" };
  const content = fs.readFileSync(script);
  const text = content.toString("latin1");
  const begin = text.indexOf(BEGIN);
  if (begin === -1) {
    const marker = FOREIGN_MARKERS.find((candidate) => text.includes(candidate));
    if (marker) return { kind: "foreign", reason: `another video wallpaper patch is present (${marker}); restore it with its own tool first` };
    if (text.includes("/* /t3code-wallpaper:v")) return { kind: "foreign", reason: "wallpaper block end marker has no start marker" };
    return { kind: "pristine", content };
  }
  const start = begin > 0 && text[begin - 1] === "\n" ? begin - 1 : begin;
  const lineEnd = text.indexOf(" */\n", begin);
  const end = text.lastIndexOf(END);
  const version = text.slice(begin, begin + 40).match(/^\/\* t3code-wallpaper:v(\d+) /);
  let header = null;
  try {
    header = JSON.parse(text.slice(begin + BEGIN.length + version[1].length + 1, lineEnd));
  } catch {}
  if (!header || Number(version[1]) !== RUNTIME_VERSION || text.split(BEGIN).length !== 2 || end < lineEnd) {
    return { kind: "foreign", reason: "wallpaper block is unreadable or was written by another version of this tool" };
  }
  const stop = end + END.length + 1;
  const base = { header, content, pre: content.subarray(0, start), tail: content.subarray(stop), block: content.subarray(start, stop) };
  const { pre, tail } = base;
  if (tail.toString("utf8").trim() !== "") return { ...base, kind: "conflict", reason: "code was appended after the wallpaper block; only the block was removed" };
  if (pre.length !== header.pristine?.bytes || sha256(pre) !== header.pristine?.sha256) {
    return { ...base, kind: "conflict", reason: "the script changed outside the wallpaper block since it was applied; only the block was removed" };
  }
  return { ...base, kind: "applied" };
}

export function describe(cfg) {
  const parts = [];
  if (cfg.video?.desktop) parts.push(cfg.video.mobile ? "video desktop+mobile" : "video desktop only");
  if (cfg.poster) parts.push("poster");
  if (cfg.mobileList.enabled) parts.push("phone list");
  return parts.join(", ") || "nothing";
}

function mediaState(folder, files) {
  return files.map((file) => {
    const target = path.join(folder, file.path);
    if (!fs.existsSync(target)) return { target, state: "missing", sha256: file.sha256 };
    return { target, state: sha256(fs.readFileSync(target)) === file.sha256 ? "same" : "different", sha256: file.sha256 };
  });
}

function missingFolders(folder, stop) {
  const missing = [];
  for (let current = folder, depth = 0; current !== stop && depth < MAX_DEPTH && !fs.existsSync(current); current = path.dirname(current), depth++) {
    missing.unshift(current);
  }
  return missing;
}

function replaceFile(file, data) {
  fs.writeFileSync(file + TEMP_SUFFIX, data);
  try {
    fs.renameSync(file + TEMP_SUFFIX, file);
  } catch (error) {
    fs.unlinkSync(file + TEMP_SUFFIX);
    throw error;
  }
}

function runSteps(row) {
  const kept = [];
  for (const step of row.steps) {
    if (step.do === "mkdir") fs.mkdirSync(step.path);
    else if (step.do === "copy") replaceFile(step.to, fs.readFileSync(step.from));
    else if (step.do === "write") replaceFile(step.to, step.data);
    else if (step.do === "unlink") {
      if (fs.existsSync(step.path) && sha256(fs.readFileSync(step.path)) === step.sha256) fs.unlinkSync(step.path);
      else kept.push(path.basename(step.path));
    } else if (step.do === "rmdir" && fs.readdirSync(step.path).length === 0) fs.rmdirSync(step.path);
  }
  for (const name of kept) row.notes.push(`kept ${name}: it was replaced after the patch was applied`);
}

function planTarget(target, cfg, mode) {
  const row = { dir: target.relative, state: "skipped", notes: [], writes: [], steps: [] };
  const script = path.join(target.dir, cfg.patch.script);
  const info = inspect(script);
  if (info.kind === "missing") {
    row.notes.push(`no ${cfg.patch.script}`);
    return row;
  }
  if (info.kind === "foreign" || !target.usable) {
    row.state = "blocked";
    row.notes.push(info.kind === "foreign" ? info.reason : "the folder resolves outside the app root");
    return row;
  }
  const mediaDir = target.mediaDir;
  if (mode === "restore") {
    if (info.kind === "pristine") {
      row.state = "not applied";
      return row;
    }
    row.state = "restored";
    row.notes.push(info.reason ?? "original script and added files are back to their pre-patch state");
    row.writes.push({ path: script + TEMP_SUFFIX, kind: "file", action: "create" }, { path: script, kind: "file", action: "replace" });
    row.steps.push({ do: "write", to: script, data: Buffer.concat([info.pre, info.tail]) });
    for (const item of mediaState(target.dir, info.header.files ?? []).filter((entry) => entry.state !== "missing")) {
      row.writes.push({ path: item.target, kind: "file", action: "remove" });
      row.steps.push({ do: "unlink", path: item.target, sha256: item.sha256 });
    }
    for (let folder = mediaDir, depth = 0; depth < Number(info.header.createdDirs ?? 0) && depth < MAX_DEPTH && folder !== target.dir && fs.existsSync(folder); depth++) {
      row.writes.push({ path: folder, kind: "dir", action: "rmdir" });
      row.steps.push({ do: "rmdir", path: folder });
      folder = path.dirname(folder);
    }
    return row;
  }
  if (info.kind === "conflict") {
    row.state = mode === "check" ? "stale" : "blocked";
    row.notes.push(`${info.reason}; run restore first`);
    return row;
  }
  const base = info.kind === "applied" ? info.pre : info.content;
  const mediaPath = cfg.patch.mediaUrl.split("/").filter(Boolean).join("/");
  const hasMedia = !!(cfg.video?.desktop || cfg.video?.mobile || cfg.poster);
  const plan = buildPatchPlan(cfg, { sha256: sha256(base), bytes: base.length }, 0);
  const sameFolder = info.header && (info.header.files ?? []).every((file) => file.path.startsWith(`${mediaPath}/`));
  const createdDirs = hasMedia ? (sameFolder ? Number(info.header.createdDirs ?? 0) : missingFolders(mediaDir, target.dir).length) : 0;
  Object.assign(plan, buildPatchPlan(cfg, { sha256: sha256(base), bytes: base.length }, createdDirs));
  const media = mediaState(target.dir, plan.header.files);
  const obsolete = mediaState(target.dir, (info.header?.files ?? []).filter((old) => !plan.header.files.some((file) => file.path === old.path))).filter((item) => item.state !== "missing");
  const current = info.kind === "applied" && Buffer.compare(info.block, Buffer.from(plan.block)) === 0;
  const complete = media.every((item) => item.state === "same") && obsolete.length === 0;
  if (mode === "check") {
    if (info.kind === "pristine") row.state = "not applied";
    else {
      row.state = current ? (complete ? "applied" : "broken") : "stale";
      row.notes.push(...media.filter((item) => item.state !== "same").map((item) => `${path.basename(item.target)} is ${item.state}`));
    }
    return row;
  }
  row.state = current && complete ? "unchanged" : "applied";
  row.notes.push(describe(cfg));
  if (current && complete) return row;
  const folders = plan.files.length ? missingFolders(mediaDir, target.dir) : [];
  for (const folder of folders) {
    row.writes.push({ path: folder, kind: "dir", action: "create" });
    row.steps.push({ do: "mkdir", path: folder });
  }
  plan.files.forEach((item, index) => {
    const file = path.join(target.dir, plan.header.files[index].path);
    if (media[index].state === "same") return;
    row.writes.push({ path: file + TEMP_SUFFIX, kind: "file", action: "create" }, { path: file, kind: "file", action: media[index].state === "missing" ? "create" : "replace" });
    row.steps.push({ do: "copy", from: item.source.file, to: file });
  });
  for (const item of obsolete) {
    row.writes.push({ path: item.target, kind: "file", action: "remove" });
    row.steps.push({ do: "unlink", path: item.target, sha256: item.sha256 });
  }
  row.writes.push({ path: script + TEMP_SUFFIX, kind: "file", action: "create" }, { path: script, kind: "file", action: "replace" });
  row.steps.push({ do: "write", to: script, data: Buffer.concat([base, Buffer.from(plan.block)]) });
  return row;
}

export function verdict(rows, mode) {
  if (rows.every((row) => row.state === "skipped")) return "no wall paper script found under this root; nothing to patch";
  const blocked = rows.find((row) => row.state === "blocked");
  if (blocked) return `stopped before writing anything: ${blocked.dir}: ${blocked.notes[0]}`;
  if (rows.some((row) => row.state === "failed")) return "some files could not be written; see the notes above";
  if (mode !== "check") return null;
  const states = [...new Set(rows.filter((row) => row.state !== "skipped").map((row) => row.state))];
  if (states.length !== 1) return `the target folders are in different states (${states.join(", ")})`;
  return states[0] === "applied" || states[0] === "not applied" ? null : `the folders are ${states[0]}; run apply again (restore first when a folder asks for it)`;
}

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

export function runPatch({ root, mode, cfg, dryRun = false, io = nativeIO }) {
  const appRoot = path.resolve(root);
  if (!fs.existsSync(appRoot) || !fs.statSync(appRoot).isDirectory()) throw new Error(`app root is not a folder: ${root}`);
  const mediaPath = cfg.patch.mediaUrl.split("/").filter(Boolean);
  const rows = cfg.patch.dirs.map((relative) => {
    const folder = path.resolve(appRoot, relative);
    const target = { relative, dir: folder, usable: inside(appRoot, folder), mediaDir: path.join(folder, ...mediaPath) };
    return planTarget(target, cfg, mode);
  });
  let problem = verdict(rows, mode);
  let refusals = [];
  if (!problem && rows.some((row) => row.steps.length)) {
    refusals = inspectWrites({ root: appRoot, writes: rows.flatMap((row) => row.writes), io });
    if (refusals.length) {
      problem = `stopped before writing anything: ${refusals[0].path} ${refusals[0].reason}` + (refusals.length > 1 ? ` (and ${refusals.length - 1} more refused path${refusals.length > 2 ? "s" : ""})` : "");
    } else if (dryRun) {
      for (const row of rows) if (row.steps.length) row.notes.push("dry run: nothing written");
    } else {
      for (const row of rows) {
        if (!row.steps.length) continue;
        try {
          runSteps(row);
        } catch (error) {
          row.state = "failed";
          row.notes.push(error.message);
        }
      }
      problem = verdict(rows, mode);
    }
  }
  if (problem) {
    for (const row of rows) {
      if (row.steps.length) {
        row.state = row.state === "failed" ? "failed" : "not written";
        if (row.state === "not written") row.notes.push("not written");
      }
    }
  }
  return { rows, problem, refusals, writes: rows.flatMap((row) => row.writes) };
}

export function publicRows(rows) {
  return rows.map(({ steps, ...row }) => row);
}
