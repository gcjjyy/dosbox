// WinImage IMZ is a ZIP with one raw disk. The member name can be in a
// legacy code page. Compare the bytes only and never use it as a path.
const MAX_BYTES = 4 * 1024 * 1024;
const INVALID = "IMZ 파일이 손상되었거나 지원하지 않는 형식입니다.";

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return value;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return ~crc >>> 0;
}

function zipMember(bytes, view) {
  const u16 = offset => view.getUint16(offset, true);
  const u32 = offset => view.getUint32(offset, true);
  // The end record is followed by at most 65535 bytes of ZIP comment.
  let end = bytes.length - 22;
  const first = Math.max(0, end - 65535);
  while (end >= first && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < first || u32(end + 4) !== 0) throw new Error(INVALID);
  if (u16(end + 8) !== 1 || u16(end + 10) !== 1) {
    throw new Error("IMZ 안에는 디스켓 이미지가 하나만 있어야 합니다.");
  }

  // Require a single local header, its payload, then one central record.
  const central = u32(end + 16);
  if (central < 30 || central + 46 > end || central + u32(end + 12) !== end ||
      u32(central) !== 0x02014b50 || u16(central + 34) || u32(central + 42)) {
    throw new Error(INVALID);
  }
  const nameLength = u16(central + 28);
  const nameEnd = central + 46 + nameLength;
  const attrs = u32(central + 38);
  const unixType = attrs >>> 28;
  if (!nameLength || nameEnd + u16(central + 30) + u16(central + 32) !== end ||
      bytes[nameEnd - 1] === 0x2f || (attrs & 0x10) ||
      (bytes[central + 5] === 3 && unixType && unixType !== 8)) {
    throw new Error(INVALID);
  }

  const flags = u16(central + 8);
  const method = u16(central + 10);
  if ((flags | u16(6)) & 0x2041) throw new Error("암호화된 IMZ 파일은 지원하지 않습니다.");
  if (method !== 0 && method !== 8) throw new Error("지원하지 않는 IMZ 압축 방식입니다.");
  const start = 30 + nameLength + u16(28);
  if ((flags & ~0x080e) || u32(0) !== 0x04034b50 || u16(6) !== flags || u16(8) !== method ||
      u16(26) !== nameLength || start > central) throw new Error(INVALID);
  for (let i = 0; i < nameLength; i++) {
    if (!bytes[30 + i] || bytes[30 + i] !== bytes[central + 46 + i]) throw new Error(INVALID);
  }

  const compressed = u32(central + 20);
  const stop = start + compressed;
  if (!compressed || stop > central) throw new Error(INVALID);
  // Streaming ZIP writers can leave the CRC and both lengths zero in the
  // local header. Their data descriptor may carry an optional signature.
  const streaming = flags & 8;
  const gap = central - stop;
  if (streaming ? gap !== 12 && !(gap === 16 && u32(stop) === 0x08074b50) : gap !== 0) {
    throw new Error(INVALID);
  }
  for (let i = 0; i < 12; i += 4) {
    const value = u32(central + 16 + i);
    const local = u32(14 + i);
    if (local !== value && !(streaming && local === 0)) throw new Error(INVALID);
    if (streaming && u32(central - 12 + i) !== value) throw new Error(INVALID);
  }
  return {
    data: bytes.subarray(start, stop),
    format: method === 8 ? "deflate-raw" : null,
    crc: u32(central + 16),
    size: u32(central + 24),
  };
}

async function inflate(data, format, size) {
  let decoder;
  try {
    decoder = new DecompressionStream(format);
  } catch {
    throw new Error("이 브라우저에서는 IMZ 압축을 풀 수 없습니다.");
  }
  // Bound each transform's input as well as the output buffer. A single
  // DEFLATE chunk can expand by a factor of more than a thousand.
  let offset = 0;
  const source = new ReadableStream({
    pull(controller) {
      if (offset >= data.length) return controller.close();
      controller.enqueue(data.subarray(offset, offset + 1024));
      offset += 1024;
    },
  });
  const reader = source.pipeThrough(decoder).getReader();
  const output = new Uint8Array(size);
  let written = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > size - written) throw new Error(INVALID);
      output.set(value, written);
      written += value.length;
    }
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error(INVALID);
  }
  if (written !== size) throw new Error(INVALID);
  return output;
}

/** @param {Uint8Array} bytes @returns {Promise<Uint8Array>} */
export async function unpackImz(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 18) throw new Error(INVALID);
  if (bytes.length > MAX_BYTES) throw new Error("IMZ 파일은 4 MiB 이하여야 합니다.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const { data, format, size, crc } = view.getUint16(0) === 0x1f8b
    ? { data: bytes, format: "gzip", size: view.getUint32(bytes.length - 4, true),
        crc: view.getUint32(bytes.length - 8, true) }
    : zipMember(bytes, view);
  // The core checks the precise geometry before mounting.
  if (size < 160 * 1024 || size > MAX_BYTES || size % 512) {
    throw new Error("IMZ 안의 디스켓 이미지 크기가 올바르지 않습니다.");
  }
  if (!format && data.length !== size) throw new Error(INVALID);
  const image = format ? await inflate(data, format, size) : new Uint8Array(data);
  if (crc32(image) !== crc) throw new Error("IMZ 디스켓 이미지의 CRC 오류입니다.");
  return image;
}
