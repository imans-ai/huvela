/**
 * The rules of a Survey Round that need no database: the Group Dimension catalogue and its
 * minimums, the Release Plan, the fatigue rule, Survey Coverage and the suppression forecast drawn
 * from admitted counts. Pure.
 */

/** The product-fixed catalogue of Group Dimensions. `shift` and `job_family` wait for their ports. */
export const GROUP_DIMENSIONS = ['unit_top', 'reporting_group', 'legal_entity', 'establishment', 'relationship_kind', 'tenure_band', 'work_arrangement'] as const;
export type GroupDimension = (typeof GROUP_DIMENSIONS)[number];

/** Personal attributes: a breakdown by one needs max(N, 10). */
const PERSONAL: readonly GroupDimension[] = ['relationship_kind', 'tenure_band', 'work_arrangement'];
/** At most four per Round (the engine's limit); the hierarchy uses two. */
export const MAX_DIMENSIONS = 4;
/** A Series that repeats more often than this needs a larger Reporting Group. */
export const FREQUENT_SERIES_DAYS = 90;

export const TENURE_BANDS = ['under_1y', 'y1_3', 'y3_5', 'over_5y'] as const;
export type ClimateTenureBand = (typeof TENURE_BANDS)[number];

/** The climate minimum: max(5, the Organization's survey minimum). */
export function climateMinimum(organizationMinimum: number): number {
  return Math.max(5, organizationMinimum);
}

/** The Reporting Group minimum, which is also the threshold its merge works to. */
export function reportingGroupMinimum(minimum: number, frequent: boolean): number {
  return frequent ? Math.max(minimum + 2, 10) : Math.max(minimum + 2, 7);
}

/** The minimum of one dimension: the Collection's for the structure, more for the hierarchy and personal attributes. */
export function dimensionMinimum(dimension: GroupDimension, minimum: number, frequent: boolean): number {
  if (dimension === 'reporting_group') return reportingGroupMinimum(minimum, frequent);
  if (PERSONAL.includes(dimension)) return Math.max(minimum, 10);
  return minimum;
}

/** The dimensions a Round may choose, or the code of what is wrong with them. */
export function dimensionProblem(dimensions: readonly string[]): string | null {
  if (dimensions.length > MAX_DIMENSIONS) return 'too_many_dimensions';
  if (new Set(dimensions).size !== dimensions.length) return 'dimension_repeated';
  if (!dimensions.every(code => (GROUP_DIMENSIONS as readonly string[]).includes(code))) return 'dimension_unknown';
  if (dimensions.includes('reporting_group') && !dimensions.includes('unit_top')) return 'reporting_group_needs_unit_top';
  return null;
}

/** What a Release Plan is built from: the items of the revision. */
export interface PlanItem {
  readonly id: string;
  readonly theme: string | null;
  readonly type: 'scale' | 'nps' | 'single_choice' | 'multi_choice' | 'text';
  readonly polarity: 'positive' | 'negative';
}

export interface PlannedDimensionInput {
  readonly code: string;
  readonly minimum?: number;
  readonly nestedIn?: string;
}

export interface RoundPlan {
  readonly dimensions: readonly PlannedDimensionInput[];
  readonly views: readonly { readonly key: string; readonly groupBy: readonly string[] }[];
  readonly bands: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly composites: readonly { readonly key: string; readonly items: readonly string[]; readonly band: string }[];
}

const AGREEMENT: Readonly<Record<string, string>> = { 1: 'unfavourable', 2: 'unfavourable', 3: 'neutral', 4: 'favourable', 5: 'favourable' };
const REVERSED: Readonly<Record<string, string>> = { 1: 'favourable', 2: 'favourable', 3: 'neutral', 4: 'unfavourable', 5: 'unfavourable' };
const NPS: Readonly<Record<string, string>> = Object.fromEntries(Array.from({ length: 11 }, (_, n) => [String(n), n <= 6 ? 'detractor' : n <= 8 ? 'passive' : 'promoter']));

/** The view key of a single dimension, and of the hierarchy pair. */
export const viewKeyOf = (dimension: GroupDimension) => `by_${dimension}`;
export const HIERARCHY_VIEW = 'hierarchy';

/**
 * The Release Plan of a Round: the total (implicit), each chosen dimension alone and the hierarchy
 * pair (`reporting_group` nested in `unit_top`), never another pair; favourability bands on the 1–5
 * scale (flipped for a negative item), eNPS bands, and one Theme score per Theme.
 */
