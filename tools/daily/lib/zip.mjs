// zip.mjs — the one file inside a published zip, read in memory. Enough of the format for what Binance publishes: one
// entry, stored or deflated, no zip64, no encryption.
import zlib, { inflateRawSync } from 'node:zlib';

const EOCD = 0x06054b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;

export function unzipOne(buf) {
  let at = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      at = i;
      break;
    }
  }
  if (at < 0) throw new Error('not a zip: no end record');
  const entries = buf.readUInt16LE(at + 10), dir = buf.readUInt32LE(at + 16);
  if (entries !== 1) throw new Error(`a zip with ${entries} files, not one`);
  if (buf.readUInt32LE(dir) !== CENTRAL) throw new Error('not a zip: no directory');
  const flags = buf.readUInt16LE(dir + 8), method = buf.readUInt16LE(dir + 10);
  const crc = buf.readUInt32LE(dir + 16), packed = buf.readUInt32LE(dir + 20), size = buf.readUInt32LE(dir + 24);
  const nameLen = buf.readUInt16LE(dir + 28), local = buf.readUInt32LE(dir + 42);
  const name = buf.subarray(dir + 46, dir + 46 + nameLen).toString('utf8');
  if (flags & 1) throw new Error(`${name}: encrypted`);
  if (packed === 0xffffffff || size === 0xffffffff) throw new Error(`${name}: zip64`);
  if (buf.readUInt32LE(local) !== LOCAL) throw new Error(`${name}: no local header`);
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const body = buf.subarray(start, start + packed);
  if (body.length !== packed) throw new Error(`${name}: cut short`);
  const data = method === 0 ? Buffer.from(body) : method === 8 ? inflateRawSync(body) : null;
  if (!data) throw new Error(`${name}: compression method ${method}`);
  if (data.length !== size) throw new Error(`${name}: ${data.length} bytes, ${size} promised`);
  if (typeof zlib.crc32 === 'function' && zlib.crc32(data) !== crc) throw new Error(`${name}: damaged on the way (its own check sum does not match)`);
  return { name, data };
}
