// Pre-flight guard for every path a patch run creates, rewrites or removes. Nothing is written before all of
// them pass: the app root and each ancestor down to the target, every temporary file and every media file.
// A path is refused when it sits outside the app root, is or passes through a reparse point (junction, symbolic
// link or any other reparse attribute), is a file with several hard links, or cannot be inspected at all.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const REPARSE_POINT = 0x400;
const QUERY_TIMEOUT_MS = 30000;

function attributesThroughShell(files) {
  const script = [
    "$files = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))",
    "foreach ($file in $files) {",
    "  $item = Get-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue",
    "  if ($item) { Write-Output ([int]$item.Attributes) } else { Write-Output 'missing' }",
    "}",
  ].join("\n");
  const query = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    input: Buffer.from(JSON.stringify(files), "utf8").toString("base64"),
    encoding: "utf8",
    timeout: QUERY_TIMEOUT_MS,
    windowsHide: true,
  });
  if (query.error || query.status !== 0) throw new Error(`attribute query failed (${query.error?.code ?? `exit ${query.status}`})`);
  const lines = query.stdout.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length !== files.length) throw new Error(`attribute query returned ${lines.length} lines for ${files.length} paths`);
  return new Map(files.map((file, index) => [file, /^\d+$/.test(lines[index].trim()) ? Number(lines[index]) : null]));
}

export function posixAttributes(files, lstat = fs.lstatSync) {
  return new Map(files.map((file) => {
    try {
      return [file, lstat(file).isSymbolicLink() ? REPARSE_POINT : 0];
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return [file, null];
    }
  }));
}

export const nativeIO = {
  lstat: (file) => fs.lstatSync(file, { bigint: true }),
  realpath: (file) => fs.realpathSync.native(file),
  attributes: process.platform === "win32" ? attributesThroughShell : posixAttributes,
};

const samePath = (left, right) => {
  const fold = (value) => (process.platform === "win32" ? path.resolve(value).toLowerCase() : path.resolve(value));
  return fold(left) === fold(right);
};

const inside = (parent, child) => {
  const relative = path.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
};

export function ancestors(file) {
  const chain = [];
  for (let current = path.resolve(file); ; current = path.dirname(current)) {
    chain.push(current);
    if (path.dirname(current) === current) break;
  }
  return chain.reverse();
}

export function inspectWrites({ root, writes, io = nativeIO }) {
  const problems = [];
  const refuse = (file, reason) => problems.push({ path: file, reason });
  const rootPath = path.resolve(root);
  const planned = new Map(writes.map((write) => [path.resolve(write.path), write]));
  const seen = new Set();
  const ordered = [];
  for (const target of [rootPath, ...planned.keys()]) {
    for (const item of ancestors(target)) {
      if (!seen.has(item)) {
        seen.add(item);
        ordered.push(item);
      }
    }
  }
  for (const [file, write] of planned) {
    if (process.platform === "win32" && write.action === "create" && file.length >= 260) {
      refuse(file, "Windows PowerShell cannot reliably inspect paths of 260 characters or more. Use a shorter app root.");
    }
    if (!inside(rootPath, path.resolve(write.path))) refuse(write.path, "outside the app root");
  }
  let attributes;
  try {
    attributes = io.attributes(ordered);
  } catch (error) {
    return ordered.map((item) => ({ path: item, reason: `cannot be inspected (${error.message})` }));
  }
  for (const item of ordered) {
    const write = planned.get(item);
    if (write && !inside(rootPath, item)) continue;
    let stat;
    try {
      stat = io.lstat(item);
    } catch (error) {
      if (error.code !== "ENOENT") refuse(item, `cannot be inspected (${error.code ?? error.message})`);
      else if (write?.action === "create") continue;
      else if (write) refuse(item, `is to be ${write.action === "replace" ? "rewritten" : "removed"} but does not exist`);
      else refuse(item, item === rootPath ? "the app root does not exist" : "is a parent folder that does not exist and is not created by this run");
      continue;
    }
    const flags = attributes.get(item);
    if (flags === undefined || flags === null) {
      refuse(item, "cannot be inspected (no file attributes returned)");
      continue;
    }
    if (flags & REPARSE_POINT) refuse(item, "is a reparse point (link, junction or similar)");
    if (write) {
      if (write.action === "create") refuse(item, `is to be created but already exists (${stat.isDirectory() ? "folder" : "file"})`);
      if (write.kind === "file" && !stat.isFile()) refuse(item, "is not a regular file");
      if (write.kind === "file" && stat.isFile() && stat.nlink > 1n) refuse(item, `has ${stat.nlink} hard links`);
      if ((write.kind === "dir" || write.action === "rmdir") && !stat.isDirectory()) refuse(item, "is not a folder");
    } else if (!stat.isDirectory()) {
      refuse(item, "is not a folder");
    }
    try {
      const real = io.realpath(item);
      if (!samePath(real, item)) refuse(item, `resolves to another location (${real})`);
    } catch (error) {
      refuse(item, `cannot be resolved (${error.code ?? error.message})`);
    }
  }
  return problems;
}
