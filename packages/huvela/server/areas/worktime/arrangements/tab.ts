/**
 * The Person Record's "Time" tab: for each of the Person's relationships, the Working-time
 * Arrangement in force with its history, this week's Expected Days, and what the Country Pack says
 * about the Arrangement in force (its warnings, which cannot travel with the Movement). The current
 * sheet and the bank position are added by the `closing` and `bank` groups.
 *
 * Read through the access kernel with `huvela.time.view` (class `employment`): HR through a Grant,
 * the line manager through the reporting line, the Person about themselves.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import type { TimelineEntry } from '../../../kernel/timeline';
import { relationshipsOf } from '../../people';
import { readAboutRelationships } from './access';
import { contractViewOf } from './checks';
import type { ControlMode, ExpectedDay } from './domain/expected';
import type { ScheduleKind } from './domain/schedules';
import { loadExpectedDays } from './expected';
import { packFindings } from './fact-group';
import { worktimeToday } from './kinds';
import { worktimeCrew, worktimeSchedule, worktimeScheduleVersion } from './schema';
import { arrangementTimeline } from './timelines';

/** The record tab's id, the same on the client. */
export const TIME_TAB = 'worktime-arrangements.time';

export interface ArrangementEntry {
  readonly rowId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly scheduleId: Id | null;
  readonly scheduleName: string | null;
  /** Set for the standard schedule, whose name the screen takes from copy. */
  readonly scheduleBuiltin: string | null;
  readonly scheduleKind: ScheduleKind | null;
  readonly scheduleNumber: number | null;
  readonly weeklySeconds: number | null;
  readonly crewName: string | null;
  readonly anchorDate: LocalDate | null;
  readonly controlMode: ControlMode;
  readonly controlBasisReason: string | null;
  readonly hasControlBasis: boolean;
  readonly hasRegimeBasis: boolean;
  readonly timeZone: string | null;
  readonly movementId: Id | null;
}

export interface TimeTabWarning {
  readonly code: string;
  readonly severity: 'block' | 'warn' | 'info';
  readonly params: Readonly<Record<string, string | number>>;
}

export interface TimeTabRelationship {
  readonly relationshipId: Id;
  readonly registrationNumber: string | null;
  readonly current: ArrangementEntry | null;
  readonly history: readonly ArrangementEntry[];
  readonly week: readonly ExpectedDay[];
  readonly warnings: readonly TimeTabWarning[];
}

export interface TimeTabView {
  readonly personId: Id;
  readonly today: LocalDate;
  readonly relationships: readonly TimeTabRelationship[];
}

type TabContent = Omit<TimeTabRelationship, 'relationshipId' | 'registrationNumber'>;
type StoredArrangement = Awaited<ReturnType<typeof arrangementTimeline.history>>['rows'][number]['value'];

/** The schedule versions the rows pin, with their schedule's name and kind. */
async function versionsOf(ctx: OperationContext, ids: readonly Id[]) {
  if (ids.length === 0) return new Map<Id, { number: number; weeklySeconds: number | null; scheduleId: Id; name: string; builtin: string | null; kind: ScheduleKind }>();
  const rows = await ctx.tx.select({
    id: worktimeScheduleVersion.id,
    number: worktimeScheduleVersion.number,
    weeklySeconds: worktimeScheduleVersion.weeklySeconds,
    scheduleId: worktimeSchedule.id,
    name: worktimeSchedule.name,
    builtin: worktimeSchedule.builtin,
    kind: worktimeSchedule.kind,
  })
    .from(worktimeScheduleVersion)
    .innerJoin(worktimeSchedule, and(eq(worktimeSchedule.organizationId, worktimeScheduleVersion.organizationId), eq(worktimeSchedule.id, worktimeScheduleVersion.scheduleId)))
    .where(and(eq(worktimeScheduleVersion.organizationId, ctx.organization.id), inArray(worktimeScheduleVersion.id, [...ids])));
  return new Map(rows.map(row => [row.id, row]));
}

