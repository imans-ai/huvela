/**
 * Image files for the intranet's attachment tests: the headers the checks read (size, Exif, XMP),
 * nothing a browser would need to paint them. Fictional bytes only.
 */
const bytes = (...parts: (Uint8Array | readonly number[] | string)[]): Uint8Array => {
  const arrays = parts.map(part => (typeof part === 'string' ? new TextEncoder().encode(part) : part instanceof Uint8Array ? part : new Uint8Array(part)));
  const out = new Uint8Array(arrays.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of arrays) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
};

const be32 = (value: number) => [(value >>> 24) & 0xFF, (value >>> 16) & 0xFF, (value >>> 8) & 0xFF, value & 0xFF];
const be16 = (value: number) => [(value >>> 8) & 0xFF, value & 0xFF];
const le32 = (value: number) => [value & 0xFF, (value >>> 8) & 0xFF, (value >>> 16) & 0xFF, (value >>> 24) & 0xFF];
const le24 = (value: number) => [value & 0xFF, (value >>> 8) & 0xFF, (value >>> 16) & 0xFF];
const le16 = (value: number) => [value & 0xFF, (value >>> 8) & 0xFF];

/** A little-endian TIFF block: a camera model only, or a GPS directory with a latitude. */
export function tiff(options: { readonly gps: boolean }): Uint8Array {
  if (!options.gps) return bytes('II', le16(42), le32(8), le16(1), le16(0x0110), le16(2), le32(4), le32(0), le32(0));
  return bytes('II', le16(42), le32(8), le16(1), le16(0x8825), le16(4), le32(1), le32(26), le32(0), le16(1), le16(0x0002), le16(5), le32(3), le32(0), le32(0));
}

export interface ImageOptions {
  /** Exif with a GPS position. */
  readonly gps?: boolean;
  /** XMP naming a GPS latitude. */
  readonly xmp?: boolean;
  /** A marker so two files differ. */
  readonly marker?: string;
}

const chunk = (type: string, data: Uint8Array) => bytes(be32(data.byteLength), type, data, be32(0));

export function png(width: number, height: number, options: ImageOptions = {}): Uint8Array {
  return bytes(
    [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
    chunk('IHDR', bytes(be32(width), be32(height), [8, 2, 0, 0, 0])),
    options.gps ? chunk('eXIf', tiff({ gps: true })) : new Uint8Array(),
    options.xmp ? chunk('iTXt', bytes('XML:com.adobe.xmp\u0000\u0000\u0000\u0000\u0000<x:xmpmeta exif:GPSLatitude="3,7S"/>')) : new Uint8Array(),
    chunk('tEXt', bytes(`Comment\u0000${options.marker ?? 'image'}`)),
    chunk('IEND', new Uint8Array()),
  );
}

export function jpeg(width: number, height: number, options: ImageOptions = {}): Uint8Array {
  const segment = (marker: number, data: Uint8Array) => bytes([0xFF, marker], be16(data.byteLength + 2), data);
  return bytes(
    [0xFF, 0xD8],
    segment(0xE0, bytes('JFIF\u0000', [1, 1, 0, 0, 1, 0, 1, 0, 0])),
    options.gps !== undefined ? segment(0xE1, bytes('Exif\u0000\u0000', tiff({ gps: options.gps }))) : new Uint8Array(),
    options.xmp ? segment(0xE1, bytes('http://ns.adobe.com/xap/1.0/\u0000<x:xmpmeta exif:GPSLongitude="60,1W"/>')) : new Uint8Array(),
    segment(0xFE, bytes(options.marker ?? 'image')),
    segment(0xC0, bytes([8], be16(height), be16(width), [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])),
    segment(0xDA, bytes([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3F, 0])),
    [0x00, 0x00, 0xFF, 0xD9],
  );
}

export function webp(width: number, height: number, options: ImageOptions = {}): Uint8Array {
  const riffChunk = (type: string, data: Uint8Array) => bytes(type, le32(data.byteLength), data, data.byteLength % 2 ? [0] : []);
  const body = bytes(
    'WEBP',
    riffChunk('VP8X', bytes([options.gps ? 0x08 : 0, 0, 0, 0], le24(width - 1), le24(height - 1))),
    options.gps ? riffChunk('EXIF', tiff({ gps: true })) : new Uint8Array(),
    riffChunk('ICCP', bytes(options.marker ?? 'image')),
  );
  return bytes('RIFF', le32(body.byteLength), body);
}

export const pdf = (marker = 'file') => new TextEncoder().encode(`%PDF-1.4\n% ${marker}\n%%EOF\n`);

/** An upload as the routes take it: the name and the bytes in base64. */
export const upload = (name: string, content: Uint8Array) => ({ name, content: Buffer.from(content).toString('base64') });

/** A photo as the browser sends it: the original re-encoded, its display image and its thumbnail. */
export function photo(marker: string, options: { readonly altText?: string | null; readonly gps?: boolean } = {}) {
  return {
    file: upload(`${marker}.jpg`, jpeg(1600, 1200, { marker, ...(options.gps ? { gps: true } : {}) })),
    display: upload(`${marker}-display.webp`, webp(1280, 960, { marker })),
    thumb: upload(`${marker}-thumb.webp`, webp(320, 240, { marker })),
    ...(options.altText === undefined ? {} : { altText: options.altText }),
  };
}
