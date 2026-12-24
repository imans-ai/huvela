/**
 * `contractualSchedule(ctx, { relationshipId, date })`: the working time a relationship is
 * contracted for on a date, for payroll and obligations (the working-time fields of an admission or
 * a contract-change notice). It is the Arrangement's schedule version as written, day by day in
 * local wall time, with the contracted weekly hours from contract terms beside it; no roster,
 * holiday or absence is applied (that is the Expected Day). Pack-neutral: the filing area maps it
 * to its own codes.
 *
 * Like the Expected Day, a read for other areas' entry points, which decide access for their own
 * subject; it does not go through the access kernel.
 */
import { and, eq } from 'drizzle-orm';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate, LocalTime } from '../../../kernel/time';
import { findScheduleVersion, templateContents } from './catalogue';
import { contractViewOf } from './checks';
import type { ControlMode } from './domain/expected';
import { type ScheduleKind, type WorkSegment, templateSeconds, weeklySeconds } from './domain/schedules';
import { arrangement } from './expected';
import { worktimeCrew, worktimeSchedule } from './schema';

/** One day of the contracted cycle: rest, or the shift's wall times and contractual seconds. */
export interface ContractualDay {
  /** 0 is the cycle's first day (Monday for a weekly cycle). */
  readonly index: number;
  readonly rest: boolean;
  /** First start and last end of work, local wall time; `endsNextDay` when the shift crosses midnight. */
  readonly start: LocalTime | null;
  readonly end: LocalTime | null;
  readonly endsNextDay: boolean;
  /** Unpaid breaks, in seconds. */
  readonly breakSeconds: number;
  readonly contractualSeconds: number;
}

export type ContractualSchedule
  = | {
    readonly state: 'known';
    readonly relationshipId: Id;
    readonly date: LocalDate;
    readonly scheduleId: Id;
    readonly scheduleVersionId: Id;
    readonly scheduleName: string;
    readonly scheduleKind: ScheduleKind;
    readonly controlMode: ControlMode;
    /** The cycle's day 0: the Crew's anchor or the Arrangement's own; `null` for a schedule without a cycle. */
    readonly anchorDate: LocalDate | null;
    readonly cycleLength: number | null;
    readonly days: readonly ContractualDay[];
    /** Flexible: the target per weekday, Monday first, in seconds. */
    readonly flexibleTargets: readonly number[] | null;
    /** The schedule's average seconds per week; `null` for rostered and as-worked schedules. */
    readonly scheduleWeeklySeconds: number | null;
    /** Contracted weekly hours from contract terms, in seconds; `null` when the terms state none. */
    readonly contractedWeeklySeconds: number | null;
  }
  | { readonly state: 'unknown'; readonly relationshipId: Id; readonly date: LocalDate; readonly reason: 'no_arrangement' | 'schedule_missing' };

/** The relationship's contracted working time on the date. */
export const contractualSchedule = defineQuery('worktime.contractualSchedule', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<ContractualSchedule> => {
  const found = await arrangement(ctx, input);
  if (!found || found.scheduleVersionId === null) return { state: 'unknown', relationshipId: input.relationshipId, date: input.date, reason: 'no_arrangement' };
  const version = await findScheduleVersion(ctx, { versionId: found.scheduleVersionId });
  if (!version) return { state: 'unknown', relationshipId: input.relationshipId, date: input.date, reason: 'schedule_missing' };
  const [schedule] = await ctx.tx.select({ name: worktimeSchedule.name }).from(worktimeSchedule)
    .where(and(eq(worktimeSchedule.organizationId, ctx.organization.id), eq(worktimeSchedule.id, version.scheduleId)));
  const templates = await templateContents(ctx, version.content);
  let anchorDate = found.anchorDate;
  if (found.crewId) {
    const [crew] = await ctx.tx.select({ anchorDate: worktimeCrew.anchorDate }).from(worktimeCrew)
      .where(and(eq(worktimeCrew.organizationId, ctx.organization.id), eq(worktimeCrew.id, found.crewId)));
    anchorDate = crew?.anchorDate ?? anchorDate;
  }
  const content = version.content;
  const days: ContractualDay[] = content.kind !== 'pattern'
    ? []
    : content.cycle.map((entry, index) => {
        const template = entry === null ? undefined : templates.get(entry);
        if (!template) return { index, rest: true, start: null, end: null, endsNextDay: false, breakSeconds: 0, contractualSeconds: 0 };
        const works = template.segments.filter((segment): segment is WorkSegment => segment.kind === 'work');
        const first = works[0];
        const last = works.at(-1);
        const breakSeconds = template.segments.reduce((sum, segment) => (segment.kind === 'break' && !segment.paid ? sum + segment.durationSeconds : sum), 0);
        return {
          index,
          rest: false,
          start: first?.from.time ?? null,
          end: last?.to.time ?? null,
          endsNextDay: (last?.to.day ?? 0) === 1,
          breakSeconds,
          contractualSeconds: templateSeconds(template),
        };
      });
  const contract = await contractViewOf(ctx, { relationshipId: input.relationshipId, date: input.date, kind: '' });
  return {
    state: 'known',
    relationshipId: input.relationshipId,
    date: input.date,
    scheduleId: version.scheduleId,
    scheduleVersionId: version.versionId,
    scheduleName: schedule?.name ?? '',
    scheduleKind: content.kind,
    controlMode: found.controlMode,
    anchorDate: content.kind === 'pattern' ? anchorDate : null,
    cycleLength: content.kind === 'pattern' ? content.cycle.length : null,
    days,
    flexibleTargets: content.kind === 'flexible' ? [...content.targets] : null,
    scheduleWeeklySeconds: weeklySeconds(content, templates),
    contractedWeeklySeconds: contract.weeklySeconds,
  };
});
