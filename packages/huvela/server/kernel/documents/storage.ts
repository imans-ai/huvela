/**
 * How a version's bytes reach the Host's private storage, and the read link that lets a viewer get
 * them back. Storage keys are made and read here only: they never leave the module.
 *
 * - An upload is decoded within the size limit, its type read from its content (`domain/files.ts`),
 *   its name made safe with the extension of that type, its SHA-256 computed over exactly the bytes
 *   stored, and it is put under `huvela/<organization>/<document>/<version>`.
 * - Generated output (HTML) declares its type; nothing a client sends can.
 * - **No malware scan.** The Host offers no scanning seam. When
 *   it does, the scan goes in `storeBytes`, after the type and size checks and before `put`, and a
 *   file it flags is refused; until then the protections are the accepted types read from content,
 *   the size limit, and downloads served as attachments the browser never runs.
 * - A rendition (`display`, `thumb`) is an image uploaded with its version, checked like any upload
 *   and kept as an image only, under `huvela/<organization>/<document>/<version>/<name>`.
 * - A read link is the Host's signed URL, short-lived, carrying the safe name as an attachment (so
 *   the Host serves it with `Content-Disposition: attachment`, `nosniff` and a sandboxing policy);
 *   only images may be shown inline.
 */
import { createHash } from 'node:crypto';
import { HuvelaError } from '../errors';
import type { CommandContext, OperationContext } from '../http';
import type { Id } from '../ids';
import { Duration } from '../quantities';
import { Instant } from '../time';
import {
  type FileRefusal, GENERATED_TYPES, type GeneratedType, INLINE_TYPES, type MediaType, base64Acceptable, checkUpload, safeFileName,
} from './domain/files';
import { type DerivedRendition, isRenditionType } from './domain/renditions';

/** A file a client uploaded, as the route receives it: its name and its bytes in base64. */
export interface UploadedFile {
  readonly name: string;
  readonly content: string;
}

/** Bytes a server caller holds: an upload it received, or output Huvela generated (which declares its type). */
export interface FileBytes {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly generated?: GeneratedType;
}

export type DocumentFile = UploadedFile | FileBytes;

export interface StoredFile {
  readonly storageKey: string;
  readonly sha256: string;
  readonly mediaType: MediaType;
  readonly sizeBytes: number;
  readonly fileName: string;
  readonly origin: 'upload' | 'generated';
}

/** How long a read link works. */
export const READ_LINK_SECONDS = 120;

function refuseFile(reason: FileRefusal | 'not_base64' | 'rendition_not_image', name: string): HuvelaError {
  return new HuvelaError('invalid_input', {
    i18nKey: `huvela.documents.errors.file_${reason}`,
    params: { file: name },
    message: `documents: the file is refused (${reason})`,
    details: { rule: `documents.file_${reason}`, fields: ['file'] },
  });
}

function bytesOf(file: DocumentFile): Uint8Array {
  if ('bytes' in file) return file.bytes;
  const compact = file.content.replace(/\s+/g, '');
  const check = base64Acceptable(compact);
  if (check !== 'ok') throw refuseFile(check, file.name);
  return new Uint8Array(Buffer.from(compact, 'base64'));
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** A key segment the Host accepts, whatever the Organization's id looks like. */
const segment = (value: string) => value.replace(/[^A-Za-z0-9._-]/g, '_');

const keyOf = (ctx: OperationContext, documentId: Id, versionId: Id) =>
  `huvela/${segment(ctx.organization.id)}/${documentId}/${versionId}`;

/**
 * Checks a file and puts it in private storage for a version. Throws a typed `invalid_input` for
 * an empty, oversized or unaccepted file before anything is stored.
 */
export async function storeBytes(ctx: CommandContext, input: { documentId: Id; versionId: Id; file: DocumentFile; maxBytes?: number | undefined }): Promise<StoredFile> {
  const bytes = bytesOf(input.file);
  let mediaType: MediaType;
  let origin: StoredFile['origin'];
  if ('bytes' in input.file && input.file.generated !== undefined) {
    if (!(input.file.generated in GENERATED_TYPES)) throw refuseFile('unsupported_type', input.file.name);
    if (bytes.byteLength === 0) throw refuseFile('empty', input.file.name);
    mediaType = input.file.generated;
    origin = 'generated';
  }
  else {
    const checked = checkUpload(bytes, input.maxBytes);
    if ('refused' in checked) throw refuseFile(checked.refused, input.file.name);
    mediaType = checked.mediaType;
    origin = 'upload';
  }
  // A malware scan of the Host goes here, once it offers one (see the module comment).
  const storageKey = keyOf(ctx, input.documentId, input.versionId);
  await ctx.storage.put({ key: storageKey, contentType: mediaType, body: bytes });
  return { storageKey, sha256: sha256(bytes), mediaType, sizeBytes: bytes.byteLength, fileName: safeFileName(input.file.name, mediaType), origin };
}

/** A rendition as stored: an image, never generated output. */
export type StoredRendition = Omit<StoredFile, 'fileName' | 'origin'>;

/**
 * Checks an image made from a version (`display`, `thumb`) and puts it in private storage beside
 * the version's own file. Anything but an accepted image is refused before anything is stored.
 */
export async function storeRendition(ctx: CommandContext, input: { documentId: Id; versionId: Id; name: DerivedRendition; file: DocumentFile }): Promise<StoredRendition> {
  const { bytes, mediaType } = checkRendition(input.file);
  // A sibling of the version's key, never below it: on a file-system store the version's own file
  // already occupies its key, so `<version>/<name>` could not be created there.
  const storageKey = `${keyOf(ctx, input.documentId, input.versionId)}.${input.name}`;
  await ctx.storage.put({ key: storageKey, contentType: mediaType, body: bytes });
  return { storageKey, sha256: sha256(bytes), mediaType, sizeBytes: bytes.byteLength };
}

/** Checks an image made from a version, without storing it: an accepted image, or a typed `invalid_input`. */
export function checkRendition(file: DocumentFile): { bytes: Uint8Array; mediaType: MediaType } {
  if ('bytes' in file && file.generated !== undefined) throw refuseFile('rendition_not_image', file.name);
  const bytes = bytesOf(file);
  const checked = checkUpload(bytes);
  if ('refused' in checked) throw refuseFile(checked.refused, file.name);
  if (!isRenditionType(checked.mediaType)) throw refuseFile('rendition_not_image', file.name);
  return { bytes, mediaType: checked.mediaType };
}

export interface ReadLink {
  /** The short-lived address; it says nothing about where the file is kept. */
  readonly url: string;
  readonly expiresAt: Instant;
  readonly disposition: 'attachment' | 'inline';
}

/** A short-lived read link for a stored version: an attachment unless an image is asked for inline. */
export async function linkTo(ctx: OperationContext, input: { storageKey: string; fileName: string; mediaType: string; inline: boolean }): Promise<ReadLink> {
  const inline = input.inline && (INLINE_TYPES as readonly string[]).includes(input.mediaType);
  const url = await ctx.storage.createReadUrl(input.storageKey, inline ? { ttlSeconds: READ_LINK_SECONDS } : { ttlSeconds: READ_LINK_SECONDS, download: input.fileName });
  return { url, expiresAt: Instant.plus(ctx.clock.now(), Duration.seconds(READ_LINK_SECONDS)), disposition: inline ? 'inline' : 'attachment' };
}
