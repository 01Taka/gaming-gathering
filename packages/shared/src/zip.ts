// 小さな ZIP の読み書き（外部ライブラリなし）
// 書き出しは、1作品の ZIP は無圧縮（makeZip）、全作品のバックアップは圧縮（makeSmallZip）。
// 読み込みは無圧縮と deflate に対応する。ブラウザと Node.js（22 以降）の両方で動く。

/** ZIP に入っているファイル */
export type ZipFile = { name: string; data: Uint8Array<ArrayBuffer> };
/** ZIP に入れるファイル。deflated は、先に圧縮してあるときの中身 */
type ZipInput = {
  name: string;
  data: Uint8Array<ArrayBuffer> | string;
  deflated?: Uint8Array<ArrayBuffer>;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** 圧縮した ZIP を作る。縮まないファイル（画像や音）と、圧縮できないブラウザでは無圧縮で入れる */
export async function makeSmallZip(files: ZipInput[]): Promise<Uint8Array<ArrayBuffer>> {
  const packed: ZipInput[] = [];
  for (const file of files) {
    const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const deflated = await deflateRaw(data);
    packed.push({
      name: file.name,
      data,
      ...(deflated && deflated.length < data.length ? { deflated } : {}),
    });
  }
  return makeZip(packed);
}

/** ZIP を作る（圧縮はしない） */
export function makeZip(files: ZipInput[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const crc = crc32(data);
    const body = file.deflated ?? data;
    const method = file.deflated ? 8 : 0;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // 必要バージョン
    local.setUint16(6, 0x0800, true); // ファイル名は UTF-8
    local.setUint16(8, method, true);
    local.setUint16(10, 0, true);
    local.setUint16(12, 0x21, true); // 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, body.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, body);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, method, true);
    cd.setUint16(12, 0, true);
    cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, body.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);

    offset += 30 + name.length + body.length;
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of all) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

async function deflateRaw(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null; // 古いブラウザ
  }
}

async function inflateRaw(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * ZIP の中のファイルを読む（フォルダ自体は含まない）。maxTotal は展開後の合計サイズの上限（バイト）
 */
export async function readZip(
  input: ArrayBuffer | Uint8Array<ArrayBuffer>,
  options: { maxTotal?: number } = {},
): Promise<ZipFile[]> {
  const maxTotal = options.maxTotal ?? Infinity;
  let total = 0;
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let endPos = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      endPos = i;
      break;
    }
  }
  if (endPos < 0) throw new Error("ZIPファイルではないようです");

  const count = view.getUint16(endPos + 10, true);
  let pos = view.getUint32(endPos + 16, true);
  const files: ZipFile[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) throw new Error("ZIPファイルが壊れています");
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const size = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localPos = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;

    const localNameLen = view.getUint16(localPos + 26, true);
    const localExtraLen = view.getUint16(localPos + 28, true);
    const start = localPos + 30 + localNameLen + localExtraLen;
    const raw = bytes.subarray(start, start + compressedSize);
    total += size;
    if (total > maxTotal) throw new Error("ZIPの中身が大きすぎます");
    let data: Uint8Array<ArrayBuffer>;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error(`対応していない圧縮方式です（${name}）`);
    if (data.length !== size) throw new Error(`ZIPファイルが壊れています（${name}）`);
    files.push({ name, data });
  }
  return files;
}
