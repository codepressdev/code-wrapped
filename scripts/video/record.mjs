/**
 * Frame capture and encoding: seeks the deck to each planned frame, takes a
 * screenshot and streams it to ffmpeg. The page driver and the encoder are
 * passed in, so tests run the whole loop without a browser or ffmpeg.
 */

import { spawn } from "node:child_process";

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
/** Chunks a PNG needs to draw; everything else (text, time, EXIF, profiles) is dropped. */
const KEEP_CHUNKS = new Set(["IHDR", "PLTE", "tRNS", "sRGB", "IDAT", "IEND"]);

/** A PNG with only the chunks it needs to draw: no text, time, EXIF or profile names. */
export function stripPngMetadata(buf) {
  if (!Buffer.isBuffer(buf) || !buf.subarray(0, 8).equals(PNG_SIGNATURE))
    throw new Error("not a PNG");
  const parts = [PNG_SIGNATURE];
  let at = 8;
  while (at + 12 <= buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString("latin1", at + 4, at + 8);
    const end = at + 12 + len;
    if (end > buf.length) throw new Error("truncated PNG");
    if (KEEP_CHUNKS.has(type)) parts.push(buf.subarray(at, end));
    at = end;
    if (type === "IEND") break;
  }
  return Buffer.concat(parts);
}

/**
 * Starts ffmpeg reading PNG frames on stdin. Resolves `end()` once it has
 * written its files. `abort()` forces the exit `forceAfterMs` after asking.
 */
export function spawnEncoder(ffmpegPath, args, { forceAfterMs = 5000 } = {}) {
  const child = spawn(ffmpegPath, args, {
    stdio: ["pipe", "ignore", "pipe"],
    windowsHide: true,
  });
  let stderr = "";
  child.stderr.on("data", (d) => {
    stderr = (stderr + d).slice(-8000);
  });
  const exited = new Promise((resolve) => {
    child.once("error", (error) => resolve({ code: null, error }));
    child.once("close", (code) => resolve({ code }));
  });
  let broken = null;
  child.stdin.on("error", (error) => {
    broken = error;
  });
  const failure = (r) =>
    new Error(
      `ffmpeg failed${r.code !== null ? ` (exit ${r.code})` : ""}: ${(r.error?.message ?? stderr).trim().split("\n").slice(-4).join(" | ")}`,
    );
  return {
    async write(frame) {
      if (broken) throw failure(await exited);
      if (child.stdin.write(frame)) return;
      const outcome = await Promise.race([
        new Promise((r) => child.stdin.once("drain", () => r(null))),
        exited,
      ]);
      if (outcome) throw failure(outcome);
    },
    async end() {
      child.stdin.end();
      const r = await exited;
      if (r.code !== 0) throw failure(r);
    },
    pid: child.pid,
    /** Stops ffmpeg and resolves once it has exited (forced after forceAfterMs). */
    async abort() {
      child.stdin.destroy();
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill();
      const timer = setTimeout(() => child.kill("SIGKILL"), forceAfterMs);
      timer.unref?.();
      await exited;
      clearTimeout(timer);
    },
    /** Immediate stop, for a process that is itself being interrupted. Resolves on exit. */
    kill() {
      child.stdin.destroy();
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      return exited;
    },
  };
}

/** Every frame of a plan as { slide, t }, in order. */
export function frameList(plan) {
  return plan.segments.flatMap((seg) =>
    seg.times.map((t) => ({ slide: seg.slide, t })),
  );
}

/**
 * Records one cut: each tab seeks the deck to a frame's slide and slide
 * time and captures it; frames go to the encoder strictly in order. Tabs
 * run at most `ahead` frames past the encoder, so memory stays bounded.
 * `onProgress(done, total)` is called once per second of video.
 */
export async function recordCut({
  tabs,
  plan,
  encoder,
  onProgress = () => {},
  ahead = 8,
}) {
  const frames = frameList(plan);
  const ready = new Map();
  let next = 0; // next frame to hand to a tab
  let written = 0; // next frame to write
  let failed = null;
  // One shared wake-up: every waiter re-checks its own condition.
  const waiters = new Set();
  const waitForSlot = () => new Promise((r) => waiters.add(r));
  const wake = () => {
    for (const r of waiters) r();
    waiters.clear();
  };
  const worker = async (tab) => {
    while (!failed && next < frames.length) {
      if (next - written >= ahead * tabs.length) {
        await waitForSlot();
        continue;
      }
      const k = next++;
      await tab.seek(frames[k].slide, frames[k].t);
      ready.set(k, await tab.capture());
      wake();
    }
  };
  const writer = async () => {
    while (!failed && written < frames.length) {
      if (!ready.has(written)) {
        await waitForSlot();
        continue;
      }
      const buf = ready.get(written);
      ready.delete(written);
      await encoder.write(buf);
      written += 1;
      if (written % plan.fps === 0) onProgress(written, frames.length);
      wake();
    }
  };
  const run = (fn) =>
    fn().catch((error) => {
      failed ??= error;
      wake();
    });
  try {
    await Promise.all([
      ...tabs.map((tab) => run(() => worker(tab))),
      run(writer),
    ]);
    if (failed) throw failed;
    await encoder.end();
  } catch (error) {
    await encoder.abort?.();
    throw error;
  }
  return written;
}
