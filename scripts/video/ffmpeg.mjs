/**
 * ffmpeg argument lists for the social cuts. Frames arrive as PNGs on stdin;
 * one process can write several outputs from the same frames (the 9:16 cut
 * and the 4:5 feed cut share every frame).
 */

export const SIZES = {
  "9x16": { width: 1080, height: 1920 },
  "4x5": { width: 1080, height: 1350 },
};
/** Keeps a full cut (140 s at most) at about 70 MB, with room for the audio track. */
export const MAX_VIDEO_KBPS = 4000;
export const AUDIO_FADE_S = 1;

const seconds = (ms) => (Math.round(ms) / 1000).toFixed(3);
const hex = (c) => `0x${String(c).replace(/^#/, "").toLowerCase()}`;
const BT709 = "out_color_matrix=bt709:out_range=tv";

/** The 9:16 frame as is, converted to BT.709 YUV 4:2:0. */
function portraitChain(input, label) {
  const { width, height } = SIZES["9x16"];
  return `[${input}]scale=${width}:${height}:flags=lanczos:${BT709},format=yuv420p,setsar=1[${label}]`;
}

/**
 * The 9:16 stage centred in a 4:5 frame, the sides filled with each slide's
 * own background colour, switched on the frames that slide is shown.
 */
function feedChain(input, label, segments) {
  const { width, height } = SIZES["4x5"];
  const stageW = Math.round((height * 9) / 16 / 2) * 2;
  const boxes = segments
    .map(
      (s) =>
        `drawbox=x=0:y=0:w=iw:h=ih:color=${hex(s.bg)}:t=fill:enable='between(n,${s.firstFrame},${s.firstFrame + s.frames - 1})'`,
    )
    .join(",");
  return [
    `[${input}]split=2[${label}b][${label}f]`,
    `[${label}b]crop=${width}:${height}:0:0${boxes ? `,${boxes}` : ""}[${label}bg]`,
    `[${label}f]scale=${stageW}:${height}:flags=lanczos[${label}fg]`,
    `[${label}bg][${label}fg]overlay=(W-w)/2:0,scale=${width}:${height}:${BT709},format=yuv420p,setsar=1[${label}]`,
  ].join(";");
}

/**
 * AAC codes 1024 samples a frame and the encoder adds one priming frame, so
 * the audio ends a frame before the last whole frame inside the picture:
 * the file is never longer than its video.
 */
export function audioLengthMs(durationMs, sampleRate = 48000) {
  const samples = Math.floor((durationMs / 1000) * sampleRate);
  const frames = Math.max(1, Math.floor(samples / 1024) - 1);
  return (frames * 1024 * 1000) / sampleRate;
}

/** Silence, or the person's track padded with silence or trimmed, faded out over the last second. */
function audioChain(videoMs, hasAudio, labels) {
  const durationMs = audioLengthMs(videoMs);
  const d = (durationMs / 1000).toFixed(6);
  const fadeStart = seconds(Math.max(0, durationMs - AUDIO_FADE_S * 1000));
  const shape =
    "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";
  const body = hasAudio
    ? `[1:a]${shape},apad,atrim=0:${d},asetpts=PTS-STARTPTS,afade=t=out:st=${fadeStart}:d=${AUDIO_FADE_S}`
    : `[1:a]${shape},atrim=0:${d},asetpts=PTS-STARTPTS`;
  return labels.length === 1
    ? `${body}[${labels[0]}]`
    : `${body},asplit=${labels.length}${labels.map((l) => `[${l}]`).join("")}`;
}

/** Codec and container options for one output: H.264 High, AAC, faststart, no metadata. */
export function outputArgs({ video, audio, fps, file }) {
  return [
    "-map",
    `[${video}]`,
    "-map",
    `[${audio}]`,
    "-c:v",
    "libx264",
    "-profile:v",
    "high",
    "-preset",
    "medium",
    "-crf",
    "20",
    "-maxrate",
    `${MAX_VIDEO_KBPS}k`,
    "-bufsize",
    `${MAX_VIDEO_KBPS * 2}k`,
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(fps),
    "-g",
    String(fps * 2),
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-color_range",
    "tv",
    // Drops x264's SEI note, which names the encoder build and its settings.
    "-bsf:v",
    "filter_units=remove_types=6",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "48000",
    "-ac",
    "2",
    "-map_metadata",
    "-1",
    "-map_chapters",
    "-1",
    "-fflags",
    "+bitexact",
    "-flags:v",
    "+bitexact",
    "-flags:a",
    "+bitexact",
    "-movflags",
    "+faststart",
    file,
  ];
}

/**
 * One ffmpeg run: PNG frames on stdin, then every output of this cut.
 * outputs: [{ file, aspect: "9x16" | "4x5" }]; segments come from the frame
 * plan (for the feed cut's side colours).
 */
export function encodeArgs({
  fps,
  durationMs,
  segments,
  outputs,
  audio = null,
}) {
  if (!outputs.length) throw new Error("encodeArgs needs at least one output");
  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "image2pipe",
    "-framerate",
    String(fps),
    "-c:v",
    "png",
    "-i",
    "pipe:0",
  ];
  if (audio) args.push("-i", audio);
  else
    args.push(
      "-f",
      "lavfi",
      "-i",
      "anullsrc=channel_layout=stereo:sample_rate=48000",
    );
  const vLabels = outputs.map((_, k) => `v${k}`);
  const aLabels = outputs.map((_, k) => `a${k}`);
  const inputs = outputs.length === 1 ? ["0:v"] : vLabels.map((l) => `${l}in`);
  const graph = [];
  if (outputs.length > 1)
    graph.push(
      `[0:v]split=${outputs.length}${inputs.map((l) => `[${l}]`).join("")}`,
    );
  outputs.forEach((o, k) => {
    graph.push(
      o.aspect === "4x5"
        ? feedChain(inputs[k], vLabels[k], segments)
        : portraitChain(inputs[k], vLabels[k]),
    );
  });
  graph.push(audioChain(durationMs, Boolean(audio), aLabels));
  args.push("-filter_complex", graph.join(";"));
  outputs.forEach((o, k) => {
    args.push(
      ...outputArgs({
        video: vLabels[k],
        audio: aLabels[k],
        fps,
        file: o.file,
      }),
    );
  });
  return args;
}
