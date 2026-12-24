/**
 * The state rules of a Document, its versions and its requests, and the dates computed at read
 * time. Pure: the entry point loads the rows, asks here what a change may do, and writes it.
 *
 * - A version is a `draft` until issued, then `issued` for good (the database refuses to change
 *   it); a draft can instead be `rejected` with a reason (the review of an upload).
 * - A Document holds at most one draft at a time. Its first issued version makes it `issued`; a
 *   version stored after that supersedes the issued one and must say why (a correction is a new
 *   version, never an edit).
 * - Expiry and overdue requests are computed from the date of the reading, never stored.
 */
import { LocalDate } from '../../time';

export const DOCUMENT_STATES = ['draft', 'issued'] as const;
export type DocumentState = (typeof DOCUMENT_STATES)[number];

export const VERSION_STATES = ['draft', 'issued', 'rejected'] as const;
export type VersionState = (typeof VERSION_STATES)[number];

/** How a version came to be: uploaded, generated from a template, or returned signed by a provider. */
export const VERSION_ORIGINS = ['upload', 'generated', 'signed'] as const;
export type VersionOrigin = (typeof VERSION_ORIGINS)[number];

export const REQUEST_STATES = ['open', 'submitted', 'fulfilled', 'cancelled'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** How many days before its expiry a Document reads as expiring. */
export const EXPIRY_LEAD_DAYS = 30;

export const EXPIRY_STATUSES = ['none', 'valid', 'expiring', 'expired'] as const;
export type ExpiryStatus = (typeof EXPIRY_STATUSES)[number];

/** What a refused change is called; the copy is `huvela.documents.errors.<rule>`. */
export type LifecycleRefusal
  = | 'draft_pending'
    | 'reason_required'
    | 'reason_not_expected'
    | 'version_not_draft'
    | 'request_closed';

export interface DocumentFacts {
  readonly state: DocumentState;
  /** Whether one of its versions is a draft. */
  readonly hasDraft: boolean;
}

/**
 * Whether a new version may be stored, and whether it supersedes the issued one. A Document with a
 * draft takes no other version until the draft is issued or rejected; after the first issue, a new
 * version supersedes the issued one and requires a reason.
 */
export function newVersion(document: DocumentFacts, input: { readonly reason: string | null }): { readonly supersedes: boolean } | { readonly refused: LifecycleRefusal } {
  if (document.hasDraft) return { refused: 'draft_pending' };
  const supersedes = document.state === 'issued';
  if (supersedes && input.reason === null) return { refused: 'reason_required' };
  if (!supersedes && input.reason !== null) return { refused: 'reason_not_expected' };
  return { supersedes };
}

/** Whether a version may be issued or rejected: only a draft. */
export function review(version: { readonly state: VersionState }): { readonly ok: true } | { readonly refused: LifecycleRefusal } {
  return version.state === 'draft' ? { ok: true } : { refused: 'version_not_draft' };
}

/** The request state after a version of its type is stored for it: issued fulfils it, a draft awaits review. */
export function afterSubmission(request: { readonly state: RequestState }, input: { readonly issued: boolean }): RequestState | { readonly refused: LifecycleRefusal } {
  if (request.state !== 'open') return { refused: 'request_closed' };
  return input.issued ? 'fulfilled' : 'submitted';
}

/** The request state after its submitted draft is reviewed: issued fulfils it, rejected opens it again. */
export function afterReview(request: { readonly state: RequestState }, input: { readonly issued: boolean }): RequestState {
  if (request.state !== 'submitted') return request.state;
  return input.issued ? 'fulfilled' : 'open';
}

/** Whether a request can still be cancelled. */
export function cancellable(request: { readonly state: RequestState }): boolean {
  return request.state === 'open' || request.state === 'submitted';
}

/** A Document's expiry on the reading date: none, valid, expiring within the lead days, or expired (the day after it ends). */
export function expiryStatus(expiresOn: LocalDate | null, on: LocalDate, leadDays: number = EXPIRY_LEAD_DAYS): ExpiryStatus {
  if (expiresOn === null) return 'none';
  if (LocalDate.isAfter(on, expiresOn)) return 'expired';
  if (LocalDate.daysBetween(on, expiresOn) <= leadDays) return 'expiring';
  return 'valid';
}

/** Whether an open request is past its due date on the reading date. */
export function overdue(request: { readonly state: RequestState; readonly dueOn: LocalDate }, on: LocalDate): boolean {
  return request.state === 'open' && LocalDate.isAfter(on, request.dueOn);
}
