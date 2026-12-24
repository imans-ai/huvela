/**
 * The response types of the `identity/lifecycle` group's routes, mirrored from its server entry
 * (client code never imports `server/`), and the pure helpers its screens share.
 */

/** The Access tab's id, as the server's record query lists it. */
export const ACCESS_TAB = 'identity-lifecycle.access';

/** The People setting holding the operational window, in days. */
export const OPERATIONAL_WINDOW = 'identity-lifecycle.operational_window_days';

export type LifecycleStage = 'active' | 'ended' | 'restricted';

export interface RecordStage {
  readonly personId: string;
  readonly stage: LifecycleStage;
  readonly lastDay: string | null;
  readonly restrictedFrom: string | null;
  readonly windowDays: number;
}

export type GrantKind = 'standard' | 'temporary' | 'break_glass';
export type ManagerSource = 'explicit' | 'unit_head' | 'inherited' | 'acting' | 'none';

export interface AccessGrantRow {
  readonly grantId: string;
  readonly userName: string;
  readonly profileLabelKey: string | null;
  readonly profileName: string | null;
  readonly kind: GrantKind;
  readonly endsAt: string | null;
}

export interface AccessManagerRow {
  readonly relationshipId: string;
  readonly managerPersonId: string | null;
  readonly managerName: string | null;
  readonly source: ManagerSource;
}

export interface PersonAccess {
  readonly personId: string;
  readonly self: boolean;
  readonly managers: readonly AccessManagerRow[];
  readonly grants: readonly AccessGrantRow[];
  readonly stage: RecordStage;
}

export type SchemeMatch = 'same' | 'differs' | 'only_here';

export interface SchemeComparison {
  readonly scheme: string;
  readonly labelKey: string | null;
  readonly issuingCountry: string;
  readonly match: SchemeMatch;
}

export interface MergeRelationship {
  readonly id: string;
  readonly legalEntityId: string;
  readonly kind?: string;
  readonly recordState?: string;
  readonly start?: string;
  readonly end?: string | null;
}

export interface MergeSide {
  readonly personId: string;
  readonly version: number;
  readonly displayName: string;
  readonly personCode: string | null;
  readonly birthDate?: string | null;
  readonly linked: boolean;
  readonly schemes: readonly SchemeComparison[];
  readonly relationships: readonly MergeRelationship[];
}

export type MergeRefusalRule = 'same_person' | 'already_merged' | 'identifier_conflict' | 'both_linked';

export interface MergeRefusal {
  readonly rule: MergeRefusalRule;
  readonly schemes?: readonly string[];
}

export interface MergePreview {
  readonly survivor: MergeSide;
  readonly absorbed: MergeSide;
  readonly moves: { readonly relationships: number; readonly identifiers: number; readonly modules: readonly string[] };
  readonly refusals: readonly MergeRefusal[];
}

export interface MergeResult {
  readonly mergeId: string;
  readonly survivorId: string;
  readonly absorbedId: string;
  readonly repointed: readonly string[];
}

export interface RetainedRelationship {
  readonly id: string;
  readonly legalEntityId: string;
  readonly kind?: string;
  readonly recordState?: string;
  readonly registrationNumber?: string | null;
  readonly start?: string;
  readonly end?: string | null;
}

export interface RetainedRecord {
  readonly person: { readonly id: string; readonly displayName: string | null; readonly personCode: string | null };
  readonly stage: RecordStage;
  readonly relationships: readonly RetainedRelationship[];
}

/** The badge colour of a scheme comparison, always shown with its label. */
export function matchColor(match: SchemeMatch): 'success' | 'error' | 'neutral' {
  if (match === 'same') return 'success';
  if (match === 'differs') return 'error';
  return 'neutral';
}

/** The day after a date, as an ISO date: the first day a record is out of use after its last day. */
export function dayAfter(date: string): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}
