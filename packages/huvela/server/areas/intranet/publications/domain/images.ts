/**
 * What an uploaded image says about itself: its type, its size in pixels and whether it still
 * carries location metadata. Pure: it reads the bytes and trusts nothing a client claims. The
 * browser re-encodes every image before it is sent, which drops its metadata; the server checks
 * that it did.
 *
 * - PNG: the `IHDR` chunk for the size; an `eXIf` chunk, or XMP in an `iTXt` chunk, for location.
 * - JPEG: the first frame header (`SOFn`) for the size; Exif in an `APP1` segment, or XMP in
 *   another `APP1`, for location.
 * - WebP: the `VP8X`, `VP8 ` or `VP8L` chunk for the size; the `EXIF` or `XMP ` chunk for location.
 *
 * Location is the GPS directory of Exif holding a latitude or a longitude, or XMP naming one. A
 * GPS directory that cannot be read counts as location: the check refuses rather than guesses.
 */

/** The image types an attachment may have. */
export type ImageType = 'png' | 'jpeg' | 'webp';

/** What the bytes of an accepted file are. */
export type FileKind = ImageType | 'pdf';

export interface ImageFacts {
  readonly type: ImageType;
  readonly width: number;
  readonly height: number;
  /** The image carries a GPS position (Exif or XMP). */
  readonly location: boolean;
}

const latin1 = new TextDecoder('latin1');

const ascii = (bytes: Uint8Array, offset: number, length: number): string =>
  latin1.decode(bytes.subarray(offset, Math.min(bytes.byteLength, offset + length)));

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0): boolean =>
  bytes.byteLength >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);

const PNG_SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

/** What the bytes' own signature says they are, or `null` for anything an attachment may not be. */
export function sniffKind(bytes: Uint8Array): FileKind | null {
  if (ascii(bytes, 0, 5) === '%PDF-') return 'pdf';
  if (startsWith(bytes, PNG_SIGNATURE)) return 'png';
  if (startsWith(bytes, [0xFF, 0xD8, 0xFF])) return 'jpeg';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  return null;
}

const u16be = (bytes: Uint8Array, offset: number) => ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
const u32be = (bytes: Uint8Array, offset: number) => (u16be(bytes, offset) * 0x10000) + u16be(bytes, offset + 2);
const u16le = (bytes: Uint8Array, offset: number) => (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
const u24le = (bytes: Uint8Array, offset: number) => u16le(bytes, offset) | ((bytes[offset + 2] ?? 0) << 16);
const u32le = (bytes: Uint8Array, offset: number) => u16le(bytes, offset) + (u16le(bytes, offset + 2) * 0x10000);

const GPS_IFD = 0x8825;
const GPS_LATITUDE = 0x0002;
const GPS_LONGITUDE = 0x0004;
const TIFF_LITTLE_ENDIAN = 0x4949;
const TIFF_BIG_ENDIAN = 0x4D4D;

/** Whether a TIFF block (the body of Exif) holds a GPS directory with a latitude or a longitude. */
export function exifHasLocation(tiff: Uint8Array): boolean {
  const order = u16be(tiff, 0);
  if (order !== TIFF_LITTLE_ENDIAN && order !== TIFF_BIG_ENDIAN) return false;
  const little = order === TIFF_LITTLE_ENDIAN;
  const u16 = (offset: number) => (little ? u16le(tiff, offset) : u16be(tiff, offset));
  const u32 = (offset: number) => (little ? u32le(tiff, offset) : u32be(tiff, offset));
  if (u16(2) !== 42) return false;
  const entriesAt = (offset: number): { tag: number; value: number }[] | null => {
    if (offset < 8 || offset + 2 > tiff.byteLength) return null;
    const count = u16(offset);
    if (offset + 2 + (count * 12) > tiff.byteLength) return null;
    return Array.from({ length: count }, (_, index) => ({ tag: u16(offset + 2 + (index * 12)), value: u32(offset + 2 + (index * 12) + 8) }));
  };
  const first = entriesAt(u32(4));
  if (!first) return false;
  const pointer = first.find(entry => entry.tag === GPS_IFD);
  if (!pointer) return false;
  const gps = entriesAt(pointer.value);
  // A GPS directory that cannot be read is refused rather than trusted.
  if (!gps) return true;
  return gps.some(entry => entry.tag === GPS_LATITUDE || entry.tag === GPS_LONGITUDE);
}

/** Whether an XMP packet names a GPS position. */
export function xmpHasLocation(text: string): boolean {
  return /GPS(?:Latitude|Longitude)/.test(text);
}

/** The Exif body of a block that may start with `Exif\0\0`. */
const tiffOf = (block: Uint8Array): Uint8Array => (ascii(block, 0, 6) === 'Exif\u0000\u0000' ? block.subarray(6) : block);

function pngFacts(bytes: Uint8Array): ImageFacts | null {
  let offset = PNG_SIGNATURE.length;
  let width = 0;
  let height = 0;
  let location = false;
  while (offset + 8 <= bytes.byteLength) {
    const length = u32be(bytes, offset);
    const type = ascii(bytes, offset + 4, 4);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR' && data.byteLength >= 8) {
      width = u32be(data, 0);
      height = u32be(data, 4);
    }
    if (type === 'eXIf' && exifHasLocation(tiffOf(data))) location = true;
    if ((type === 'iTXt' || type === 'tEXt') && xmpHasLocation(ascii(data, 0, data.byteLength))) location = true;
    if (type === 'IEND') break;
    offset += 12 + length;
  }
  return width > 0 && height > 0 ? { type: 'png', width, height, location } : null;
}