export function roundPlan(input: { readonly dimensions: readonly GroupDimension[]; readonly minimum: number; readonly frequent: boolean; readonly items: readonly PlanItem[] }): RoundPlan {
  const dimensions = input.dimensions.map((code): PlannedDimensionInput => ({
    code,
    minimum: dimensionMinimum(code, input.minimum, input.frequent),
    ...(code === 'reporting_group' ? { nestedIn: 'unit_top' } : {}),
  }));
  const views = input.dimensions.flatMap(code => (code === 'reporting_group'
    ? [{ key: HIERARCHY_VIEW, groupBy: ['unit_top', 'reporting_group'] }]
    : [{ key: viewKeyOf(code), groupBy: [code] }]));
  const bands: Record<string, Readonly<Record<string, string>>> = {};
  const themes = new Map<string, string[]>();
  for (const item of input.items) {
    if (item.type === 'scale') {
      bands[item.id] = item.polarity === 'negative' ? REVERSED : AGREEMENT;
      if (item.theme) themes.set(item.theme, [...(themes.get(item.theme) ?? []), item.id]);
    }
    else if (item.type === 'nps') bands[item.id] = NPS;
  }
  const composites = [...themes].map(([key, items]) => ({ key, items, band: 'favourable' }));
  return { dimensions, views, bands, composites };
}

/** The kind of invitation a Round is, for the fatigue rule: which may be skipped, and in what order. */
export type InvitationKind = 'climate' | 'enps' | 'custom' | 'pulse' | 'journey' | 'mood';
/** The kinds the fatigue rule may skip; the others are never skipped and still count. */
const SKIPPABLE: readonly InvitationKind[] = ['mood', 'pulse', 'journey'];
export const FATIGUE_LIMIT = 3;
export const FATIGUE_DAYS = 30;

/** Whether a new invitation of `kind` is skipped for a person who already had `received` in the last 30 days. */
export function skippedByFatigue(kind: InvitationKind, received: number, limit = FATIGUE_LIMIT): boolean {
  return SKIPPABLE.includes(kind) && received >= limit;
}

export interface Coverage {
  readonly inScope: number;
  readonly reachable: number;
  /** reachable ÷ in scope, whole percent; `null` when nobody is in scope. */
  readonly coverage: number | null;
  /** Under 70% coverage a group is "not representative". */
  readonly representative: boolean;
}

export const REPRESENTATIVE_COVERAGE = 70;

const percent = (part: number, whole: number) => (whole === 0 ? null : Math.floor((part * 100) / whole + 0.5));

export function coverageOf(inScope: number, reachable: number): Coverage {
  const coverage = percent(reachable, inScope);
  return { inScope, reachable, coverage, representative: coverage !== null && coverage >= REPRESENTATIVE_COVERAGE };
}

/** answered ÷ reachable, whole percent. */
export const participationOf = (answered: number, reachable: number) => percent(answered, reachable);

/** One planned cell, as the forecast sees it: admitted people and its minimum. */
export interface ForecastCell {
  readonly admitted: number;
  readonly minimum: number;
}

export interface ForecastPoint {
  /** Participation, percent. */
  readonly participation: number;
  /** Cells that would be under their minimum at that participation. */
  readonly hidden: number;
  readonly cells: number;
  /** The total would be under the minimum: nothing would be released. */
  readonly nothing: boolean;
}

/**
 * The suppression forecast of the editor: at each participation from 10% to 100%, how many planned
 * cells would have fewer expected answers than their minimum. Drawn from admitted counts only, so
 * it shows the least that would be hidden: the joint rule at close may hide more.
 */
export function suppressionForecast(cells: readonly ForecastCell[], total: ForecastCell): ForecastPoint[] {
  return Array.from({ length: 10 }, (_, index) => {
    const participation = (index + 1) * 10;
    const expected = (admitted: number) => Math.floor((admitted * participation) / 100);
    return {
      participation,
      hidden: cells.filter(cell => expected(cell.admitted) < cell.minimum).length,
      cells: cells.length,
      nothing: expected(total.admitted) < total.minimum,
    };
  });
}

/** The climate tenure band of a service start on a date: under a year, 1–3, 3–5, over 5 years. */
export function tenureBandOf(serviceFrom: string, on: string): ClimateTenureBand {
  const [fy, fm, fd] = serviceFrom.split('-').map(Number) as [number, number, number];
  const [oy, om, od] = on.split('-').map(Number) as [number, number, number];
  let years = oy - fy;
  if (om < fm || (om === fm && od < fd)) years -= 1;
  if (years < 1) return 'under_1y';
  if (years < 3) return 'y1_3';
  if (years < 5) return 'y3_5';
  return 'over_5y';
}

const KIND_ORDER = ['employee', 'officer', 'intern'];

/** The relationship whose values a person answers with: by kind (employee, officer, intern), then earliest start, then id. */
export function chooseRelationship<T extends { readonly relationshipId: string; readonly kind: string; readonly start: string }>(relationships: readonly T[]): T | null {
  const rank = (kind: string) => (KIND_ORDER.includes(kind) ? KIND_ORDER.indexOf(kind) : KIND_ORDER.length);
  return [...relationships].sort((a, b) => rank(a.kind) - rank(b.kind)
    || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)
    || (a.relationshipId < b.relationshipId ? -1 : a.relationshipId > b.relationshipId ? 1 : 0))[0] ?? null;
}
