/**
 * The shapes the `relationships/core` routes answer with, as the client reads them, and the pure
 * helpers the Employment tab and the list cells share. No Nuxt, no Vue runtime.
 */

/** The contribution ids, the same as the server halves'. */
export const EMPLOYMENT_TAB = 'relationships-core.employment';
export const STATUS_FILTER = 'relationships-core.status';
export const LEGAL_ENTITY_FILTER = 'relationships-core.legal_entity';
export const UNCONFIRMED_STARTS = 'relationships-core.unconfirmed_starts';
export const TERMS_ENDING = 'relationships-core.terms_ending';
export const STATUS_COLUMN = 'relationships-core.status';
export const LEGAL_ENTITY_COLUMN = 'relationships-core.legal_entity';
export const REGISTRATION_FORMATS = 'relationships-core.registration_formats';
export const TERM_ENDING_LEAD_DAYS = 'relationships-core.term_ending_lead_days';
/** HR's Home card of active relationships at each month end. */
export const HEADCOUNT_TREND_CARD = 'people.headcount-trend';

export const DRAFTABLE_KINDS = ['employee', 'intern', 'officer'] as const;
export type RelationshipKind = 'employee' | 'intern' | 'officer' | 'contractor' | 'external_worker';
export type RelationshipState = 'pre_hire' | 'active' | 'ended' | 'cancelled';
export type RecordState = 'draft' | 'confirmed' | 'cancelled';
export const STATUS_FILTER_VALUES = ['active', 'pre_hire', 'draft', 'ended', 'cancelled'] as const;

export interface Traits {
  readonly onPayroll: boolean;
  readonly countsAsHeadcount: boolean;
  readonly tracksTime: boolean;
  readonly accruesLeave: boolean;
  readonly mayManage: boolean;
  readonly performance: boolean;
  readonly disciplinary: boolean;
}

export interface ContractTermsEntry {
  readonly rowId: string;
  readonly from: string;
  readonly to: string | null;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly movementId: string | null;
  readonly recordedAt: string;
  readonly workerCategory: string;
  readonly workerCategoryVersion: string | null;
  readonly contractType: 'indefinite' | 'fixed_term';
  readonly contractSubtype: string | null;
  readonly plannedEnd: string | null;
  readonly weeklyHours: string | null;
  readonly fullTimeEquivalent: string | null;
  readonly serviceDescription: string | null;
}

