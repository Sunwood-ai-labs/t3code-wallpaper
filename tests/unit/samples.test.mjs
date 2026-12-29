import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { repo, samples } from "../helpers.mjs";

function boxes(file) {
  const data = fs.readFileSync(path.join(samples, file));
  const find = (type, from = 0) => data.indexOf(Buffer.from(type, "ascii"), from);
  const moov = find("moov");
  return { data, ftyp: find("ftyp"), moov, mdat: find("mdat"), avc1: find("avc1", moov), soun: find("soun") };
}

for (const [file, size] of [["sample-video.mp4", [1280, 720]], ["sample-video-mobile.mp4", [540, 960]]]) {
  test(`${file} is a muted H.264 clip that can start before it is fully downloaded`, () => {
    const { data, ftyp, moov, mdat, avc1, soun } = boxes(file);
    assert.equal(data.readUInt32BE(4), 0x66747970, "the file starts with an ftyp box");
    assert.ok(ftyp > 0 && avc1 > 0, "H.264 track");
    assert.ok(moov > 0 && moov < mdat, "the index comes before the media data (faststart)");
    assert.equal(soun, -1, "no audio track");
    assert.ok(data.length < 1_200_000, `small clip (${data.length} bytes)`);
    const width = data.readUInt16BE(avc1 + 28);
    const height = data.readUInt16BE(avc1 + 30);
    assert.deepEqual([width, height], size);
  });
}

test("the poster is a JPEG frame and the generator is shipped", () => {
  const poster = fs.readFileSync(path.join(samples, "sample-poster.jpg"));
  assert.deepEqual([...poster.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  assert.ok(fs.existsSync(path.join(repo, "tools", "make-samples.mjs")));
});
