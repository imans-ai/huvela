/**
 * Attachments on the client: the shapes the routes answer and take, mirrored from
 * `server/areas/intranet/publications/attachments.ts`, and the pure rules the picker applies before
 * sending (what a file is, the sizes the browser re-encodes an image to, the limits). No Nuxt or
 * Vue runtime import, so it is tested by Vitest under `test/client/`.
 */

export const ATTACHMENT_KINDS = ['image', 'file'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

/** The server's limits, and the sizes the picker re-encodes an image to (each inside the server's). */
export const ATTACHMENT_LIMITS = {
  perPublication: 8,
  perComment: 4,
  altTextMax: 250,
  /** Bytes of one file, as the documents kernel takes it. */
  maxBytes: 5 * 1024 * 1024,
  /** The longer side of the original once re-encoded (the server takes up to 8000). */
  originalSide: 4096,
  /** The longer side of the display image (the server takes up to 2048). */
  displaySide: 1600,
  /** The longer side of the thumbnail (the server takes up to 512). */
  thumbSide: 480,
} as const;

/** What a picker accepts: images and PDF files only, until uploads can be scanned. */
export const ACCEPTED_ATTACHMENTS = 'image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf';

export interface ReadLinkView {
  readonly url: string;
  readonly expiresAt: string;
  readonly disposition: 'attachment' | 'inline';
}

export interface AttachmentView {
  readonly id: string;
  /** The Document holding it: what an editor sends to keep it. */
  readonly documentId: string;
  readonly kind: AttachmentKind;
  readonly fileName: string;
  readonly mediaType: string;
  readonly sizeBytes: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly altText: string | null;
  /** The image the view shows (thumbnail or display image); `null` for a file. */
  readonly image: ReadLinkView | null;
}

export interface UploadedFile {
  readonly name: string;
  readonly content: string;
}

export type AttachmentInput
  = | { readonly documentId: string; readonly altText?: string | null }
    | { readonly file: UploadedFile; readonly display?: UploadedFile | null; readonly thumb?: UploadedFile | null; readonly altText?: string | null };

/** One attachment in a picker: kept from the current version, or prepared from a file the person chose. */
export type PickedAttachment
  = | { readonly key: string; readonly source: 'kept'; readonly documentId: string; readonly kind: AttachmentKind; readonly fileName: string; readonly preview: string | null; altText: string }
    | { readonly key: string; readonly source: 'new'; readonly upload: Omit<Extract<AttachmentInput, { file: UploadedFile }>, 'altText'>; readonly kind: AttachmentKind; readonly fileName: string; readonly preview: string | null; altText: string };

/** What a chosen file becomes, by its type; `null` when it may not be attached. */
export function attachmentKindOf(mediaType: string): AttachmentKind | null {
  if (['image/jpeg', 'image/png', 'image/webp'].includes(mediaType)) return 'image';
  if (mediaType === 'application/pdf') return 'file';
  return null;
}

/** The size an image is re-encoded to so that its longer side is at most `maxSide`, never enlarged. */
export function scaledSize(width: number, height: number, maxSide: number): { readonly width: number; readonly height: number } {
  const longer = Math.max(width, height);
  if (longer <= maxSide) return { width, height };
  const ratio = maxSide / longer;
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

/** The attachments of a picker as a save sends them, in order; images keep their alternative text. */
export function attachmentInputs(picked: readonly PickedAttachment[]): AttachmentInput[] {
  return picked.map((item) => {
    const altText = item.kind === 'image' ? item.altText.trim() || null : null;
    return item.source === 'kept' ? { documentId: item.documentId, altText } : { ...item.upload, altText };
  });
}

/** The current attachments as a picker starts with them. */
export function keptAttachments(attachments: readonly AttachmentView[]): PickedAttachment[] {
  return attachments.map(item => ({
    key: item.documentId,
    source: 'kept',
    documentId: item.documentId,
    kind: item.kind,
    fileName: item.fileName,
    preview: item.image?.url ?? null,
    altText: item.altText ?? '',
  }));
}

/** Moves one item of a list up or down by one, for the picker's keyboard-friendly reordering. */
export function moved<T>(items: readonly T[], index: number, step: -1 | 1): T[] {
  const target = index + step;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item as T);
  return next;
}

/** A file size for people: kB under one megabyte, MB above. */
export function sizeLabel(bytes: number, locale: string): string {
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return bytes < 1024 * 1024 ? `${format.format(Math.max(1, Math.round(bytes / 1024)))} kB` : `${format.format(bytes / (1024 * 1024))} MB`;
}
