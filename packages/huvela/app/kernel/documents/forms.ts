/**
 * The documents screens' types (mirroring the routes under `/api/huvela/ui/documents/`) and their
 * pure helpers: copy keys, badge colours, the upload checks made before sending, and base64.
 * No Nuxt or Vue runtime import, so it is tested by Vitest under `test/client/`.
 */
import { z } from 'zod';

export type DocumentState = 'draft' | 'issued';
export type VersionState = 'draft' | 'issued' | 'rejected';
export type ExpiryStatus = 'none' | 'valid' | 'expiring' | 'expired';
export type RequestState = 'open' | 'submitted' | 'fulfilled' | 'cancelled';

export interface VersionView {
  readonly id: string;
  readonly number: number;
  readonly state: VersionState;
  readonly origin: 'upload' | 'generated' | 'signed';
  readonly mediaType: string;
  readonly sizeBytes: number;
  readonly fileName: string;
  readonly sha256: string;
  readonly supersedesId: string | null;
  readonly reason: string | null;
  readonly createdAt: string;
  readonly issuedAt: string | null;
  readonly rejectedAt: string | null;
  readonly rejectionReason: string | null;
}

export interface DocumentView {
  readonly id: string;
  readonly type: string;
  readonly title: string | null;
  readonly dataClass: string;
  readonly personId: string | null;
  readonly relationshipId: string | null;
  readonly legalEntityId: string;
  readonly state: DocumentState;
  readonly expiresOn: string | null;
  readonly expiry: ExpiryStatus;
  readonly current: VersionView | null;
  readonly draft: VersionView | null;
  readonly createdAt: string;
  readonly version: number;
}

export interface DocumentDetail extends DocumentView {
  readonly versions: readonly VersionView[];
  readonly personName: string | null;
}

export interface RequestView {
  readonly id: string;
  readonly type: string;
  readonly dueOn: string;
  readonly state: RequestState;
  readonly overdue: boolean;
  readonly documentId: string | null;
  readonly versionId: string | null;
  readonly version: number;
}

export interface MyDocuments {
  readonly linked: boolean;
  readonly requests: readonly RequestView[];
  readonly documents: readonly DocumentView[];
}

export interface ReadLink {
  readonly url: string;
  readonly expiresAt: string;
  readonly disposition: 'attachment' | 'inline';
}

/** The server's limit per file (`FILE_LIMITS.maxBytes`); a larger file is refused before it is sent. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** What the file picker offers; the server reads the real type from the content. */
export const ACCEPTED_FILES = '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp';

/** The copy key of a document type: the starter types have copy; an Organization's own code is shown as written. */
export const typeKey = (type: string) => `huvela.documents.types.${type}`;

/** A type's label, or its code when the Organization added the type and it has no copy. */
export function typeLabel(type: string, label: (key: string) => string): string {
  const key = typeKey(type);
  const text = label(key);
  return text === key ? type : text;
}

/** A Document's name: its title, else its type's label. */
export function documentName(document: Pick<DocumentView, 'title' | 'type'>, label: (key: string) => string): string {
  return document.title || typeLabel(document.type, label);
}

type BadgeColor = 'neutral' | 'info' | 'success' | 'warning' | 'error';

export function expiryColor(status: ExpiryStatus): BadgeColor {
  if (status === 'expired') return 'error';
  if (status === 'expiring') return 'warning';
  return 'neutral';
}

export function requestColor(request: Pick<RequestView, 'state' | 'overdue'>): BadgeColor {
  if (request.overdue) return 'error';
  if (request.state === 'submitted') return 'info';
  if (request.state === 'fulfilled') return 'success';
  return 'warning';
}

export function versionColor(state: VersionState): BadgeColor {
  if (state === 'issued') return 'success';
  if (state === 'rejected') return 'error';
  return 'info';
}

/** Why a chosen file is refused before it is sent, or `null`. */
export function fileProblem(file: { readonly size: number } | null | undefined): 'no_file' | 'too_large' | null {
  if (!file) return 'no_file';
  if (file.size > MAX_FILE_BYTES) return 'too_large';
  return null;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

/** The fields of the upload form beside the file (the route's shape). */
/** The types of document a person may send on their own (the Organization's Catalog decides which exist). */
export const OWN_UPLOAD_TYPES = ['proof_of_address', 'education_certificate', 'training_certificate', 'medical_certificate', 'other'] as const;

export const uploadSchema = z.object({
  type: z.string().optional(),
  title: z.string().trim().max(200).optional(),
  reason: z.string().trim().max(500).optional(),
  expiresOn: z.string().optional(),
});

export type UploadState = z.infer<typeof uploadSchema>;
