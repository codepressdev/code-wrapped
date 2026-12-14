export declare function encodeWav(
  left: Float32Array,
  right: Float32Array,
  rate?: number,
): Buffer;
export declare function writeWav(
  file: string,
  left: Float32Array,
  right: Float32Array,
  rate?: number,
): number;
