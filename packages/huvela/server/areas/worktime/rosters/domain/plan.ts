/**
 * A publication against the version before: which relationship's dates were added, changed or
 * removed, and which of those fall inside the notice window and so raise `late_roster_change`.
 * Pure.
 *
 * Only a change to a version already published is late: a first publication tells workers their
 * plan for the first time, and the publish screen shows how soon it starts.
 */
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { ShiftTemplateContent } from '../../arrangements/domain/schedules';
import type { PlannedKind } from './checks';

/** A Planned Shift as a version holds it. */
export interface PlanEntry {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly kind: PlannedKind;
  readonly templateVersionId: Id | null;
  readonly content: ShiftTemplateContent | null;
  readonly label: string | null;
}

export interface PlanChange {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly change: 'added' | 'changed' | 'removed';
  readonly late: boolean;
}

/** JSON with sorted keys, so that two contents read back from jsonb compare equal. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

const keyOf = (entry: { relationshipId: Id; date: LocalDate }) => `${entry.relationshipId}:${entry.date}`;

/** Whether two entries plan the same thing (kind, template version, segments and label). */
export function sameEntry(a: PlanEntry, b: PlanEntry): boolean {
  return a.kind === b.kind && a.templateVersionId === b.templateVersionId && a.label === b.label && canonical(a.content) === canonical(b.content);
}

/**
 * The changes from `previous` (`null` before the first publication) to `next`, ordered by
 * relationship and date. `noticeDays(relationshipId)` is the resolved `worktime.roster_notice_days`;
 * a change dated before `today` plus that many days is late.
 */
export function diffPlans(previous: readonly PlanEntry[] | null, next: readonly PlanEntry[], today: LocalDate, noticeDays: (relationshipId: Id) => number): PlanChange[] {
  const before = new Map((previous ?? []).map(entry => [keyOf(entry), entry]));
  const after = new Map(next.map(entry => [keyOf(entry), entry]));
  const out: PlanChange[] = [];
  const late = (relationshipId: Id, date: LocalDate) =>
    previous !== null && LocalDate.compare(date, LocalDate.addDays(today, noticeDays(relationshipId))) < 0;
  for (const [key, entry] of after) {
    const old = before.get(key);
    if (!old) out.push({ relationshipId: entry.relationshipId, date: entry.date, change: 'added', late: late(entry.relationshipId, entry.date) });
    else if (!sameEntry(old, entry)) out.push({ relationshipId: entry.relationshipId, date: entry.date, change: 'changed', late: late(entry.relationshipId, entry.date) });
  }
  for (const [key, entry] of before) {
    if (!after.has(key)) out.push({ relationshipId: entry.relationshipId, date: entry.date, change: 'removed', late: late(entry.relationshipId, entry.date) });
  }
  return out.sort((a, b) => a.relationshipId.localeCompare(b.relationshipId) || LocalDate.compare(a.date, b.date));
}
