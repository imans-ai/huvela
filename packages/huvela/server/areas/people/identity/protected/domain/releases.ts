/**
 * Composition Releases (ADR 0161 item 3; ADR 0063), as pure functions: what a period is, which
 * dimensions a purpose takes, the table a release puts to the `disclosure` kernel and what comes
 * back, whether the population changed too little for a new release, and whether a scope differs
 * too little from its parent.
 *
 * - A release counts distinct Persons. Its cells are the total, each protected category, and, with
 *   an open dimension, each of its values and each pair. Every category of the dimension has a
 *   cell: an empty one is hidden and never shown as zero, but it is not protected by hiding others
 *   (the shown cells tell it is empty). `declined` and `not_asked` are categories.
 * - The minimum is five and nothing lowers it (the kernel's floor is three).
 * - Against the nearest stored release of the same series: the same members, or a symmetric
 *   difference of fewer Persons than the minimum, and the stored release stands; otherwise a new
 *   release is decided in which a cell of fewer than twenty Persons whose own members changed by
 *   fewer than the minimum is hidden (`membership_change`, the kernel's option).
 * - A scope under a parent (a Legal Entity under the Organization) is withheld when, in the total
 *   or any category, the parent has between one and the minimum less one Persons more than it.
 */
import {
  type CandidateCell, type HiddenReason, candidateCells, cellKey, decideTable, membershipDifference, minimumOf,
} from '../../../../../kernel/disclosure';
import { LocalDate } from '../../../../../kernel/time';
import { SELF_IDENTIFICATION_OPTIONS, type SelfIdentificationQuestion } from './protected';

/** The minimum of a Composition Release: five distinct Persons (ADR 0161). */
export const RELEASE_MINIMUM = 5;

/** The categories every protected dimension has besides its values. */
export const DECLINED = 'declined';
export const NOT_ASKED = 'not_asked';

/** The open dimensions a protected one may be crossed with (a closed list). */
export const OPEN_DIMENSIONS = ['legal_entity', 'kind'] as const;
export type OpenDimension = (typeof OPEN_DIMENSIONS)[number];

const QUESTIONS = Object.keys(SELF_IDENTIFICATION_OPTIONS) as SelfIdentificationQuestion[];

/** A protected dimension: a Voluntary Self-identification question or a Statutory Declaration field. */
export type ProtectedDimension
  = | { readonly source: 'self_identification'; readonly code: string; readonly question: SelfIdentificationQuestion }
    | { readonly source: 'statutory_declaration'; readonly code: string; readonly field: string };

/** `self_identification.<question>` or `statutory_declaration.<field>`; `null` for anything else. */
export function parseDimension(code: string): ProtectedDimension | null {
  const [source, name, ...rest] = code.split('.');
  if (rest.length > 0 || !name) return null;
  if (source === 'self_identification') {
    const question = QUESTIONS.find(item => item === name);
    return question ? { source, code, question } : null;
  }
  // Preserve the pack's exact field code (for example BR's `racaCor`).
  if (source === 'statutory_declaration' && /^[a-z][a-zA-Z0-9_]*$/.test(name)) return { source, code, field: name };
  return null;
}

