/**
 * The clinical review of an uploaded file (ADR 0152). Pure: the entry point loads the Document,
 * asks here what a change may do, and writes it.
 *
 * - A file a person uploads about themselves into an occupational-health Document (a medical
 *   certificate, an ASO) may say more than it should. Its Document is `pending` until a staff
 *   member who opened it confirms it has no clinical content (`confirmed`) or flags it
 *   (`flagged`); a pending draft is not issued, so nothing treats it as non-clinical before then.
 * - Flagging raises the Document's class to `health_clinical`, from any other class and at any
 *   time, so a file staff stored themselves can be flagged too. It is never lowered again.
 * - A new upload by the person into a confirmed Document makes it `pending` again: nobody has seen
 *   the new file. A Document already clinical needs no review.
 */
export const CLINICAL_REVIEW_STATES = ['pending', 'confirmed', 'flagged'] as const;
export type ClinicalReview = (typeof CLINICAL_REVIEW_STATES)[number];

/** The class a file with clinical content is raised to. */
export const CLINICAL_CLASS = 'health_clinical';

/** The class whose uploads by the person they are about wait for a clinical review. */
export const REVIEWED_CLASS = 'health_occupational';

/** What a refused review is called; the copy is `huvela.documents.errors.<rule>`. */
export type ClinicalRefusal
  = | 'clinical_review_pending'
    | 'clinical_review_not_pending'
    | 'already_clinical';

/**
 * The review state after a version is stored: `pending` for the person's own upload into an
 * occupational-health Document, unchanged otherwise.
 */
export function reviewAfterUpload(document: { readonly dataClass: string; readonly clinicalReview: ClinicalReview | null }, input: { readonly byOwner: boolean }): ClinicalReview | null {
  if (input.byOwner && document.dataClass === REVIEWED_CLASS) return 'pending';
  return document.clinicalReview;
}

/** The review state after a draft is rejected: a pending review ends with the file it was about. */
export const reviewAfterRejection = (review: ClinicalReview | null): ClinicalReview | null => (review === 'pending' ? null : review);

/** Whether a draft may be issued: not while its Document waits for a clinical review. */
export const issuable = (review: ClinicalReview | null): { readonly refused: ClinicalRefusal } | null =>
  (review === 'pending' ? { refused: 'clinical_review_pending' } : null);

/** Whether the Document may be flagged: any class but the clinical one. */
export const flaggable = (document: { readonly dataClass: string }): { readonly refused: ClinicalRefusal } | null =>
  (document.dataClass === CLINICAL_CLASS ? { refused: 'already_clinical' } : null);

/** Whether the Document may be confirmed non-clinical: only while its review is pending. */
export const confirmable = (document: { readonly clinicalReview: ClinicalReview | null }): { readonly refused: ClinicalRefusal } | null =>
  (document.clinicalReview === 'pending' ? null : { refused: 'clinical_review_not_pending' });
