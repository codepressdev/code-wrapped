// The deck's one continuous stream of its music.
//
// The deck inlines this file next to the engine, so it follows the engine's
// rules: no imports, no clock, timers or randomness of its own. The deck hands
// in an AudioContext (tests hand in a fake), the engine and a function that
// says where the slide clock is; the deck calls `pump` from its own timer.
//
// The stream renders the endless track (`createTrackRenderer` with `loop`) a
// slice at a time and schedules the slices back to back, so it never stops,
// restarts or crossfades while the viewer taps through the slides. A slide
// change the viewer makes gets one accent on the next beat. When the music
// drifts from the slide clock (a slow start, a stalled tab), the stream jumps
// to the right place at its next bar line that is not yet scheduled, with a
// few milliseconds of crossfade, and the slices stay back to back.

/** Samples per scheduled slice, in seconds. */
export const STREAM_SLICE_S = 0.25;
/** How far the music may sit from the slide clock before it is re-anchored. */
export const STREAM_DRIFT_S = 0.08;
const LEAD_S = 0.05;
const SCHEDULE_S = 0.6;
const RENDER_S = 3;
const XFADE_S = 0.006;
const ACCENT_LEAD_S = 0.03;
const ACCENT_LEVEL = 0.9;
const BLOCK = 1024;

/** Stops a source at `t`; false when it had already stopped. */
function halt(src, t) {
  try {
    src.stop(t);
    return true;
  } catch {
    return false;
  }
}

/**
 * One play of the stream. Options: `engine` (createTrackRenderer,
 * renderAccent), `score`, `ctx`, `sink` (the node it plays into), `from` (the
 * sample of the endless track it starts at), `deck()` (the sample the slide
 * clock is at now, or null while the deck is not playing), `onstart()` (the
 * first slice is scheduled) and `fadeIn`.
 */
