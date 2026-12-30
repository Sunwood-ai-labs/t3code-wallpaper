// Loads config.json for inject.mjs and patch.mjs. Paths are resolved against the config file's folder.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const VIDEO_TYPES = { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", ogv: "video/ogg" };
const IMAGE_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif" };
const KNOWN_KEYS = [
  "image", "veil", "sidebar", "sidebarVeil", "sidebarBlur", "port",
  "video", "mobileVideo", "videoBreakpoint", "videoFadeMs", "videoOnReducedMotion", "videoBlobRetry",
  "poster", "mobileList", "mobileListVeil", "mobileListBlur", "mobileListBackdrop", "mobileListHideBehind", "mobileListHighContrast",
  "patchAttach",
  "patch",
];

export const DEFAULT_PATCH = Object.freeze({
  attach: "auto",
  dirs: ["apps/web/public", "apps/web/dist", "apps/server/dist/client"],
  script: "m3-wallpaper.js",
  file: "t3code-wallpaper.js",
  page: "index.html",
  mediaUrl: "/wallpapers",
});

const clamp = (value, fallback, min, max) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function media(dir, value, types, label, optional = false) {
  if (value === undefined || value === null || value === "") return null;
  const file = path.resolve(dir, String(value));
  const type = types[path.extname(file).slice(1).toLowerCase()];
  if (!type) throw new Error(`${label}: unsupported file type "${path.extname(file)}" — use ${Object.keys(types).join(", ")}`);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) {
    if (optional) return null;
    throw new Error(`${label}: file not found: ${value}`);
  }
  const data = fs.readFileSync(file);
  return { file, type, size: data.length, sha256: crypto.createHash("sha256").update(data).digest("hex") };
}

function enabled(value, fallback, label) {
  if (value === undefined) return fallback;
  if (typeof value === "boolean") return value;
  throw new Error(`${label}: expected true or false`);
}

export function loadConfig(configPath) {
  const file = path.resolve(configPath);
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error(`config.json: ${error instanceof SyntaxError ? "invalid JSON" : error.message} (${file})`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("config.json: expected an object");
  const dir = path.dirname(file);
  const warnings = Object.keys(raw)
    .filter((key) => !KNOWN_KEYS.includes(key))
    .map((key) => `config.json: unknown key "${key}" is ignored`);

  const video = media(dir, raw.video, VIDEO_TYPES, "video");
  const mobileVideo = media(dir, raw.mobileVideo, VIDEO_TYPES, "mobileVideo");
  const patchRaw = raw.patch ?? {};
  const cfg = {
    configPath: file,
    dir,
    image: media(dir, raw.image === undefined ? "wallpaper.jpg" : raw.image, IMAGE_TYPES, "image", raw.image === undefined),
    veil: clamp(raw.veil, 78, 0, 100),
    sidebar: enabled(raw.sidebar, true, "sidebar"),
    sidebarVeil: clamp(raw.sidebarVeil, 55, 0, 100),
    sidebarBlur: clamp(raw.sidebarBlur, 18, 0, 60),
    port: clamp(raw.port, 9333, 1, 65535),
    video: video || mobileVideo ? {
      desktop: video,
      mobile: mobileVideo,
      breakpoint: clamp(raw.videoBreakpoint, 900, 0, 100000),
      fadeMs: clamp(raw.videoFadeMs, 600, 0, 10000),
      reducedMotion: raw.videoOnReducedMotion === undefined ? "static" : String(raw.videoOnReducedMotion),
      blobRetry: enabled(raw.videoBlobRetry, true, "videoBlobRetry"),
    } : null,
    poster: media(dir, raw.poster, IMAGE_TYPES, "poster"),
    mobileList: {
      enabled: enabled(raw.mobileList, true, "mobileList"),
      veil: clamp(raw.mobileListVeil, 55, 0, 100),
      blur: clamp(raw.mobileListBlur, 4, 0, 60),
      backdrop: clamp(raw.mobileListBackdrop, 8, 0, 100),
      highContrast: enabled(raw.mobileListHighContrast, false, "mobileListHighContrast"),
      hideBehind: enabled(raw.mobileListHideBehind, true, "mobileListHideBehind"),
    },
    patch: {
      attach: patchRaw.attach ?? DEFAULT_PATCH.attach,
      dirs: patchRaw.dirs ?? DEFAULT_PATCH.dirs,
      script: patchRaw.script ?? DEFAULT_PATCH.script,
      file: patchRaw.file ?? DEFAULT_PATCH.file,
      page: patchRaw.page ?? DEFAULT_PATCH.page,
      mediaUrl: String(patchRaw.mediaUrl ?? DEFAULT_PATCH.mediaUrl).replace(/\/+$/, ""),
    },
  };
  if (!["static", "video"].includes(String(raw.videoOnReducedMotion ?? "static"))) {
    throw new Error('config.json: videoOnReducedMotion must be "static" or "video"');
  }
  if (raw.videoBlobRetry !== undefined && typeof raw.videoBlobRetry !== "boolean") throw new Error("config.json: videoBlobRetry must be true or false");
  if (!Array.isArray(cfg.patch.dirs) || !cfg.patch.dirs.length) throw new Error("config.json: patch.dirs must be a non-empty array");
  for (const key of ["script", "file", "page"]) {
    if (path.isAbsolute(cfg.patch[key]) || /[\\/]|\.\./.test(cfg.patch[key])) throw new Error(`config.json: patch.${key} must be a plain file name`);
  }
  if (cfg.patch.file === cfg.patch.script) throw new Error("config.json: patch.file and patch.script must differ");
  if (!["auto", "script", "page"].includes(cfg.patch.attach)) throw new Error('config.json: patch.attach must be "auto", "script" or "page"');
  const mediaPath = cfg.patch.mediaUrl.split("/").filter(Boolean).join("/");
  if (!cfg.patch.mediaUrl.startsWith("/") || cfg.patch.mediaUrl.startsWith("//") || mediaPath.split("/").includes("..") || !mediaPath) {
    throw new Error("config.json: patch.mediaUrl must be an absolute URL path such as /wallpapers");
  }
  for (const key of Object.keys(raw.patch ?? {})) {
    if (!["attach", "dirs", "script", "file", "page", "mediaUrl"].includes(key)) warnings.push(`config.json: unknown key "patch.${key}" is ignored`);
  }
  return Object.assign(cfg, { warnings });
}
