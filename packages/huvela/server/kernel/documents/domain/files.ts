/**
 * What an uploaded file is, read from its bytes. Uploaded files are untrusted: the media type a
 * client claims and the name's extension decide nothing. The type comes from the content's own
 * signature, only the types below are accepted, the size is bounded, and the name a download
 * carries gets the extension of the type that was read, so a file named `.html` holding a PDF is
 * served as a PDF and an HTML file is never accepted as an upload at all.
 *
 * Generated output (HTML from a template) is produced by Huvela itself and declares its type; it
 * never comes through here.
 */

/** Limits on what a person may upload. */
export const FILE_LIMITS = {
  /** Bytes per file. */
  maxBytes: 5 * 1024 * 1024,
  /** Characters of a file name kept. */
  maxNameLength: 120,
} as const;

/** The media types an upload may have, each with the extension its download carries. */
export const UPLOAD_TYPES = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
} as const;

export type UploadType = keyof typeof UPLOAD_TYPES;

/** The media types Huvela generates itself; never accepted from an upload. */
export const GENERATED_TYPES = {
  'text/html': 'html',
} as const;

export type GeneratedType = keyof typeof GENERATED_TYPES;
export type MediaType = UploadType | GeneratedType;

/** Media types a browser may show inline from a read link (images only: the Host sandboxes them). */
export const INLINE_TYPES: readonly MediaType[] = ['image/png', 'image/jpeg', 'image/webp'];

export type FileRefusal = 'empty' | 'too_large' | 'unsupported_type';

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0) =>
  bytes.byteLength >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);

const ascii = (text: string) => [...text].map(character => character.charCodeAt(0));

/** The media type the bytes' own signature says, or `null` when it is none of the accepted ones. */
export function sniffMediaType(bytes: Uint8Array): UploadType | null {
  if (startsWith(bytes, ascii('%PDF-'))) return 'application/pdf';
  if (startsWith(bytes, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return 'image/png';
  if (startsWith(bytes, [0xFF, 0xD8, 0xFF])) return 'image/jpeg';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
  return null;
}

/**
 * Checks an upload: not empty, within the size limit, of an accepted type read from its content.
 * Returns the type, or why it is refused.
 */
export function checkUpload(bytes: Uint8Array, maxBytes: number = FILE_LIMITS.maxBytes): { readonly mediaType: UploadType } | { readonly refused: FileRefusal } {
  if (bytes.byteLength === 0) return { refused: 'empty' };
  if (bytes.byteLength > maxBytes) return { refused: 'too_large' };
  const mediaType = sniffMediaType(bytes);
  if (mediaType === null) return { refused: 'unsupported_type' };
  return { mediaType };
}

export const extensionOf = (mediaType: MediaType): string =>
  (UPLOAD_TYPES as Record<string, string>)[mediaType] ?? (GENERATED_TYPES as Record<string, string>)[mediaType] ?? 'bin';

/**
 * The name a stored file keeps: the client's base name without path, control or quoting characters,
 * shortened, with the extension of the type that was read. `document` when nothing is left.
 */
export function safeFileName(name: string, mediaType: MediaType): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const printable = [...base].filter(character => character.charCodeAt(0) >= 0x20 && character.charCodeAt(0) !== 0x7F).join('');
  const stem = printable
    .replace(/\.[^.]*$/, '')
    .replace(/["'<>`|:*?%;]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, FILE_LIMITS.maxNameLength);
  return `${stem || 'document'}.${extensionOf(mediaType)}`;
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Whether text is base64 short enough to decode to at most `maxBytes`; checked before decoding. */
export function base64Acceptable(text: string, maxBytes: number = FILE_LIMITS.maxBytes): 'ok' | 'too_large' | 'not_base64' {
  if (text.length > Math.ceil(maxBytes / 3) * 4) return 'too_large';
  return BASE64.test(text) ? 'ok' : 'not_base64';
}
