/**
 * The rules of a Blackout Period as pure functions: which absences it is about and what it does to
 * them. No database, no clock.
 *
 * - A Blackout Period applies to an absence when the relationship is not one of its exceptions, the
 *   absence's category or type is one it names (none named: every type) and a period of the
 *   absence overlaps its dates. Whether its scope covers the relationship is the caller's question.
 * - What it does depends on who places the dates: a worker request (asked by the worker, or for
 *   them by a manager) is refused by a `block` and warned by a `warn`; employer programming is only
 *   warned, since a deadline may require it; HR recording reality and a protected type are never
 *   touched (ADR 0034).
 */
import { LocalDate } from '../../../../../kernel/time';

/** Who places the dates. */
export const BLACKOUT_ORIGINS = ['request', 'programming', 'recording'] as const;
export type BlackoutOrigin = (typeof BLACKOUT_ORIGINS)[number];

export interface BlackoutRule {
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly effect: 'warn' | 'block';
  readonly categories: readonly string[];
  readonly typeCodes: readonly string[];
  readonly exceptions: readonly string[];
}

export interface DatedPeriod {
  readonly startsOn: LocalDate;
  /** Last day, inclusive. */
  readonly endsOn: LocalDate;
}

/** The first period of the absence a Blackout Period overlaps, or `null` when it does not apply. */
export function overlapOf(rule: BlackoutRule, absence: { relationshipId: string; category: string; typeCode: string; periods: readonly DatedPeriod[] }): DatedPeriod | null {
  if (rule.exceptions.includes(absence.relationshipId)) return null;
  const typed = rule.categories.length > 0 || rule.typeCodes.length > 0;
  if (typed && !rule.categories.includes(absence.category) && !rule.typeCodes.includes(absence.typeCode)) return null;
  const hit = absence.periods.find(period => LocalDate.compare(rule.startsOn, period.endsOn) <= 0 && LocalDate.compare(period.startsOn, rule.endsOn) <= 0);
  return hit ?? null;
}

/** The first day both a period and a Blackout Period hold: the day its scope is read on. */
export function firstSharedDay(rule: DatedPeriod, period: DatedPeriod): LocalDate {
  return LocalDate.max(rule.startsOn, period.startsOn);
}

/** What the Blackout Periods that apply do, for an origin and a type: `none`, `warn` or `block`. */
export function effectOf(input: { origin: BlackoutOrigin; protected: boolean; effects: readonly ('warn' | 'block')[] }): 'none' | 'warn' | 'block' {
  if (input.protected || input.origin === 'recording' || input.effects.length === 0) return 'none';
  return input.origin === 'request' && input.effects.includes('block') ? 'block' : 'warn';
}
