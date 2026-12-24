/**
 * The Opening State of an imported Employment Relationship (ADR 0018 item 2). Pure.
 *
 * - The status Timeline starts on the real admission date: `active` from it and, for a relationship
 *   that already ended, `ended` from the day after its last day.
 * - Every other fact group gets one row, valid from the run's cutover date, or from a per-fact
 *   "since" date the customer vouches for (never before the admission). A relationship admitted
 *   after the cutover date has its facts from its admission. Before that row the group reads
 *   `unknown`: nothing is back-dated to the admission.
 * - A relationship that ended before the cutover date keeps only what rehire detection and
 *   retention need, its contract terms and its last unit and Job, from its last day (or the "since"
 *   date given for them).
 * - No Movement is planned: the plan names no Movement type at all.
 */
import { LocalDate } from '../../../../kernel/time';

/** The fact groups an import writes besides the status, in the order they are written. */
export const OPENING_GROUPS = ['contract_terms', 'work_setting', 'assignment', 'cost_allocation'] as const;
export type OpeningGroup = (typeof OPENING_GROUPS)[number];

/** The groups kept for a relationship that ended before the cutover date. */
export const ENDED_GROUPS: readonly OpeningGroup[] = ['contract_terms', 'assignment'];

export interface OpeningInput {
  readonly admission: LocalDate;
  /** The last day worked (inclusive), for a relationship that ended. */
  readonly lastDay: LocalDate | null;
  readonly cutover: LocalDate;
  /** The groups the row gives values for. */
  readonly groups: readonly OpeningGroup[];
  /** Per-group "since" dates the customer vouches for. */
  readonly since?: Readonly<Partial<Record<OpeningGroup, LocalDate | null>>>;
}

export interface StatusRow {
  readonly from: LocalDate;
  readonly status: 'active' | 'ended';
}

/** What the Opening State writes: the status rows and the day each group's row starts. */
export interface OpeningPlan {
  readonly status: readonly StatusRow[];
  readonly facts: readonly { readonly group: OpeningGroup; readonly from: LocalDate }[];
  /** Groups the row gave that an ended relationship does not keep. */
  readonly dropped: readonly OpeningGroup[];
}

/** Why an Opening State cannot be written. */
export type OpeningProblem
  = | { readonly problem: 'last_day_before_admission' }
    | { readonly problem: 'since_before_admission'; readonly group: OpeningGroup }
    | { readonly problem: 'since_after_cutover'; readonly group: OpeningGroup }
    | { readonly problem: 'since_after_last_day'; readonly group: OpeningGroup };

const later = (a: LocalDate, b: LocalDate): LocalDate => (LocalDate.compare(a, b) >= 0 ? a : b);

/** Whether the relationship ended before the cutover date (its facts are then kept from its last day). */
export const endedBeforeCutover = (input: Pick<OpeningInput, 'lastDay' | 'cutover'>): boolean =>
  input.lastDay !== null && LocalDate.compare(input.lastDay, input.cutover) < 0;

/** The Opening State of one relationship, or the problem that refuses the row. */
export function openingPlan(input: OpeningInput): OpeningPlan | OpeningProblem {
  if (input.lastDay !== null && LocalDate.compare(input.lastDay, input.admission) < 0) return { problem: 'last_day_before_admission' };
  const ended = endedBeforeCutover(input);
  const status: StatusRow[] = [{ from: input.admission, status: 'active' }];
  if (input.lastDay !== null) status.push({ from: LocalDate.addDays(input.lastDay, 1), status: 'ended' });

  const kept = input.groups.filter(group => !ended || ENDED_GROUPS.includes(group));
  const dropped = input.groups.filter(group => !kept.includes(group));
  const facts: { group: OpeningGroup; from: LocalDate }[] = [];
  for (const group of OPENING_GROUPS) {
    if (!kept.includes(group)) continue;
    const since = input.since?.[group] ?? null;
    if (since !== null) {
      if (LocalDate.compare(since, input.admission) < 0) return { problem: 'since_before_admission', group };
      if (LocalDate.compare(since, input.cutover) > 0) return { problem: 'since_after_cutover', group };
      if (input.lastDay !== null && LocalDate.compare(since, input.lastDay) > 0) return { problem: 'since_after_last_day', group };
    }
    const from = since ?? (ended ? input.lastDay! : later(input.admission, input.cutover));
    facts.push({ group, from });
  }
  return { status, facts, dropped };
}

export const isOpeningProblem = (value: OpeningPlan | OpeningProblem): value is OpeningProblem => 'problem' in value;

/**
 * Whether an ended relationship is already past retention on a date: its personnel record could
 * have been disposed of `months` after the day after its last day. `null` months (the pack lists no
 * minimum) never makes a row past retention.
 */
export function pastRetention(input: { lastDay: LocalDate | null; months: number | null; today: LocalDate }): boolean {
  if (input.lastDay === null || input.months === null) return false;
  const due = LocalDate.addMonths(LocalDate.addDays(input.lastDay, 1), input.months);
  return LocalDate.compare(due, input.today) <= 0;
}

/**
 * The cost allocation as a file writes it: `CC-01` (the whole cost), or `CC-01:0.6; CC-02:0.4`.
 * Shares are exact decimals as text; the owner checks they add up to 1.
 */
export function parseAllocation(text: string): { readonly shares: readonly { readonly code: string; readonly share: string }[] } | { readonly problem: 'allocation_format' } {
  const parts = text.split(/[;|]/).map(part => part.trim()).filter(part => part.length > 0);
  if (parts.length === 0) return { problem: 'allocation_format' };
  if (parts.length === 1 && !parts[0]!.includes(':')) return { shares: [{ code: parts[0]!, share: '1' }] };
  const shares: { code: string; share: string }[] = [];
  for (const part of parts) {
    const [code, share] = part.split(':').map(piece => piece.trim());
    const normalised = (share ?? '').replace(',', '.');
    if (!code || !/^(?:0(?:\.\d{1,4})?|1(?:\.0{1,4})?)$/.test(normalised)) return { problem: 'allocation_format' };
    shares.push({ code, share: normalised });
  }
  return { shares };
}