/** A closed period: its code and its first and last days. */
export interface ReleasePeriod {
  readonly code: string;
  readonly from: LocalDate;
  readonly until: LocalDate;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `2026-Q3`: the quarter from 1 July to 30 September 2026; `null` when not a quarter. */
export function quarterPeriod(code: string): ReleasePeriod | null {
  const match = /^(\d{4})-Q([1-4])$/.exec(code);
  if (!match) return null;
  const year = Number(match[1]);
  const quarter = Number(match[2]);
  const from = LocalDate.parse(`${year}-${pad(quarter * 3 - 2)}-01`);
  const until = LocalDate.addDays(LocalDate.addMonths(from, 3), -1);
  return { code, from, until };
}

/** `2025`: the year from 1 January to 31 December (the calendar year until a fiscal year is a setting). */
export function yearPeriod(code: string): ReleasePeriod | null {
  if (!/^\d{4}$/.test(code)) return null;
  return { code, from: LocalDate.parse(`${code}-01-01`), until: LocalDate.parse(`${code}-12-31`) };
}

/** A period is closed once its last day is before today. */
export const periodClosed = (period: ReleasePeriod, today: LocalDate): boolean => LocalDate.isBefore(period.until, today);

/** The categories of a dimension: its values, then `declined` and `not_asked`. */
export function categoriesOf(dimension: ProtectedDimension, statutoryCodes: readonly string[] = []): string[] {
  const values = dimension.source === 'self_identification' ? SELF_IDENTIFICATION_OPTIONS[dimension.question] : statutoryCodes;
  return [...new Set([...values, DECLINED, NOT_ASKED])];
}

/** One counted Person: the category it falls in and its value of the open dimension. */
export interface ReleaseMember {
  readonly personId: string;
  readonly category: string;
  readonly by: string | null;
}

export interface ReleaseCell {
  readonly category: string | null;
  readonly by: string | null;
  readonly decision: 'shown' | 'hidden';
  readonly reason: HiddenReason | null;
  /** Only when shown: a hidden cell is never a number, not even zero. */
  readonly count: number | null;
}

export interface ReleaseDecision {
  readonly outcome: 'released' | 'insufficient';
  /** The `disclosure` rule that decided it (`disclosure.joint.v1`). */
  readonly algorithm: string;
  readonly minimum: number;
  readonly cells: readonly ReleaseCell[];
}

const CATEGORY = 'category';
const BY = 'by';

function groupOf(member: ReleaseMember, crossed: boolean): Record<string, string | null> {
  return crossed ? { [CATEGORY]: member.category, [BY]: member.by } : { [CATEGORY]: member.category };
}

const fits = (group: Readonly<Record<string, string | null>>, fixed: Readonly<Record<string, string | null>>) => Object.entries(fixed).every(([code, value]) => (group[code] ?? null) === value);

/**
 * The cells of a release over `members`, decided by the `disclosure` kernel. `previous` are the
 * members of the nearest stored release with their categories as known now: a cell whose own
 * members changed by fewer than the minimum is then hidden.
 */
export function decideRelease(input: {
  readonly members: readonly ReleaseMember[];
  readonly categories: readonly string[];
  /** Whether the release crosses the protected dimension with an open one. */
  readonly crossed: boolean;
  readonly previous?: readonly ReleaseMember[] | null;
}): ReleaseDecision {
  const minimum = minimumOf({ family: RELEASE_MINIMUM });
  const views = input.crossed
    ? [{ key: CATEGORY, groupBy: [CATEGORY] }, { key: BY, groupBy: [BY] }, { key: 'cross', groupBy: [CATEGORY, BY] }]
    : [{ key: CATEGORY, groupBy: [CATEGORY] }];
  const rows = input.members.map(member => ({ id: member.personId, group: groupOf(member, input.crossed) }));
  const cells: CandidateCell[] = candidateCells({ views, rows });
  const known = new Set(cells.map(cell => cell.key));
  const byValues = input.crossed ? [...new Set(input.members.map(member => member.by))] : [];
  const add = (fixed: Record<string, string | null>) => {
    const key = cellKey(fixed);
    if (known.has(key)) return;
    known.add(key);
    // Nobody is in it: hidden, never shown as zero, and not a hidden member of any sum (a reader of
    // the shown cells could tell it is empty anyway).
    cells.push({ key, fixed, members: [], admitted: 0 });
  };
  for (const category of input.categories) {
    add({ [CATEGORY]: category });
    for (const value of byValues) add({ [CATEGORY]: category, [BY]: value });
  }
  const before = input.previous;
  const previous = before
    ? Object.fromEntries(cells.map(cell => [cell.key, before.filter(member => fits(groupOf(member, input.crossed), cell.fixed)).map(member => member.personId)]))
    : null;
  const result = decideTable({
    minimum: { family: RELEASE_MINIMUM },
    dimensions: input.crossed ? [{ code: CATEGORY }, { code: BY }] : [{ code: CATEGORY }],
    cells,
    ...(previous ? { membershipChange: { previous } } : {}),
  });
  const order = (value: string | null, list: readonly (string | null)[]) => (value === null ? -1 : list.indexOf(value));
  const out = cells.map((cell): ReleaseCell => {
    const decision = result.cells[cell.key]!;
    const shown = decision.decision === 'shown';
    return {
      category: cell.fixed[CATEGORY] ?? null,
      by: cell.fixed[BY] ?? null,
      decision: shown ? 'shown' : 'hidden',
      reason: decision.decision === 'hidden' ? decision.reason : null,
      count: shown && typeof cell.members !== 'number' ? cell.members.length : null,
    };
  });
  const categoryOrder = [...input.categories, ...new Set(input.members.map(member => member.category))];
  const byOrder = [...byValues].sort((a, b) => String(a).localeCompare(String(b)));
  out.sort((a, b) => order(a.category, categoryOrder) - order(b.category, categoryOrder) || order(a.by, byOrder) - order(b.by, byOrder));
  return { outcome: result.outcome, algorithm: result.algorithm, minimum, cells: out };
}

/**
 * Whether a new release must not be made because an earlier one stands: `unchanged` (the same
 * Persons), `small_change` (between one and the minimum less one Persons in or out), or `null`.
 */
export function standingReason(previous: readonly string[], current: readonly string[], minimum = RELEASE_MINIMUM): 'unchanged' | 'small_change' | null {
  const difference = membershipDifference(previous, current);
  if (difference === 0) return 'unchanged';
  return difference < minimum ? 'small_change' : null;
}

/**
 * Whether a scope must be withheld because its parent has between one and the minimum less one
 * Persons more than it in the total or in some category: the residual would give those few by
 * subtraction.
 */
export function differsTooLittleFromParent(scope: readonly ReleaseMember[], parent: readonly ReleaseMember[], minimum = RELEASE_MINIMUM): boolean {
  const counts = (members: readonly ReleaseMember[]) => {
    const map = new Map<string, number>([['', members.length]]);
    for (const member of members) map.set(`c:${member.category}`, (map.get(`c:${member.category}`) ?? 0) + 1);
    return map;
  };
  const own = counts(scope);
  for (const [key, count] of counts(parent)) {
    const difference = count - (own.get(key) ?? 0);
    if (difference > 0 && difference < minimum) return true;
  }
  return false;
}
