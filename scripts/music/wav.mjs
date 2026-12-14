// Writes a 16-bit PCM stereo WAV file. Node only: the engine itself never
// touches a file.
import fs from "node:fs";

/** The bytes of a 16-bit PCM stereo WAV (RIFF) holding two Float32Array channels. */
export function encodeWav(left, right, rate = 48000) {
  const frames = Math.min(left.length, right.length);
  const data = frames * 4;
  const buf = Buffer.alloc(44 + data);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + data, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(data, 40);
  let at = 44;
  for (let i = 0; i < frames; i += 1) {
    buf.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, left[i])) * 32767),
      at,
    );
    buf.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, right[i])) * 32767),
      at + 2,
    );
    at += 4;
  }
  return buf;
}

/** Writes the WAV to `file` and returns its size in bytes. */
export function writeWav(file, left, right, rate = 48000) {
  const bytes = encodeWav(left, right, rate);
  fs.writeFileSync(file, bytes);
  return bytes.length;
}