const JPEG_FRAMES = new Set([0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF]);

function jpegFacts(bytes: Uint8Array): ImageFacts | null {
  let offset = 2;
  let width = 0;
  let height = 0;
  let location = false;
  while (offset + 4 <= bytes.byteLength) {
    if (bytes[offset] !== 0xFF) return null;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xFF) {
      offset += 1;
      continue;
    }
    // Markers without a length: the restart markers and the start of the image.
    if ((marker >= 0xD0 && marker <= 0xD8) || marker === 0x01) {
      offset += 2;
      continue;
    }
    if (marker === 0xD9 || marker === 0xDA) break;
    const length = u16be(bytes, offset + 2);
    if (length < 2) return null;
    const data = bytes.subarray(offset + 4, offset + 2 + length);
    if (marker === 0xE1) {
      if (ascii(data, 0, 6) === 'Exif\u0000\u0000' && exifHasLocation(data.subarray(6))) location = true;
      else if (xmpHasLocation(ascii(data, 0, data.byteLength))) location = true;
    }
    if (JPEG_FRAMES.has(marker) && width === 0 && data.byteLength >= 5) {
      height = u16be(data, 1);
      width = u16be(data, 3);
    }
    offset += 2 + length;
  }
  return width > 0 && height > 0 ? { type: 'jpeg', width, height, location } : null;
}

function webpFacts(bytes: Uint8Array): ImageFacts | null {
  let offset = 12;
  let width = 0;
  let height = 0;
  let location = false;
  while (offset + 8 <= bytes.byteLength) {
    const type = ascii(bytes, offset, 4);
    const length = u32le(bytes, offset + 4);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'VP8X' && data.byteLength >= 10) {
      width = u24le(data, 4) + 1;
      height = u24le(data, 7) + 1;
    }
    if (type === 'VP8 ' && width === 0 && data.byteLength >= 10 && startsWith(data, [0x9D, 0x01, 0x2A], 3)) {
      width = u16le(data, 6) & 0x3FFF;
      height = u16le(data, 8) & 0x3FFF;
    }
    if (type === 'VP8L' && width === 0 && data.byteLength >= 5 && data[0] === 0x2F) {
      const bits = u32le(data, 1);
      width = (bits & 0x3FFF) + 1;
      height = ((bits >>> 14) & 0x3FFF) + 1;
    }
    if (type === 'EXIF' && exifHasLocation(tiffOf(data))) location = true;
    if (type === 'XMP ' && xmpHasLocation(ascii(data, 0, data.byteLength))) location = true;
    offset += 8 + length + (length % 2);
  }
  return width > 0 && height > 0 ? { type: 'webp', width, height, location } : null;
}

/** The facts of an image, or `null` when the bytes are not a PNG, JPEG or WebP image it can read. */
export function imageFacts(bytes: Uint8Array): ImageFacts | null {
  const kind = sniffKind(bytes);
  if (kind === 'png') return pngFacts(bytes);
  if (kind === 'jpeg') return jpegFacts(bytes);
  if (kind === 'webp') return webpFacts(bytes);
  return null;
}
