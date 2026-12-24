/**
 * Named renditions of one Document Version: the stored file is the `original`,
 * and a version may also hold a `display` image and a `thumb` image made from it (the browser
 * re-encodes an image into both, which drops its metadata). A rendition is part of its version,
 * never a sibling version: it is stored with the version, never changes, and is read through the
 * same check as the version. Content types decide which Data Class a Document of theirs must carry
 * (`intranet_attachment` and `library_item` hold `internal_content`).
 */
import type { DataClass } from '../../access';
import type { MediaType } from './files';

/** The renditions of a version: the stored file and the images made from it. */
export const RENDITIONS = ['original', 'display', 'thumb'] as const;
export type Rendition = typeof RENDITIONS[number];

/** The renditions stored beside the original. */
export const DERIVED_RENDITIONS = ['display', 'thumb'] as const;
export type DerivedRendition = typeof DERIVED_RENDITIONS[number];

/** The media types a derived rendition may have: images a browser shows inline. */
export const RENDITION_TYPES: readonly MediaType[] = ['image/png', 'image/jpeg', 'image/webp'];

export const isRenditionType = (mediaType: MediaType): boolean => RENDITION_TYPES.includes(mediaType);

/** The document types whose Documents must carry one Data Class. */
export const TYPE_CLASSES: Readonly<Record<string, DataClass>> = {
  intranet_attachment: 'internal_content',
  library_item: 'internal_content',
  profile_photo: 'directory',
  sick_note: 'health_clinical',
};

/** Why a Document of a type may not carry a class, or `null` when it may. */
export function typeClassRefusal(type: string, dataClass: DataClass): 'type_class_mismatch' | null {
  const required = TYPE_CLASSES[type];
  return required === undefined || required === dataClass ? null : 'type_class_mismatch';
}
