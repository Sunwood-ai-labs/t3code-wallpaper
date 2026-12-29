// Regenerates the bundled sample clips in samples/ from procedural frames. Needs ffmpeg on PATH.
// Every clip is a seamless loop: the blobs travel on closed paths whose period is the clip length.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "samples");

const CLIPS = [
  {
    name: "sample-video.mp4",
    grid: [320, 180],
    size: [1280, 720],
    seconds: 8,
    fps: 24,
    crf: 23,
    blobs: [
      [38, 1, 2, 0.0, 1.1, 0.5],
      [340, 2, 1, 2.1, 0.4, 0.42],
      [188, 1, 3, 4.0, 2.6, 0.46],
      [262, 3, 2, 1.3, 5.0, 0.5],
      [150, 2, 2, 3.3, 3.1, 0.36],
    ],
  },
  {
    name: "sample-video-mobile.mp4",
    grid: [135, 240],
    size: [540, 960],
    seconds: 6,
    fps: 24,
    crf: 25,
    blobs: [
      [38, 1, 2, 0.0, 1.1, 0.42],
      [340, 2, 1, 2.1, 0.4, 0.38],
      [188, 1, 3, 4.0, 2.6, 0.4],
      [262, 3, 2, 1.3, 5.0, 0.44],
    ],
  },
];

function hsl(hue, saturation, lightness) {
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hp = ((((hue % 360) + 360) % 360) / 60) % 6;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = lightness - c / 2;
  return [r + m, g + m, b + m];
}

function frame(clip, t, buf) {
  const [w, h] = clip.grid;
  const phase = (2 * Math.PI * t) / clip.seconds;
  const live = clip.blobs.map(([hue, kx, ky, px, py, radius]) => ({
    x: w * (0.5 + 0.42 * Math.sin(kx * phase + px)),
    y: h * (0.5 + 0.42 * Math.cos(ky * phase + py)),
    radius,
    color: hsl(hue, 0.78, 0.6),
  }));
  let o = 0;
  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const nx = x / (w - 1);
      let r = 0.043 + 0.05 * ny;
      let g = 0.063 + 0.04 * ny;
      let b = 0.149 + 0.09 * ny;
      for (const blob of live) {
        const dx = (x - blob.x) / w;
        const dy = (y - blob.y) / h;
        const weight = 0.85 * Math.exp((-3.2 * (dx * dx + dy * dy)) / (blob.radius * blob.radius));
        r += blob.color[0] * weight;
        g += blob.color[1] * weight;
        b += blob.color[2] * weight;
      }
      const ex = 2 * nx - 1;
      const ey = 2 * ny - 1;
      const vignette = 1 - 0.22 * (ex * ex + ey * ey);
      buf[o++] = Math.min(255, Math.round(r * 255 * vignette));
      buf[o++] = Math.min(255, Math.round(g * 255 * vignette));
      buf[o++] = Math.min(255, Math.round(b * 255 * vignette));
    }
  }
}

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "ignore", "inherit"] });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}`))));
  });
}

async function encode(clip) {
  const [gw, gh] = clip.grid;
  const [w, h] = clip.size;
  const target = path.join(outDir, clip.name);
  const ffmpeg = spawn(
    "ffmpeg",
    [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${gw}x${gh}`, "-r", String(clip.fps), "-i", "pipe:0",
      "-vf", `scale=${w}:${h}:flags=bicubic`,
      "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-crf", String(clip.crf),
      "-g", String(clip.fps * 2), "-movflags", "+faststart", "-an",
      target,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const exited = new Promise((resolve, reject) => {
    ffmpeg.on("error", reject);
    ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${target}: ffmpeg exit ${code}`))));
  });
  ffmpeg.stdin.on("error", () => {});
  const buf = Buffer.alloc(gw * gh * 3);
  const frames = clip.seconds * clip.fps;
  for (let i = 0; i < frames; i++) {
    frame(clip, i / clip.fps, buf);
    if (!ffmpeg.stdin.write(Buffer.from(buf))) await new Promise((resolve) => ffmpeg.stdin.once("drain", resolve));
  }
  ffmpeg.stdin.end();
  await exited;
  console.log(`wrote ${path.relative(process.cwd(), target)}`);
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  for (const clip of CLIPS) await encode(clip);
  const poster = path.join(outDir, "sample-poster.jpg");
  await run(["-i", path.join(outDir, CLIPS[0].name), "-frames:v", "1", "-q:v", "4", poster]);
  console.log(`wrote ${path.relative(process.cwd(), poster)}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
