/**
 * The types the Round screens read (they mirror the routes under `/api/huvela/ui/climate/`) and
 * their pure helpers. No Nuxt or Vue runtime import.
 */
import type { LocalizedText, SurveyKind } from '../surveys/model';

export const GROUP_DIMENSIONS = ['unit_top', 'reporting_group', 'legal_entity', 'establishment', 'relationship_kind', 'tenure_band', 'work_arrangement'] as const;
export type GroupDimension = (typeof GROUP_DIMENSIONS)[number];
export const MAX_DIMENSIONS = 4;
export type RoundState = 'scheduled' | 'open' | 'closed' | 'released' | 'insufficient' | 'cancelled';
export type RoundIdentityMode = 'anonymous' | 'identified';

export interface Coverage {
  readonly inScope: number;
  readonly reachable: number;
  readonly coverage: number | null;
  readonly representative: boolean;
}

export interface ForecastPoint {
  readonly participation: number;
  readonly hidden: number;
  readonly cells: number;
  readonly nothing: boolean;
}

export interface ReportingGroupView {
  readonly id: string;
  readonly unitTopId: string;
  readonly unitTopName: string | null;
  readonly members: readonly { readonly id: string; readonly name: string | null }[];
  readonly residual: boolean;
  readonly admitted: number;
}

export interface AudiencePreviewView {
  readonly on: string;
  readonly minimum: number;
  readonly totalOnly: boolean;
  readonly dimensions: readonly GroupDimension[];
  readonly coverage: Coverage;
  readonly notReachable: { readonly noUser: number; readonly fatigue: number };
  readonly ambiguous: number;
  readonly reportingGroupMinimum: number | null;
  readonly groups: readonly ReportingGroupView[];
  readonly unitTops: readonly { readonly id: string; readonly name: string | null; readonly admitted: number; readonly breakdown: boolean }[];
  readonly forecast: readonly ForecastPoint[];
  readonly refusal: { readonly rule: string; readonly roundId: string | null } | null;
}

export type PublishedCount = { readonly exact: number } | { readonly from: number; readonly below: number | null };

export interface RoundView {
  readonly suggestionWindow?: boolean;
  readonly id: string;
  readonly surveyId: string;
  readonly surveyKind: SurveyKind;
  readonly title: LocalizedText;
  readonly surveyRevision: number;
  readonly minutes: number;
  readonly seriesId: string | null;
  readonly comparisonRoundId: string | null;
  readonly shareReportingGroup: boolean;
  readonly identityMode: RoundIdentityMode;
  readonly audienceVersionId: string;
  readonly dimensions: readonly GroupDimension[];
  readonly unitLevel: number;
  readonly opensAt: string;
  readonly closesAt: string;
  readonly shareOn: string;
  readonly state: RoundState;
  readonly minimum: number | null;
  readonly totalOnly: boolean;
  readonly coverage: Coverage | null;
  readonly notReachable: { readonly noUser: number; readonly fatigue: number } | null;
  readonly groups: readonly ReportingGroupView[];
  readonly answered: PublishedCount | null;
  readonly participation: number | null;
  readonly version: number;
}

export interface Invitation {
  readonly admissionId: string;
  readonly roundId: string;
  readonly kind: SurveyKind;
  readonly title: LocalizedText;
  readonly purpose: LocalizedText;
  readonly minutes: number;
  readonly identityMode: RoundIdentityMode;
  readonly minimum: number | null;
  readonly closesAt: string;
  readonly shareOn: string;
  /** Notes the viewer's countries add to a survey's introduction (in Brazil, the ethics channel and CVV 188). */
  readonly introNoteKeys: readonly string[];
  readonly planLine?: { readonly completed: number; readonly notPursued: number } | null;
}

export interface SeriesView {
  readonly id: string;
  readonly surveyId: string;
  readonly cadenceDays: number;
  readonly state: 'active' | 'paused';
  readonly version: number;
}

/** The forecast point nearest a participation on the slider (steps of 10%). */
export function forecastAt(forecast: readonly ForecastPoint[], participation: number): ForecastPoint | null {
  if (forecast.length === 0) return null;
  return [...forecast].sort((a, b) => Math.abs(a.participation - participation) - Math.abs(b.participation - participation))[0] ?? null;
}

/** Whether a set of dimensions may be chosen: at most four, and Reporting Groups only with `unit_top`. */
export function dimensionsProblem(dimensions: readonly string[]): 'too_many_dimensions' | 'reporting_group_needs_unit_top' | null {
  if (dimensions.length > MAX_DIMENSIONS) return 'too_many_dimensions';
  if (dimensions.includes('reporting_group') && !dimensions.includes('unit_top')) return 'reporting_group_needs_unit_top';
  return null;
}

/** A published count as words' parameters: exact, or a range with its upper bound. */
export function countText(count: PublishedCount | null): { kind: 'exact' | 'range' | 'open' | 'none'; from: number; below: number | null } {
  if (!count) return { kind: 'none', from: 0, below: null };
  if ('exact' in count) return { kind: 'exact', from: count.exact, below: null };
  return { kind: count.below === null ? 'open' : 'range', from: count.from, below: count.below };
}

/** A `datetime-local` value (the browser's zone) as an instant, or `null` when empty; the reverse to show one. */
export function instantFromLocal(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function localFromInstant(instant: string | null): string {
  if (!instant) return '';
  const date = new Date(instant);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
