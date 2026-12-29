// Builds the CSS, options and media list that the in-page runtime (lib/runtime.js) receives.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RUNTIME_PATH = fileURLToPath(new URL("runtime.js", import.meta.url));
export const RUNTIME_VERSION = 1;
export const MEDIA_FILES = Object.freeze({ desktop: "t3wp-video.mp4", mobile: "t3wp-video-mobile.mp4", poster: "t3wp-poster" });

const THEME = "var(--app-theme-canvas,var(--background))";
const unit = (value) => String(Math.round(value * 10) / 10);

export const runtimeSource = () => fs.readFileSync(RUNTIME_PATH, "utf8").replace(/\r\n/g, "\n");

export function imageDataUri(image) {
  const ext = path.extname(image.file).slice(1).toLowerCase().replace("jpg", "jpeg");
  return `data:image/${ext};base64,` + fs.readFileSync(image.file).toString("base64");
}

export function buildStaticCss(cfg, dataUri) {
  const lines = [];
  if (dataUri) lines.push(
    `html::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:url("${dataUri}") center/cover no-repeat}`,
  );
  lines.push(
    "html,body{background-color:transparent!important;background-image:none!important}",
    `main.relative{background-image:none!important;background-color:color-mix(in oklab,${THEME} ${unit(cfg.veil)}%,transparent)!important}`,
    "main.relative .bg-background{background-color:transparent!important}",
  );
  if (cfg.sidebar) {
    const blur = `blur(${unit(cfg.sidebarBlur)}px) saturate(1.15)`;
    lines.push(
      `[data-slot="sidebar-inner"]{background-image:none!important;background-color:color-mix(in oklab,${THEME} ${unit(cfg.sidebarVeil)}%,transparent)!important;-webkit-backdrop-filter:${blur};backdrop-filter:${blur}}`,
    );
  }
  return lines.join("\n");
}

export function buildVideoCss(cfg, layerBelowVideo) {
  const lines = [
    `.t3wp-video{position:fixed;inset:0;z-index:-1;pointer-events:none;width:100%;height:100%;object-fit:cover;object-position:center;opacity:0;transition:opacity ${unit(cfg.video?.fadeMs ?? 600)}ms ease}`,
    ".t3wp-video.is-active{opacity:1}",
    ".t3wp-poster{position:fixed;inset:0;z-index:-1;pointer-events:none;background-position:center center;background-size:cover;background-repeat:no-repeat}",
  ];
  if (layerBelowVideo) lines.push(`.m3-wp-layer:not(.t3wp-video){z-index:-2}`);
  return lines.join("\n");
}

export function buildMobileListCss(cfg) {
  const list = cfg.mobileList;
  const lines = [
    `[data-mobile="true"][data-sidebar="sidebar"]{background-color:color-mix(in srgb,var(--sidebar,var(--background)) ${unit(list.veil)}%,transparent)!important;-webkit-backdrop-filter:blur(${unit(list.blur)}px);backdrop-filter:blur(${unit(list.blur)}px)}`,
    `[data-slot="sheet-backdrop"]:has(+ [data-slot="sheet-viewport"] [data-mobile="true"][data-sidebar="sidebar"]){background:rgb(0 0 0 / ${unit(list.backdrop)}%)!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}`,
  ];
  if (list.hideBehind) {
    lines.push(`body:has([data-mobile="true"][data-sidebar="sidebar"][data-open]) [data-slot="sidebar-wrapper"]{opacity:0}`);
  }
  return lines.join("\n");
}

function media(cfg, slot) {
  const item = slot === "desktop" ? cfg.video?.desktop : cfg.video?.mobile;
  return item ? { url: `${cfg.patch.mediaUrl}/${MEDIA_FILES[slot]}`, type: item.type } : null;
}

function videoOptions(cfg, desktop, mobile) {
  if (!cfg.video) return null;
  return {
    desktop,
    mobile,
    breakpoint: cfg.video.breakpoint,
    reducedMotion: cfg.video.reducedMotion,
    blobRetry: cfg.video.blobRetry,
  };
}

export function buildInjectOptions(cfg, variant) {
  const descriptor = (item) => (item ? { type: item.type, size: item.size, sha256: item.sha256 } : null);
  const css = [buildStaticCss(cfg, cfg.image ? imageDataUri(cfg.image) : ""), buildVideoCss(cfg, false)];
  if (cfg.mobileList.enabled) css.push(buildMobileListCss(cfg));
  return {
    css: css.join("\n"),
    video: videoOptions(cfg, variant === "desktop" ? descriptor(cfg.video?.desktop) : null, variant === "mobile" ? descriptor(cfg.video?.mobile ?? cfg.video?.desktop) : null),
    poster: cfg.poster ? { url: imageDataUri(cfg.poster) } : null,
    mobileList: cfg.mobileList.enabled,
  };
}

export function buildPatchPlan(cfg, pristine, createdDirs = 0) {
  const css = [buildVideoCss(cfg, true)];
  if (cfg.mobileList.enabled) css.push(buildMobileListCss(cfg));
  const posterExt = path.extname(cfg.poster?.file ?? ".jpg").toLowerCase().replace("jpeg", ".jpg");
  const files = [
    cfg.video?.desktop && { slot: "desktop", name: MEDIA_FILES.desktop, source: cfg.video.desktop },
    cfg.video?.mobile && { slot: "mobile", name: MEDIA_FILES.mobile, source: cfg.video.mobile },
    cfg.poster && { slot: "poster", name: MEDIA_FILES.poster + posterExt, source: cfg.poster },
  ].filter(Boolean);
  const options = {
    css: css.join("\n"),
    video: videoOptions(cfg, media(cfg, "desktop"), media(cfg, "mobile")),
    poster: cfg.poster ? { url: `${cfg.patch.mediaUrl}/${MEDIA_FILES.poster}${posterExt}` } : null,
    mobileList: cfg.mobileList.enabled,
  };
  const header = {
    pristine: { sha256: pristine.sha256, bytes: pristine.bytes },
    createdDirs: Number(createdDirs) || 0,
    files: files.map((item) => ({ path: `${cfg.patch.mediaUrl.split("/").filter(Boolean).join("/")}/${item.name}`, sha256: item.source.sha256 })),
  };
  const block = `\n/* t3code-wallpaper:v${RUNTIME_VERSION} ${JSON.stringify(header)} */\n${runtimeSource()}(${JSON.stringify(options)}, null);\n/* /t3code-wallpaper:v${RUNTIME_VERSION} */\n`;
  return { options, header, block, files };
}
