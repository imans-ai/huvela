/**
 * The Population Spine of an Employment Relationship (ADR 0162). Pure.
 *
 * - `buildSpine`: the relationship's Timelines (status, contract terms, work setting, assignment,
 *   Cost Allocation), each as its believed rows, turned into intervals of coded coordinates: one
 *   interval wherever the relationship is active and no coordinate changes, cut at every change of
 *   any of them. A Timeline read before its first row gives `null` coordinates for those days
 *   (`unknown`, before an Opening State cutover), never a guess. Adjacent intervals with the same
 *   coordinates are one interval, so a Correction that rewrites a value with the same value, or a
 *   Movement that changes something the spine does not carry, cuts nothing.
 * - `buildAllocations`: the Cost Allocation's shares over the same active days, one row per Cost
 *   Centre and interval.
 * - `separationClassOf`: the closed Separation Class of an exit: the pack's mapping of the official
 *   motive when it has one, else the offboarding Modality, else `unknown`.
 * - `isChainSuccession` and `endingOf`: a relationship whose successor follows it by a
 *   `group_transfer`, a `succession` or a `conversion` did not exit; a rehire is a new hire after
 *   an exit.
 * - `withAncestry`: the units above each interval's unit on its dates, cutting an interval where
 *   its unit moves in the tree.
 * - `closedThroughOn`: people's facts are final through the previous month end once the grace
 *   period has passed.
 */
import { LocalDate } from '../../../../kernel/time';

/** The closed classification of an exit for turnover (GLOSSARY "Separation Class"). */
export const SEPARATION_CLASSES = ['voluntary', 'involuntary', 'mutual', 'end_of_term', 'retirement', 'death', 'other', 'unknown'] as const;
export type SeparationClass = (typeof SEPARATION_CLASSES)[number];

export const isSeparationClass = (value: unknown): value is SeparationClass => (SEPARATION_CLASSES as readonly unknown[]).includes(value);

/** The successions of a chain that continue the employment: the predecessor did not exit. */
export const CHAIN_SUCCESSIONS = ['group_transfer', 'succession', 'conversion'] as const;

export const isChainSuccession = (kind: string | null | undefined): boolean => (CHAIN_SUCCESSIONS as readonly (string | null | undefined)[]).includes(kind);

/** One believed row of a Timeline: half-open, `to` the first day it no longer holds. */
export interface Dated<V> {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly value: V;
}

export interface TermsValue {
  readonly workerCategory: string;
  readonly contractType: string;
  /** Exact decimal text (`'1'`, `'0.5'`); `null` when the contract terms carry none. */
  readonly fullTimeEquivalent: string | null;
  /** The Relationship Traits of the kind narrowed by this category. */
  readonly countsAsHeadcount: boolean;
  readonly tracksTime: boolean;
}

export interface WorkSettingValue {
  readonly establishmentId: string;
  readonly workLocationId: string | null;
  readonly arrangement: string;
}

export interface AssignmentValue {
  readonly unitId: string;
  readonly jobId: string;
  readonly functionJobId: string | null;
  readonly positionId: string | null;
}

export interface AllocationShareValue {
  readonly costCentreId: string;
  /** Exact decimal text. */
  readonly share: string;
}

export interface SpineFacts {
  readonly status: readonly Dated<string>[];
  readonly terms: readonly Dated<TermsValue>[];
  readonly workSetting: readonly Dated<WorkSettingValue>[];
  readonly assignment: readonly Dated<AssignmentValue>[];
  readonly allocation: readonly Dated<readonly AllocationShareValue[]>[];
}

/** The coordinates of one interval; `null` is unknown. */
export interface SpineCoordinates {
  readonly establishmentId: string | null;
  readonly workLocationId: string | null;
  readonly unitId: string | null;
  readonly jobId: string | null;
  readonly functionJobId: string | null;
  readonly positionId: string | null;
  readonly workerCategory: string | null;
  readonly contractType: string | null;
  readonly arrangement: string | null;
  readonly fullTimeEquivalent: string | null;
  readonly countsAsHeadcount: boolean | null;
  readonly tracksTime: boolean | null;
}