export interface Finding {
  readonly severity: 'error' | 'warning';
  readonly group: string;
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface EmploymentRelationship {
  readonly id: string;
  readonly legalEntity: { readonly id: string; readonly name: string; readonly country: string };
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly version: number;
  readonly employment: {
    readonly kind: RelationshipKind;
    readonly recordState: RecordState;
    readonly state: RelationshipState;
    readonly stateFrom: string | null;
    readonly stateTo: string | null;
    readonly registrationNumber: string | null;
    readonly start: string;
    readonly end: string | null;
    readonly cancelReason: string | null;
    /** For a started confirmed relationship: the last day it may still be cancelled as a no-show; `null` otherwise. */
    readonly noShowUntil: string | null;
    readonly category: { readonly code: string; readonly labelKey: string } | null;
    readonly traits: Traits;
    readonly contractTerms: ContractTermsEntry | null;
    readonly contractHistory: readonly ContractTermsEntry[];
    readonly draft: { readonly movementId: string; readonly findings: readonly Finding[] } | null;
    readonly pack: string;
    readonly recordsOnly: boolean;
  } | null;
}

export interface Employment {
  readonly personId: string;
  readonly on: string;
  readonly relationships: readonly EmploymentRelationship[];
  readonly draftableKinds: readonly RelationshipKind[];
}

export interface DraftOptions {
  readonly legalEntityId: string;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly kinds: readonly {
    readonly kind: RelationshipKind;
    readonly categories: readonly { readonly code: string; readonly labelKey: string; readonly default: boolean; readonly requiredFields: readonly string[] }[];
    readonly contractTypes: readonly { readonly type: 'indefinite' | 'fixed_term'; readonly subtype: string | null; readonly labelKey: string }[];
    readonly numbered: boolean;
  }[];
}

export interface RelationshipSummary {
  readonly id: string;
  readonly recordState: RecordState;
  readonly registrationNumber: string | null;
  readonly version: number;
}

export interface DraftResult {
  readonly relationship: RelationshipSummary;
  readonly movementId: string;
  readonly findings: readonly Finding[];
}

/** An action of the Employment tab on one relationship. */
export type RelationshipAction = 'confirm' | 'cancel' | 'correct' | 'contact';

/** One relationship as a people-list cell receives it. */
export interface RelationshipCell {
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly legalEntity: string;
  readonly kind: RelationshipKind | null;
  readonly state: RelationshipState | null;
}

/** The cells a list column received, whatever the server sent. */
export function cellsOf(value: unknown): RelationshipCell[] {
  return Array.isArray(value) ? value.filter((item): item is RelationshipCell => typeof item === 'object' && item !== null && 'relationshipId' in item) : [];
}

export const STATE_COLORS: Readonly<Record<RelationshipState | 'draft', 'success' | 'info' | 'neutral' | 'warning' | 'error'>> = {
  active: 'success',
  pre_hire: 'info',
  draft: 'warning',
  ended: 'neutral',
  cancelled: 'neutral',
};

/** The state a badge shows: a draft is "not confirmed", whatever its date. */
export function displayState(employment: { readonly recordState: RecordState; readonly state: RelationshipState }): RelationshipState | 'draft' {
  return employment.recordState === 'draft' ? 'draft' : employment.state;
}

/** Whether a kind may hold a Registration Number at all: never a contractor or an external worker. */
export const isNumberedKind = (kind: RelationshipKind): boolean => kind === 'employee' || kind === 'intern' || kind === 'officer';

/**
 * The copy key of a word that follows the kind (ADR 0014 item 4): a hire, a registration number, an
 * employer say so only of employment kinds; other kinds get neutral words.
 */
export function kindWord(kind: RelationshipKind, word: 'start' | 'number' | 'relationship'): string {
  const employment = kind === 'employee' || kind === 'intern' || kind === 'officer';
  return `huvela.people.relationships_core.words.${word}.${employment ? kind : 'engagement'}`;
}

/** The relationship to show first: an active one, else a pre-hire, else a draft, else the latest. */
export function defaultRelationship(relationships: readonly EmploymentRelationship[]): EmploymentRelationship | null {
  const rank = (item: EmploymentRelationship) => {
    const employment = item.employment;
    if (!employment) return 5;
    if (employment.recordState === 'draft') return 2;
    return { active: 0, pre_hire: 1, ended: 3, cancelled: 4 }[employment.state];
  };
  return [...relationships].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** One month of the headcount trend: its month (`YYYY-MM`), the day counted on, and the count. */
export interface HeadcountPoint {
  readonly month: string;
  readonly on: string;
  readonly active: number;
}

/** The trend a Home card received, whatever the server sent: the well-formed points, oldest first. */
export function headcountOf(value: unknown): HeadcountPoint[] {
  const points = typeof value === 'object' && value !== null ? (value as { points?: unknown }).points : null;
  if (!Array.isArray(points)) return [];
  return points.filter((item): item is HeadcountPoint => typeof item === 'object' && item !== null
    && typeof (item as HeadcountPoint).month === 'string'
    && typeof (item as HeadcountPoint).on === 'string'
    && typeof (item as HeadcountPoint).active === 'number');
}

/** A month (`YYYY-MM`) as a short label in a locale ("Mar 2026"). */
export function monthLabel(month: string, locale: string): string {
  const [year, number] = month.split('-').map(Number);
  if (!year || !number) return month;
  return new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(year, number - 1, 1));
}

/** Which parts of the hand-over to `journeys` are registered (the new-person page, the termination step). */
export interface HandoverOptions {
  readonly hiring: boolean;
  readonly offboarding: boolean;
}

/** What `journeys` opened, and the page under `/huvela/` to go to. */
export interface HandoverView {
  readonly caseId: string;
  readonly to: string;
}
