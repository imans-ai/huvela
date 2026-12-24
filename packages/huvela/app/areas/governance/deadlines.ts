/**
 * Where a legal deadline stands, for the countdown badges of the governance pages. Pure: no Nuxt or
 * Vue runtime import. The server decides a request's standing on the same rule
 * (`server/areas/governance/domain/requests.ts`); this copy counts the days a badge shows.
 *
 * Dates are local dates (`2026-11-14`). "Today" is the UTC date, the one the server decides
 * standings on for the whole Organization (`governanceToday`), so a badge and the standing beside
 * it never disagree in the evening of a viewer west of Greenwich.
 */
import type { DutyStanding, IncidentRow } from './types';

/** A deadline is "due soon" this many days before it falls (inclusive), as on the server. */
export const DUE_SOON_DAYS = 3;

export const DEADLINE_STATES = ['on_time', 'due_soon', 'overdue'] as const;
export type DeadlineState = (typeof DEADLINE_STATES)[number];

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function dayNumber(date: string): number {
  const match = LOCAL_DATE.exec(date);
  if (!match) throw new RangeError(`Not a local date: ${date}`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000;
}

/** Whole days from `today` until `dueOn`: `0` on the day itself, negative once past. */
export function daysUntil(dueOn: string, today: string): number {
  return dayNumber(dueOn) - dayNumber(today);
}

/** Where a deadline stands on `today`: past it, within `DUE_SOON_DAYS` of it (the day itself included), or inside it. */
export function deadlineState(dueOn: string, today: string): DeadlineState {
  const left = daysUntil(dueOn, today);
  if (left < 0) return 'overdue';
  return left <= DUE_SOON_DAYS ? 'due_soon' : 'on_time';
}

/** The UTC date of `now`: the "today" deadlines are counted from. */
export function deadlineToday(now: Date): string {
  return now.toISOString().slice(0, 10);
}

const PENDING: ReadonlySet<DutyStanding> = new Set(['due', 'overdue', 'awaiting_assessment']);

/** The communication an incident still owes that falls due first, or `null` when it owes none with a deadline. */
export function nearestDuty(incident: Pick<IncidentRow, 'state' | 'duties'>): IncidentRow['duties'][number] | null {
  if (incident.state === 'closed') return null;
  let nearest: IncidentRow['duties'][number] | null = null;
  for (const duty of incident.duties) {
    if (!PENDING.has(duty.standing) || duty.dueOn === null) continue;
    if (nearest === null || (nearest.dueOn !== null && duty.dueOn < nearest.dueOn)) nearest = duty;
  }
  return nearest;
}
