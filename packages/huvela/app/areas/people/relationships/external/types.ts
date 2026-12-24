/**
 * The shapes the `relationships/external` routes answer with, as the client reads them, and the
 * pure helpers its screens share. No Nuxt, no Vue runtime.
 */

/** The contribution ids, the same as the server halves'. */
export const REVIEWS_DUE = 'relationships-external.reviews_due';
export const EXTERNAL_PARTY_FILTER = 'relationships-external.external_party';
export const ENGAGEMENT_SECTION = 'relationships-external.engagement';
export const ENGAGEMENT_DRAFT = 'relationships-external.draft';

export const EXTERNAL_PARTY_ROLES = [
  'agency', 'provider', 'contractor_company', 'school', 'training_entity',
  'training_provider', 'occupational_clinic', 'safety_consultancy', 'assistance_provider',
] as const;
export type ExternalPartyRole = (typeof EXTERNAL_PARTY_ROLES)[number];

export const EXTERNAL_PARTY_TYPES = ['organization', 'natural_person'] as const;
export type ExternalPartyType = (typeof EXTERNAL_PARTY_TYPES)[number];

export const NON_EMPLOYEE_KINDS = ['contractor', 'external_worker'] as const;
export type NonEmployeeKind = (typeof NON_EMPLOYEE_KINDS)[number];

export const isNonEmployeeKind = (kind: string): kind is NonEmployeeKind => (NON_EMPLOYEE_KINDS as readonly string[]).includes(kind);

/** The roles an External Party must hold for each non-employee kind, as the server checks them. */
export const ROLES_FOR_KIND: Readonly<Record<NonEmployeeKind, readonly ExternalPartyRole[]>> = {
  contractor: ['contractor_company'],
  external_worker: ['agency', 'provider'],
};

export interface ExternalParty {
  readonly id: string;
  readonly type: ExternalPartyType;
  readonly name: string;
  readonly country: string;
  readonly taxIdKind: string | null;
  readonly taxId: string | null;
  readonly taxIdFormatted: string | null;
  readonly roles: readonly ExternalPartyRole[];
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
  readonly archived: boolean;
  readonly archivedAt: string | null;
  readonly version: number;
}

export interface ExternalParties {
  readonly parties: readonly ExternalParty[];
  readonly roles: readonly ExternalPartyRole[];
}

export interface ExternalPartyPayload {
  readonly type: ExternalPartyType;
  readonly name: string;
  readonly country: string;
  readonly taxIdKind: string | null;
  readonly taxId: string | null;
  readonly roles: readonly ExternalPartyRole[];
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
}

export interface Engagement {
  readonly relationshipId: string;
  readonly on: string;
  readonly kind: 'employee' | 'intern' | 'officer' | 'contractor' | 'external_worker';
  readonly nonEmployee: boolean;
  readonly externalParty: { readonly id: string; readonly name: string; readonly type: ExternalPartyType; readonly roles: readonly ExternalPartyRole[] } | null;
  readonly supervisor: { readonly id: string; readonly name: string } | null;
  readonly coordinator: { readonly relationshipId: string; readonly name: string | null } | null;
  readonly serviceDescription: string | null;
  readonly mayReview: boolean;
}

export interface CoordinatorChoice {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string;
}

export const ANSWERS = ['yes', 'no', 'unknown'] as const;
export type Answer = (typeof ANSWERS)[number];

export const REVIEW_OUTCOMES = ['no_action', 'adjust_engagement', 'refer_to_specialist', 'end_or_reclassify'] as const;
export type ReviewOutcome = (typeof REVIEW_OUTCOMES)[number];

export interface ClassificationAnswer {
  readonly answer: Answer;
  readonly note: string | null;
}

export interface ClassificationReview {
  readonly id: string;
  readonly relationshipId: string;
  readonly state: 'open' | 'concluded';
  readonly questionSet: string;
  readonly answers: Readonly<Record<string, ClassificationAnswer>>;
  readonly reviewerName: string;
  readonly conclusion: string | null;
  readonly outcome: ReviewOutcome | null;
  readonly reviewedOn: string | null;
  readonly nextReviewOn: string | null;
  readonly concludedAt: string | null;
  readonly indicators: number;
  readonly unanswered: readonly string[];
  readonly version: number;
}

export interface ClassificationReviews {
  readonly relationshipId: string;
  readonly kind: NonEmployeeKind;
  readonly questionSet: string;
  readonly questions: readonly { readonly code: string; readonly element: string }[];
  readonly outcomes: readonly ReviewOutcome[];
  readonly reviews: readonly ClassificationReview[];
  readonly due: boolean;
}

export interface EngagementDraftPayload {
  readonly personId: string;
  readonly legalEntityId: string;
  readonly kind: NonEmployeeKind;
  readonly start: string;
  readonly contractTerms: {
    readonly contractType: 'indefinite' | 'fixed_term';
    readonly contractSubtype: string | null;
    readonly plannedEnd: string | null;
    readonly externalPartyId: string | null;
    readonly coordinatorRelationshipId: string | null;
    readonly serviceDescription: string | null;
  };
  /** The placement groups' values, by fact group code. */
  readonly facts: Readonly<Record<string, unknown>>;
  readonly workEmail: string | null;
}

/** The answers a form edits, one entry per question, from a review (or empty). */
export function answerDraft(questions: readonly { readonly code: string }[], answers: Readonly<Record<string, ClassificationAnswer>> = {}): Record<string, { answer: Answer | null; note: string }> {
  return Object.fromEntries(questions.map((question) => {
    const given = answers[question.code];
    return [question.code, { answer: given?.answer ?? null, note: given?.note ?? '' }];
  }));
}

/** The answers to send: only the questions that have an answer. */
export function answersPayload(draft: Readonly<Record<string, { answer: Answer | null; note: string }>>): Record<string, { answer: Answer; note: string | null }> {
  const out: Record<string, { answer: Answer; note: string | null }> = {};
  for (const [code, entry] of Object.entries(draft)) {
    if (entry.answer !== null) out[code] = { answer: entry.answer, note: entry.note.trim() || null };
  }
  return out;
}