/** One interval of the spine: half-open, as the Timelines it comes from. */
export interface SpineInterval extends SpineCoordinates {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

export interface AllocationInterval {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly costCentreId: string;
  readonly share: string;
}

/** The Relationship Traits used before the contract terms are known: the kind's default category. */
export interface UnknownTraits {
  readonly countsAsHeadcount: boolean;
  readonly tracksTime: boolean;
}

const END = '9999-12-31' as LocalDate;
const endOf = (row: { readonly to: LocalDate | null }): LocalDate => row.to ?? END;

function valueOn<V>(rows: readonly Dated<V>[], date: LocalDate): V | null {
  return rows.find(row => row.from <= date && date < endOf(row))?.value ?? null;
}

/** The half-open intervals on which the relationship is active. */
function activeIntervals(status: readonly Dated<string>[]): { from: LocalDate; to: LocalDate | null }[] {
  const sorted = [...status].sort((a, b) => LocalDate.compare(a.from, b.from));
  const out: { from: LocalDate; to: LocalDate | null }[] = [];
  for (const row of sorted) {
    if (row.value !== 'active') continue;
    const last = out.at(-1);
    if (last && last.to === row.from) last.to = row.to;
    else out.push({ from: row.from, to: row.to });
  }
  return out;
}

/** The days of `interval` on which any of the rows starts or ends, after its first day. */
function cutsWithin(interval: { from: LocalDate; to: LocalDate | null }, rows: readonly { readonly from: LocalDate; readonly to: LocalDate | null }[]): LocalDate[] {
  const days = new Set<LocalDate>();
  for (const row of rows) {
    for (const day of [row.from, row.to]) {
      if (day !== null && interval.from < day && day < endOf(interval)) days.add(day);
    }
  }
  return [...days].sort();
}

/** `interval` cut at `days`, half-open pieces. */
function piecesOf(interval: { from: LocalDate; to: LocalDate | null }, days: readonly LocalDate[]): { from: LocalDate; to: LocalDate | null }[] {
  const out: { from: LocalDate; to: LocalDate | null }[] = [];
  let from = interval.from;
  for (const day of days) {
    out.push({ from, to: day });
    from = day;
  }
  out.push({ from, to: interval.to });
  return out;
}

const sameCoordinates = (a: SpineCoordinates, b: SpineCoordinates): boolean =>
  a.establishmentId === b.establishmentId
  && a.workLocationId === b.workLocationId
  && a.unitId === b.unitId
  && a.jobId === b.jobId
  && a.functionJobId === b.functionJobId
  && a.positionId === b.positionId
  && a.workerCategory === b.workerCategory
  && a.contractType === b.contractType
  && a.arrangement === b.arrangement
  && a.fullTimeEquivalent === b.fullTimeEquivalent
  && a.countsAsHeadcount === b.countsAsHeadcount
  && a.tracksTime === b.tracksTime;

function coordinatesOn(facts: SpineFacts, date: LocalDate, unknown: UnknownTraits): SpineCoordinates {
  const terms = valueOn(facts.terms, date);
  const setting = valueOn(facts.workSetting, date);
  const assignment = valueOn(facts.assignment, date);
  return {
    establishmentId: setting?.establishmentId ?? null,
    workLocationId: setting?.workLocationId ?? null,
    unitId: assignment?.unitId ?? null,
    jobId: assignment?.jobId ?? null,
    functionJobId: assignment?.functionJobId ?? null,
    positionId: assignment?.positionId ?? null,
    workerCategory: terms?.workerCategory ?? null,
    contractType: terms?.contractType ?? null,
    arrangement: setting?.arrangement ?? null,
    fullTimeEquivalent: terms?.fullTimeEquivalent ?? null,
    countsAsHeadcount: terms ? terms.countsAsHeadcount : unknown.countsAsHeadcount,
    tracksTime: terms ? terms.tracksTime : unknown.tracksTime,
  };
}

/**
 * The spine intervals of one relationship from its believed Timeline rows. Only active days have
 * intervals; consecutive days with the same coordinates are one interval.
 */
export function buildSpine(facts: SpineFacts, unknown: UnknownTraits): SpineInterval[] {
  const timelines = [...facts.terms, ...facts.workSetting, ...facts.assignment];
  const out: SpineInterval[] = [];
  for (const active of activeIntervals(facts.status)) {
    for (const piece of piecesOf(active, cutsWithin(active, timelines))) {
      const coordinates = coordinatesOn(facts, piece.from, unknown);
      const last = out.at(-1);
      if (last && last.to === piece.from && sameCoordinates(last, coordinates)) {
        out[out.length - 1] = { ...last, to: piece.to };
        continue;
      }
      out.push({ from: piece.from, to: piece.to, ...coordinates });
    }
  }
  return out;
}

/** The Cost Allocation's shares on the relationship's active days, one row per Cost Centre and interval. */
export function buildAllocations(facts: SpineFacts): AllocationInterval[] {
  const out: AllocationInterval[] = [];
  for (const active of activeIntervals(facts.status)) {
    for (const row of facts.allocation) {
      const from = LocalDate.max(active.from, row.from);
      const to = active.to === null ? row.to : row.to === null ? active.to : LocalDate.min(active.to, row.to);
      if (to !== null && to <= from) continue;
      for (const share of row.value) out.push({ from, to, costCentreId: share.costCentreId, share: share.share });
    }
  }
  return out.sort((a, b) => LocalDate.compare(a.from, b.from) || a.costCentreId.localeCompare(b.costCentreId));
}

/** What a termination says about how the relationship ended. */
export interface SeparationFacts {
  /** The pack's class for the termination's official motive; `null` when it maps none. */
  readonly packClass: SeparationClass | null;
  /** The offboarding Modality the termination carries. */
  readonly modality: string | null;
  /** Who started the ending. */
  readonly initiator: string | null;
}

/** The class of a Modality, or `null` for a Modality that names none on its own. */
export function separationOfModality(modality: string | null, initiator: string | null): SeparationClass | null {
  switch (modality) {
    case 'resignation':
      return 'voluntary';
    case 'dismissal':
    case 'dismissal_for_cause':
      return 'involuntary';
    case 'mutual_agreement':
      return 'mutual';
    case 'end_of_term':
    case 'engagement_end':
      return 'end_of_term';
    case 'death':
      return 'death';
    case 'early_term_break':
      if (initiator === 'worker') return 'voluntary';
      if (initiator === 'line_manager' || initiator === 'hr' || initiator === 'trial_review') return 'involuntary';
      return null;
    default:
      return null;
  }
}

/** The Separation Class of an exit: the pack's mapping of the official motive, else the Modality, else `unknown`. */
export function separationClassOf(input: SeparationFacts): SeparationClass {
  return input.packClass ?? separationOfModality(input.modality, input.initiator) ?? 'unknown';
}

/** How a relationship's employment ended, if it did: its last day and whether it was an exit. */
export interface Ending {
  readonly lastDay: LocalDate;
  /** A successor continues it (`group_transfer`, `succession`, `conversion`): not an exit. */
  readonly chained: boolean;
  /** The Separation Class of the exit; `null` for a chain. */
  readonly separationClass: SeparationClass | null;
}

/** The ending of a relationship with this last day, given its successors' succession kinds. */
export function endingOf(input: { readonly lastDay: LocalDate | null; readonly successorKinds: readonly (string | null)[]; readonly separationClass: SeparationClass | null }): Ending | null {
  if (input.lastDay === null) return null;
  const chained = input.successorKinds.some(kind => isChainSuccession(kind));
  return { lastDay: input.lastDay, chained, separationClass: chained ? null : input.separationClass ?? 'unknown' };
}

/** The unit tree on a date: each open unit's parent. */
export interface TreeOn {
  readonly on: LocalDate;
  readonly parents: ReadonlyMap<string, string | null>;
}

/** The unit and every unit above it, the root first and the unit itself last; just the unit when the tree does not hold it. */
export function ancestorsOf(parents: ReadonlyMap<string, string | null>, unitId: string): string[] {
  const path = [unitId];
  let parent = parents.get(unitId) ?? null;
  while (parent !== null && !path.includes(parent)) {
    path.unshift(parent);
    parent = parents.get(parent) ?? null;
  }
  return path;
}

/**
 * Each row with the units above its unit, cut where its unit moves in the tree. Rows have inclusive
 * ends here (`to` is the last day); trees are sorted by date, the first one standing for every day
 * before the second.
 */
export function withAncestry<T extends { readonly from: LocalDate; readonly to: LocalDate | null; readonly unitId: string | null }>(rows: readonly T[], trees: readonly TreeOn[]): (T & { readonly units: readonly string[] })[] {
  const sorted = [...trees].sort((a, b) => LocalDate.compare(a.on, b.on));
  const treeAt = (date: LocalDate) => [...sorted].reverse().find(tree => tree.on <= date) ?? sorted[0] ?? null;
  const pathOn = (unitId: string | null, date: LocalDate): string[] => {
    if (unitId === null) return [];
    const tree = treeAt(date);
    return tree ? ancestorsOf(tree.parents, unitId) : [unitId];
  };
  const out: (T & { units: readonly string[] })[] = [];
  for (const row of rows) {
    const cuts = sorted.map(tree => tree.on).filter(day => row.from < day && (row.to === null || day <= row.to));
    let from = row.from;
    let units = pathOn(row.unitId, from);
    for (const day of cuts) {
      const next = pathOn(row.unitId, day);
      if (next.join('/') === units.join('/')) continue;
      out.push({ ...row, from, to: LocalDate.addDays(day, -1), units });
      from = day;
      units = next;
    }
    out.push({ ...row, from, units });
  }
  return out;
}

/** People's facts are final through this day: the previous month end once `graceDays` have passed since it, else the month end before. */
export function closedThroughOn(today: LocalDate, graceDays: number): LocalDate {
  const previousEnd = LocalDate.addDays(LocalDate.startOfMonth(today), -1);
  if (LocalDate.daysBetween(previousEnd, today) > graceDays) return previousEnd;
  return LocalDate.addDays(LocalDate.startOfMonth(previousEnd), -1);
}
