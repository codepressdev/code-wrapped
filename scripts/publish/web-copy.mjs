/**
 * Web copies of cuts too large for hosting. CodePress hosting serves each
 * file up to 20 MiB, and a full cut (up to 140 s) at the social bitrate can be larger, so
 * `publish` re-encodes such a cut into a private temp folder at a bitrate
 * worked out from its length, aiming under ~19 MiB: H.264, the same frame
 * size and rate, the audio kept, `+faststart`. The person's own files are
 * never touched.
 */

import fs from "node:fs";

/** The largest file CodePress hosting serves (20 MiB). */
export const HOSTED_FILE_MAX_BYTES = 20 * 1024 * 1024;
/** What a web copy aims for, leaving room for the container's overhead. */
export const WEB_COPY_TARGET_BYTES = 19 * 1024 * 1024;
export const WEB_COPY_AUDIO_KBPS = 128;
const MIN_VIDEO_KBPS = 200;

/** Seconds from ffmpeg's "Duration: HH:MM:SS.ss" line, or null. */
export function parseDuration(text) {
  const m = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(String(text));
  if (!m) return null;
  const seconds = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return seconds > 0 ? seconds : null;
}

/** The video bitrate (kbit/s) that lands `seconds` of video under `targetBytes`. */
export function webCopyVideoKbps(seconds, targetBytes = WEB_COPY_TARGET_BYTES) {
  const totalKbps = (targetBytes * 8) / 1000 / seconds;
  return Math.max(
    MIN_VIDEO_KBPS,
    Math.floor(totalKbps * 0.96 - WEB_COPY_AUDIO_KBPS),
  );
}

/** ffmpeg arguments for one web copy. */
export function webCopyArgs({ input, output, videoKbps }) {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-y",
    "-i",
    input,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-c:v",
    "libx264",
    "-profile:v",
    "high",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "medium",
    "-b:v",
    `${videoKbps}k`,
    "-maxrate",
    `${videoKbps}k`,
    "-bufsize",
    `${videoKbps * 2}k`,
    "-c:a",
    "aac",
    "-b:a",
    `${WEB_COPY_AUDIO_KBPS}k`,
    "-map_metadata",
    "-1",
    "-movflags",
    "+faststart",
    output,
  ];
}

/**
 * Makes a web copy of `input` at `output`, at most `maxBytes`. Tries the
 * computed bitrate, then once more at 80% of it if the first copy came out
 * too large.
 *
 * @param {{
 *   input: string, output: string, ffmpeg: string,
 *   run: (bin: string, args: string[]) => string,
 *   maxBytes?: number, targetBytes?: number,
 * }} options `run` returns stderr text and throws on a non-zero exit
 * @returns {{ok: true, bytes: number, videoKbps: number} | {ok: false, reason: string}}
 */
export function makeWebCopy({
  input,
  output,
  ffmpeg,
  run,
  maxBytes = HOSTED_FILE_MAX_BYTES,
  targetBytes = WEB_COPY_TARGET_BYTES,
}) {
  let probe = "";
  try {
    probe = run(ffmpeg, ["-hide_banner", "-nostdin", "-i", input]);
  } catch (error) {
    // `ffmpeg -i` with no output exits 1 and prints the input's details.
    probe = `${error?.stderr ?? ""}${error?.stdout ?? ""}`;
  }
  const seconds = parseDuration(probe);
  if (!seconds)
    return { ok: false, reason: "ffmpeg could not read its length" };
  let videoKbps = webCopyVideoKbps(seconds, targetBytes);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      run(ffmpeg, webCopyArgs({ input, output, videoKbps }));
    } catch (error) {
      const said = String(error?.stderr ?? error?.message ?? "")
        .trim()
        .split("\n")
        .pop();
      return { ok: false, reason: `ffmpeg failed${said ? `: ${said}` : ""}` };
    }
    const bytes = fs.existsSync(output) ? fs.statSync(output).size : 0;
    if (bytes > 0 && bytes <= maxBytes) return { ok: true, bytes, videoKbps };
    videoKbps = Math.max(MIN_VIDEO_KBPS, Math.floor(videoKbps * 0.8));
  }
  return { ok: false, reason: "the copy stayed over the size limit" };
}