/** The Person's relationships with their Arrangement history, as the tab shows them. */
export const timeTab = defineQuery('worktime.timeTab', async (ctx, input: { personId: Id; date?: LocalDate }): Promise<TimeTabView> => {
  const today = input.date ?? worktimeToday(ctx);
  const relationships = (await relationshipsOf(ctx, { personId: input.personId }))
    .filter(item => item.recordState !== 'draft' && item.recordState !== 'cancelled');
  const weekStart = LocalDate.addDays(today, 1 - LocalDate.dayOfWeek(today));
  const weekEnd = LocalDate.addDays(weekStart, 6);

  const read = await readAboutRelationships<{ content: TabContent }>(ctx, {
    capability: 'huvela.time.view',
    subjects: relationships.map(item => ({ id: item.id, personId: input.personId, legalEntityId: item.legalEntityId })),
    fields: { content: ['employment'] },
    async load(ids) {
      const out = new Map<Id, { content: TabContent }>();
      const histories = new Map<Id, readonly TimelineEntry<StoredArrangement>[]>();
      for (const id of ids) histories.set(id, (await arrangementTimeline.history(ctx, { subjectId: id })).rows);
      const all = [...histories.values()].flat();
      const versions = await versionsOf(ctx, [...new Set(all.map(row => row.value.scheduleVersionId))]);
      const crewIds = [...new Set(all.map(row => row.value.crewId).filter((id): id is Id => id !== null))];
      const crews = crewIds.length === 0
        ? new Map<Id, string>()
        : new Map((await ctx.tx.select({ id: worktimeCrew.id, name: worktimeCrew.name }).from(worktimeCrew)
            .where(and(eq(worktimeCrew.organizationId, ctx.organization.id), inArray(worktimeCrew.id, crewIds)))).map(row => [row.id, row.name]));
      const expected = await loadExpectedDays(ctx, { relationshipIds: ids, from: weekStart, to: weekEnd });

      for (const id of ids) {
        const rows = histories.get(id) ?? [];
        const entries: ArrangementEntry[] = rows.map((row) => {
          const version = versions.get(row.value.scheduleVersionId);
          return {
            rowId: row.id,
            from: row.from,
            to: row.to,
            scheduleId: version?.scheduleId ?? null,
            scheduleName: version?.name ?? null,
            scheduleBuiltin: version?.builtin ?? null,
            scheduleKind: version?.kind ?? null,
            scheduleNumber: version?.number ?? null,
            weeklySeconds: version?.weeklySeconds ?? null,
            crewName: row.value.crewId ? crews.get(row.value.crewId) ?? null : null,
            anchorDate: row.value.anchorDate,
            controlMode: row.value.controlMode,
            controlBasisReason: row.value.controlBasis?.reasonCode ?? null,
            hasControlBasis: Boolean(row.value.controlBasis),
            hasRegimeBasis: Boolean(row.value.regimeBasis),
            timeZone: row.value.timeZone,
            movementId: row.origin?.movementId ?? null,
          };
        });
        const currentRow = rows.find(row => !LocalDate.isAfter(row.from, today) && (row.to === null || LocalDate.isBefore(today, row.to))) ?? null;
        const relationship = relationships.find(item => item.id === id);
        const warnings: TimeTabWarning[] = [];
        if (currentRow && relationship) {
          const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
          const contract = await contractViewOf(ctx, { relationshipId: id, date: today, kind: relationship.kind });
          const findings = await packFindings(ctx, {
            country: entity.country,
            date: today,
            value: { controlMode: currentRow.value.controlMode, controlBasis: currentRow.value.controlBasis ?? null, regimeBasis: currentRow.value.regimeBasis ?? null },
            scheduleVersionId: currentRow.value.scheduleVersionId,
            contract,
            relationshipId: id,
          });
          for (const finding of findings) warnings.push({ code: finding.code, severity: finding.severity, params: finding.params ?? {} });
        }
        out.set(id, {
          content: {
            current: entries.find(entry => entry.rowId === currentRow?.id) ?? null,
            history: [...entries].reverse(),
            week: [...(expected.days.get(id)?.values() ?? [])],
            warnings,
          },
        });
      }
      return out;
    },
  });

  return {
    personId: input.personId,
    today,
    relationships: relationships.flatMap((item) => {
      const found = read.get(item.id);
      if (!found?.content) return [];
      return [{ relationshipId: item.id, registrationNumber: item.registrationNumber, ...found.content }];
    }),
  };
});
