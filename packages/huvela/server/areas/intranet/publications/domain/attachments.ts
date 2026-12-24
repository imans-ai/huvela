/**
 * The rules of attachments: images (JPEG, PNG, WebP) and PDF files only; an image comes with the
 * two renditions the browser made from it (`display`, `thumb`), and none of the three may carry
 * location metadata or be larger than the pixel limits; a PDF has no renditions. Alternative text
 * is offered on every image and its absence is a warning on an official announcement. Pure: the
 * server reads the facts of the bytes and this decides.
 */
import type { FileKind, ImageFacts } from './images';

export const ATTACHMENT_LIMITS = {
  /** Attachments of one version of a Publication. */
  perPublication: 8,
  /** Attachments of one comment. */
  perComment: 4,
  /** Characters of alternative text. */
  altTextMax: 250,
  /** Pixels on the longer side of the original. */
  maxSide: 8000,
  /** Pixels of the original in all. */
  maxPixels: 40_000_000,
  /** Pixels on the longer side of the display rendition. */
  displaySide: 2048,
  /** Pixels on the longer side of the thumbnail. */
  thumbSide: 512,
} as const;

/** What an attachment is to a reader: a picture of the gallery, or a file to download. */
export const ATTACHMENT_KINDS = ['image', 'file'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

export type AttachmentRefusal
  = | 'unsupported_file'
    | 'image_unreadable'
    | 'image_too_large'
    | 'location_metadata'
    | 'renditions_required'
    | 'renditions_for_images'
    | 'rendition_too_large'
    | 'alt_text_too_long';

/** Which file of an upload a refusal is about. */
export type UploadPart = 'file' | 'display' | 'thumb' | 'altText';

export interface UploadFacts {
  /** What the original's bytes are; `null` when none of the accepted kinds. */
  readonly kind: FileKind | null;
  /** The original's facts when it is an image it can read. */
  readonly original: ImageFacts | null;
  /** The renditions sent: `undefined` when absent, `null` when not a readable image. */
  readonly display: ImageFacts | null | undefined;
  readonly thumb: ImageFacts | null | undefined;
  readonly altText: string | null;
}

export type UploadDecision
  = | { readonly kind: AttachmentKind; readonly width: number | null; readonly height: number | null }
    | { readonly refused: AttachmentRefusal; readonly part: UploadPart };

const longer = (facts: ImageFacts) => Math.max(facts.width, facts.height);

/** Whether an upload may become an attachment, and as what. */
export function decideUpload(facts: UploadFacts): UploadDecision {
  if ((facts.altText?.length ?? 0) > ATTACHMENT_LIMITS.altTextMax) return { refused: 'alt_text_too_long', part: 'altText' };
  if (facts.kind === null) return { refused: 'unsupported_file', part: 'file' };
  if (facts.kind === 'pdf') {
    if (facts.display !== undefined || facts.thumb !== undefined) return { refused: 'renditions_for_images', part: facts.display !== undefined ? 'display' : 'thumb' };
    return { kind: 'file', width: null, height: null };
  }
  const original = facts.original;
  if (!original) return { refused: 'image_unreadable', part: 'file' };
  if (longer(original) > ATTACHMENT_LIMITS.maxSide || original.width * original.height > ATTACHMENT_LIMITS.maxPixels) return { refused: 'image_too_large', part: 'file' };
  if (original.location) return { refused: 'location_metadata', part: 'file' };
  const renditions = [['display', facts.display, ATTACHMENT_LIMITS.displaySide], ['thumb', facts.thumb, ATTACHMENT_LIMITS.thumbSide]] as const;
  for (const [part, rendition, side] of renditions) {
    if (rendition === undefined) return { refused: 'renditions_required', part };
    if (rendition === null) return { refused: 'image_unreadable', part };
    if (longer(rendition) > side) return { refused: 'rendition_too_large', part };
    if (rendition.location) return { refused: 'location_metadata', part };
  }
  return { kind: 'image', width: original.width, height: original.height };
}

/** Trims alternative text; empty is none. */
export const cleanAltText = (text: string | null | undefined): string | null => text?.trim() || null;

/** How many images of a version have no alternative text. */
export function imagesWithoutAltText(attachments: readonly { readonly kind: AttachmentKind; readonly altText: string | null }[]): number {
  return attachments.filter(item => item.kind === 'image' && !item.altText).length;
}