export function createStream(o) {
  const engine = o.engine;
  const score = o.score;
  const ctx = o.ctx;
  const rate = ctx.sampleRate;
  const chunk = Math.max(BLOCK, Math.round(rate * STREAM_SLICE_S));
  const beat = (60 * rate) / score.bpm;
  const bar = 4 * beat;
  const xf = Math.max(1, Math.round(rate * XFADE_S));
  const from = Math.max(0, Math.round(o.from || 0));
  const deck = o.deck || (() => null);
  const gain = ctx.createGain();
  gain.connect(o.sink);
  if (o.fadeIn) {
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.01);
  }

  // Frames count the rendered output from 0; frame 0 is sample `from` of the
  // track. `maps` says which track sample each frame plays: a re-anchor
  // starts a new entry.
  let renderer = null;
  let made = 0;
  let cur = null;
  const pend = [];
  const maps = [{ F: 0, pos: from }];
  let seam = null;
  let seamF = -1;
  // The schedule: frame f0 plays at context time t0.
  let t0 = 0;
  let f0 = 0;
  let schedF = 0;
  let started = false;
  let dead = false;
  const segs = [];
  const sources = [];
  const accentTimes = [];
  let accentBuf = null;
  let lastAccent = -Infinity;
  let lastCheck = -1;
  const tmpL = new Float32Array(BLOCK);
  const tmpR = new Float32Array(BLOCK);

  const latency = () =>
    Math.max(
      0,
      Math.min(0.5, (ctx.outputLatency || 0) + (ctx.baseLatency || 0)),
    );
  function posOf(F) {
    let m = maps[0];
    for (let i = 1; i < maps.length && maps[i].F <= F; i += 1) m = maps[i];
    return m.pos + (F - m.F);
  }
  /** The frame scheduled at context time t (beyond the schedule, where it will be). */
  function frameAt(t) {
    if (!started) return null;
    for (let i = segs.length - 1; i >= 0; i -= 1) {
      const s = segs[i];
      if (t < s.at) continue;
      const f = s.F + (t - s.at) * rate;
      if (f < s.F + s.n) return f;
      // Past the schedule: where it will be. Between two slices (one came
      // late): the next one's first frame.
      return i === segs.length - 1 ? f0 + (t - t0) * rate : s.F + s.n;
    }
    return segs.length ? segs[0].F : null;
  }

  function track(src) {
    sources.push(src);
    src.onended = () => {
      src.disconnect();
      const x = sources.indexOf(src);
      if (x >= 0) sources.splice(x, 1);
      if (!sources.length && dead) gain.disconnect();
    };
  }

  // ---- rendering
  function renderInto(rd, l, r, at, n) {
    const got = rd.render(l.subarray(at, at + n), r.subarray(at, at + n), n);
    if (got !== n) throw new Error("the endless track ended");
  }
  function renderBlock() {
    if (!renderer)
      renderer = engine.createTrackRenderer(score, rate, {
        fromSample: from,
        loop: true,
      });
    if (!cur)
      cur = {
        F: made,
        n: 0,
        l: new Float32Array(chunk),
        r: new Float32Array(chunk),
      };
    let n = Math.min(BLOCK, chunk - cur.n);
    if (seam && made < seam.F - xf) n = Math.min(n, seam.F - xf - made);
    else if (seam && made < seam.F) n = Math.min(n, seam.F - made);
    if (seam && made >= seam.F - xf) {
      // The crossfade into the re-anchored track, just before its bar line.
      if (!seam.next)
        seam.next = engine.createTrackRenderer(score, rate, {
          fromSample: seam.to - xf,
          loop: true,
        });
      renderInto(renderer, cur.l, cur.r, cur.n, n);
      renderInto(seam.next, tmpL, tmpR, 0, n);
      const k0 = made - (seam.F - xf);
      for (let i = 0; i < n; i += 1) {
        const x = (k0 + i + 0.5) / xf;
        const a = Math.cos((Math.PI / 2) * x);
        const b = Math.sin((Math.PI / 2) * x);
        cur.l[cur.n + i] = cur.l[cur.n + i] * a + tmpL[i] * b;
        cur.r[cur.n + i] = cur.r[cur.n + i] * a + tmpR[i] * b;
      }
    } else renderInto(renderer, cur.l, cur.r, cur.n, n);
    cur.n += n;
    made += n;
    if (seam && made === seam.F) {
      renderer = seam.next;
      seam = null;
    }
    if (cur.n === chunk) {
      pend.push(cur);
      cur = null;
    }
  }

  /** The frame the speaker plays now (fractional), or null before the start. */
  function heardFrame() {
    return frameAt(ctx.currentTime - latency());
  }
  // Frames to drop before the first slice so the music starts where the
  // slide clock will be when it is heard.
  function startFrame() {
    const want = deck();
    if (want === null || want === undefined) return 0;
    const lead = (LEAD_S + latency()) * rate;
    return Math.max(0, Math.round(want + lead - from));
  }
  function wantsRender() {
    if (dead) return false;
    if (!started) return made < startFrame() + chunk;
    const now = frameAt(ctx.currentTime);
    return made - (now === null ? schedF : now) < RENDER_S * rate;
  }

  // ---- scheduling
  function schedule() {
    const now = ctx.currentTime;
    if (!started) {
      const s = startFrame();
      while (pend.length && pend[0].F + pend[0].n <= s) pend.shift();
      if (!pend.length || pend[0].F > s) return;
      const c = pend[0];
      const off = s - c.F;
      if (off > 0) {
        c.l = c.l.subarray(off);
        c.r = c.r.subarray(off);
        c.F += off;
        c.n -= off;
      }
      t0 = now + LEAD_S;
      f0 = c.F;
    }
    while (pend.length) {
      const c = pend[0];
      let at = t0 + (c.F - f0) / rate;
      if (started && at > now + SCHEDULE_S) break;
      if (at < now) {
        // Rendering fell behind: the rest plays a little later rather
        // than skipping; the drift check brings it back on time.
        t0 = now + LEAD_S;
        f0 = c.F;
        at = t0;
      }
      const buf = ctx.createBuffer(2, c.n, rate);
      buf.copyToChannel(c.l.subarray(0, c.n), 0);
      buf.copyToChannel(c.r.subarray(0, c.n), 1);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(gain);
      src.start(at);
      track(src);
      segs.push({ at, F: c.F, n: c.n, pos: posOf(c.F) });
      if (segs.length > 64) segs.shift();
      // Re-anchors before the oldest slice kept no longer place any frame.
      while (maps.length > 1 && maps[1].F <= segs[0].F) maps.shift();
      schedF = c.F + c.n;
      pend.shift();
      if (!started) {
        started = true;
        if (o.onstart) o.onstart();
      }
    }
  }

  // ---- drift
  function check() {
    if (!started || seam || dead || ctx.state !== "running") return;
    // While the context's clock stands still (its output is starting) the
    // drift is still growing: measure once it moves.
    // Nor before the first slice is heard.
    const t = ctx.currentTime;
    if (t === lastCheck || t - latency() < segs[0].at) return;
    lastCheck = t;
    const want = deck();
    if (want === null || want === undefined) return;
    const hf = heardFrame();
    if (hf === null || hf < seamF) return;
    const d = want - posOf(hf);
    if (Math.abs(d) <= STREAM_DRIFT_S * rate) return;
    reanchor(d);
  }
  /**
   * Moves the track by `d` samples at the first bar line of the moved track
   * that is not scheduled yet; frames already rendered past it are redone.
   */
  function reanchor(d) {
    const first = schedF + xf;
    const there = posOf(first) + d;
    let k = Math.ceil(there / bar - 1e-9);
    let F = first + Math.round(Math.round(k * bar) - there);
    while (F - xf < made && made < F) {
      k += 1;
      F = first + Math.round(Math.round(k * bar) - there);
    }
    const to = Math.round(k * bar);
    maps.push({ F, pos: to });
    seamF = F;
    if (F > made) {
      seam = { F, to, next: null };
      return;
    }
    // Already rendered past the seam: mix the crossfade into those frames
    // and throw away the rest.
    const next = engine.createTrackRenderer(score, rate, {
      fromSample: to - xf,
      loop: true,
    });
    const all = cur ? pend.concat([cur]) : pend.slice();
    let done = 0;
    while (done < xf) {
      const f = F - xf + done;
      const c = all.find((x) => f >= x.F && f < x.F + x.n);
      const at = f - c.F;
      const n = Math.min(BLOCK, xf - done, c.n - at);
      renderInto(next, tmpL, tmpR, 0, n);
      for (let i = 0; i < n; i += 1) {
        const x = (done + i + 0.5) / xf;
        const a = Math.cos((Math.PI / 2) * x);
        const b = Math.sin((Math.PI / 2) * x);
        c.l[at + i] = c.l[at + i] * a + tmpL[i] * b;
        c.r[at + i] = c.r[at + i] * a + tmpR[i] * b;
      }
      done += n;
    }
    const keep = all.filter((x) => x.F < F);
    const last = keep[keep.length - 1];
    pend.length = 0;
    cur = null;
    // Only frames after the schedule are here: never the trimmed first slice.
    for (const x of keep) {
      if (x === last && x.F + x.n > F) x.n = F - x.F;
      if (x === last && x.n < chunk) cur = x;
      else pend.push(x);
    }
    made = F;
    renderer = next;
  }

  // ---- the accent
  function accentBuffer() {
    if (!accentBuf) {
      const a = engine.renderAccent(score, rate, ACCENT_LEVEL);
      accentBuf = ctx.createBuffer(2, a.left.length, rate);
      accentBuf.copyToChannel(a.left, 0);
      accentBuf.copyToChannel(a.right, 1);
    }
    return accentBuf;
  }
  /**
   * The viewer changed slide: one accent on the running track's next beat,
   * never two on one beat. Returns its context time, or -1 for none.
   */
  function nav() {
    if (!started || dead) return -1;
    const t = ctx.currentTime + ACCENT_LEAD_S;
    const f = frameAt(t);
    if (f === null) return -1;
    const p = posOf(f);
    let fb = f + (Math.ceil(p / beat - 1e-6) * beat - p);
    // A re-anchor before that beat: its bar line is the beat.
    for (const m of maps) if (m.F > f && m.F <= fb) fb = m.F;
    const at = t + (fb - f) / rate;
    if (Math.abs(at - lastAccent) < (0.5 * beat) / rate) return -1;
    lastAccent = at;
    const src = ctx.createBufferSource();
    src.buffer = accentBuffer();
    src.connect(gain);
    src.start(at);
    track(src);
    accentTimes.push(at);
    if (accentTimes.length > 32) accentTimes.shift();
    return at;
  }

  /**
   * Renders and schedules while `more()` allows; returns how many ms until it
   * wants to run again.
   */
  function pump(more) {
    if (dead) return -1;
    check();
    schedule();
    while (wantsRender() && more()) {
      renderBlock();
      if (!started) schedule();
    }
    schedule();
    if (started && !accentBuf && more()) accentBuffer();
    return wantsRender() ? 0 : 150;
  }

  /**
   * Stops every sound of this play and lets every node go at once, so
   * nothing waits on an `ended` event a suspended context would never fire.
   */
  function stop() {
    if (dead) return;
    dead = true;
    renderer = null;
    seam = null;
    pend.length = 0;
    cur = null;
    for (const src of sources.splice(0)) {
      halt(src, 0);
      src.onended = null;
      src.disconnect();
    }
    gain.disconnect();
  }

  return {
    pump,
    nav,
    stop,
    /** The track sample the speaker plays now, or null before the start. */
    heard() {
      const f = heardFrame();
      return f === null ? null : posOf(f);
    },
    /** The track sample scheduled at context time t. */
    posAt(t) {
      const f = frameAt(t);
      return f === null ? null : posOf(f);
    },
    get started() {
      return started;
    },
    get dead() {
      return dead;
    },
    /** The recent slices scheduled: { at, F, n, pos }. */
    timeline() {
      return segs.map((s) => ({ at: s.at, F: s.F, n: s.n, pos: s.pos }));
    },
    /** The context times of the recent accents. */
    accents() {
      return accentTimes.slice();
    },
    get from() {
      return from;
    },
  };
}
