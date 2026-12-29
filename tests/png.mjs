// Decodes 8-bit non-interlaced PNG screenshots from the DevTools protocol into RGBA pixels.
import zlib from "node:zlib";

export function decodePng(buffer) {
  const signature = buffer.subarray(0, 8).toString("hex");
  if (signature !== "89504e470d0a1a0a") throw new Error("not a PNG file");
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error("unsupported PNG format");
      channels = [0, 0, 3, 1, 2, 0, 4][data[9]];
    } else if (type === "IDAT") idat.push(data);
    offset += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = y * stride;
    const previous = row - stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x];
      const left = x >= channels ? pixels[row + x - channels] : 0;
      const up = y > 0 ? pixels[previous + x] : 0;
      const corner = y > 0 && x >= channels ? pixels[previous + x - channels] : 0;
      pixels[row + x] = (value + (filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, corner) : 0)) & 255;
    }
  }
  return { width, height, channels, pixels };
}

function paeth(left, up, corner) {
  const estimate = left + up - corner;
  const distances = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - corner)];
  return distances[0] <= distances[1] && distances[0] <= distances[2] ? left : distances[1] <= distances[2] ? up : corner;
}

export function sample(png, columns, rows, region = [0, 0, 1, 1]) {
  const [x0, y0, x1, y1] = region;
  const points = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = Math.round(x0 * (png.width - 1) + ((column + 0.5) / columns) * (x1 - x0) * (png.width - 1));
      const y = Math.round(y0 * (png.height - 1) + ((row + 0.5) / rows) * (y1 - y0) * (png.height - 1));
      const index = (y * png.width + x) * png.channels;
      points.push([png.pixels[index], png.pixels[index + 1], png.pixels[index + 2]]);
    }
  }
  return points;
}

export function changedRatio(before, after, threshold = 12) {
  let changed = 0;
  for (let index = 0; index < before.length; index++) {
    if (Math.max(...[0, 1, 2].map((channel) => Math.abs(before[index][channel] - after[index][channel]))) > threshold) changed += 1;
  }
  return changed / before.length;
}
