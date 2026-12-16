/**
 * A deterministic ZIP of stored (uncompressed) files: entries sorted by
 * name, every date fixed to 1980-01-01 00:00, no extra fields, no comments,
 * no permissions. The same files always give the same bytes, so a rerun
 * with an unchanged deck uploads archives with the same SHA-256.
 *
 * Videos and PNGs are already compressed, so storing costs little and keeps
 * this pure Node: `zlib.crc32` is the only helper it needs.
 */

import zlib from "node:zlib";

const DOS_DATE_1980_01_01 = (0 << 9) | (1 << 5) | 1;
const UTF8_NAMES = 0x0800;
const MAX_U32 = 0xffffffff;

/**
 * @param {Array<{name: string, data: Buffer}>} entries relative paths with "/"
 * @returns {Buffer}
 */
export function storedZip(entries) {
  const sorted = [...entries].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  const locals = [];
  const centrals = [];
  let offset = 0;
  const seen = new Set();
  for (const { name, data } of sorted) {
    if (seen.has(name)) throw new Error(`duplicate ZIP entry ${name}`);
    seen.add(name);
    if (!name || name.startsWith("/") || name.includes("\\"))
      throw new Error(`unsafe ZIP entry name ${name}`);
    const nameBytes = Buffer.from(name, "utf8");
    if (data.length >= MAX_U32) throw new Error(`${name} is too large to zip`);
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed: 2.0
    local.writeUInt16LE(UTF8_NAMES, 6);
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10); // time 00:00:00
    local.writeUInt16LE(DOS_DATE_1980_01_01, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // made by: MS-DOS 2.0, so no Unix mode bits
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8_NAMES, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(DOS_DATE_1980_01_01, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    // extra, comment, disk start, internal and external attributes: all 0
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  if (offset + centralSize >= MAX_U32)
    throw new Error("the archive is too large for a ZIP without ZIP64");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(sorted.length, 8);
  end.writeUInt16LE(sorted.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/**
 * Reads a ZIP this module wrote (stored entries only) back into
 * {name: Buffer}. For tests and checks; it refuses anything else.
 * @param {Buffer} zip
 * @returns {Record<string, Buffer>}
 */
export function readStoredZip(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("not a ZIP");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("bad entry");
    if (zip.readUInt16LE(at + 10) !== 0) throw new Error("not stored");
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const dataAt = local + 30 + zip.readUInt16LE(local + 26);
    const data = zip.subarray(dataAt, dataAt + size);
    if (zlib.crc32(data) !== zip.readUInt32LE(at + 16))
      throw new Error(`bad CRC for ${name}`);
    files[name] = data;
    at += 46 + nameLength;
  }
  return files;
}
