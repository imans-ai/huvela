/**
 * The shapes the `requirements/documents` routes answer with, as the client reads them, and the
 * pure helpers the Documents tab, the review form and the settings sections share. No Nuxt, no Vue
 * runtime.
 */

/** The contribution ids, the same as the server halves'. */
export const DOCUMENTS_TAB = 'requirements-documents.documents';
export const PENDING_REVIEW = 'requirements-documents.pending_review';

export const REQUIREMENT_STATES = ['satisfied', 'held_outside', 'missing', 'invalid', 'unverified', 'expiring'] as const;
export type RequirementState = (typeof REQUIREMENT_STATES)[number];

export const DOCUMENT_SUBJECTS = ['person', 'relationship', 'dependant'] as const;
export type DocumentSubjectKind = (typeof DOCUMENT_SUBJECTS)[number];
export const UPLOADERS = ['self', 'hr', 'guest'] as const;
export type Uploader = (typeof UPLOADERS)[number];
export const READERS = ['self', 'manager', 'hr'] as const;
export type Reader = (typeof READERS)[number];
export const SEVERITIES = ['block', 'warn'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const ACCEPTANCE_LEVELS = ['acknowledgement', 'simple_signature', 'qualified_signature'] as const;
/** The Data Classes a document type may have (the sensitive ones need their own Permission to read). */
export const DOCUMENT_CLASSES = ['personal_identity', 'employment', 'health_occupational', 'protected', 'directory'] as const;

export const PREDICATE_KINDS = ['relationship_kind', 'worker_category', 'job', 'job_attribute', 'establishment', 'legal_entity', 'foreign_national', 'work_arrangement'] as const;
export type PredicateKind = (typeof PREDICATE_KINDS)[number];
export const TRIGGER_KINDS = ['at_confirmation', 'before_start', 'every_months', 'before_expiry'] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

export type Predicate
  = | { readonly kind: 'relationship_kind'; readonly values: readonly string[] }
    | { readonly kind: 'worker_category'; readonly values: readonly string[] }
    | { readonly kind: 'job'; readonly values: readonly string[] }
    | { readonly kind: 'job_attribute'; readonly attribute: string; readonly values: readonly string[] }
    | { readonly kind: 'establishment'; readonly values: readonly string[] }
    | { readonly kind: 'legal_entity'; readonly values: readonly string[] }
    | { readonly kind: 'foreign_national' }
    | { readonly kind: 'work_arrangement'; readonly values: readonly string[] };

export type Trigger
  = | { readonly kind: 'at_confirmation' }
    | { readonly kind: 'before_start'; readonly days: number }
    | { readonly kind: 'every_months'; readonly months: number }
    | { readonly kind: 'before_expiry'; readonly days: number };

export interface OpenRequest {
  readonly id: string;
  readonly state: 'open' | 'submitted';
  readonly dueOn: string;
  readonly overdue: boolean;
  readonly taskId: string | null;
  readonly version: number;
}

export interface RequirementStatus {
  readonly key: string;
  readonly type: string;
  readonly labelKey: string;
  readonly dataClass: string;
  readonly source: 'pack' | 'organization';
  readonly pack: string | null;
  readonly severity: Severity;
  readonly trigger: Trigger;
  readonly dueDays: number;
  readonly state: RequirementState;
  readonly documentId: string | null;
  readonly renewOn: string | null;
  readonly heldOutside: { readonly reason: string } | null;
  readonly unknownFacts: readonly string[];
  readonly request: OpenRequest | null;
}

export interface RelationshipRequirements {
  readonly relationshipId: string;
  readonly personId: string;
  readonly legalEntityId: string;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly statuses: readonly RequirementStatus[];
}

export interface PersonRequirements {
  readonly personId: string | null;
  readonly on: string;
  readonly self: boolean;
  readonly relationships: readonly RelationshipRequirements[];
}

export interface DocumentPolicy {
  readonly type: string;
  readonly subject: DocumentSubjectKind;
  readonly dataClass: string;
  readonly retentionRule: string;
  readonly tracksExpiry: boolean;
  readonly expiryLeadDays: number | null;
  readonly acceptanceLevel: string | null;
  readonly uploadedBy: readonly Uploader[];
  readonly readBy: readonly Reader[];
  readonly evidences: string | null;
}

export interface PolicyView extends DocumentPolicy {
  readonly labelKey: string | null;
  readonly source: 'organization' | 'pack' | 'fallback';
  readonly restriction: 'forbidden' | 'needs_justification' | null;
  readonly id: string | null;
  readonly version: number;
}

export interface Policies {
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly country: string | null;
  readonly policies: readonly PolicyView[];
}

export interface RequirementRule {
  readonly key: string;
  readonly rowId: string | null;
  readonly rowVersion: number | null;
  readonly source: 'pack' | 'organization';
  readonly pack: string | null;
  readonly packKey: string | null;
  readonly type: string;
  readonly predicates: readonly Predicate[];
  readonly trigger: Trigger;
  readonly severity: Severity;
  readonly dueDays: number;
  readonly justification: string | null;
  readonly heldOutside: { readonly reason: string } | null;
  readonly active: boolean;
}

export interface RequirementRules {
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly requirements: readonly RequirementRule[];
}

export interface ReviewItem {
  readonly documentId: string;
  readonly versionId: string;
  readonly documentVersion: number;
  readonly type: string;
  readonly labelKey: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly relationshipId: string | null;
  readonly fileName: string;
  readonly submittedAt: string;
}

type BadgeColor = 'neutral' | 'info' | 'success' | 'warning' | 'error';

export const STATE_COLORS: Readonly<Record<RequirementState, BadgeColor>> = {
  satisfied: 'success',
  held_outside: 'neutral',
  missing: 'error',
  invalid: 'error',
  unverified: 'info',
  expiring: 'warning',
};

/** Requirements that need something, first; satisfied and held outside last. */
export function byUrgency(statuses: readonly RequirementStatus[]): RequirementStatus[] {
  const order: Readonly<Record<RequirementState, number>> = { missing: 0, invalid: 1, unverified: 2, expiring: 3, held_outside: 4, satisfied: 5 };
  return [...statuses].sort((a, b) => order[a.state] - order[b.state] || (a.severity === b.severity ? 0 : a.severity === 'block' ? -1 : 1));
}

/** A copy key's text, or the fallback when the key has no copy (a type the Organization added). */
export function labelOr(label: (key: string) => string, key: string, fallback: string): string {
  const text = label(key);
  return text === key ? fallback : text;
}
