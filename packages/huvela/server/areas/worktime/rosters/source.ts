/**
 * What published rosters give the rest of the area: the Planned Shifts of the versions in force as
 * the top layer of the Expected Day (the `arrangements` group's Planned Shift source), and the
 * warning `late_roster_change` on each day a publication changed inside the notice window (a
 * finding the `results` group adds to the Day Result, which a manager may acknowledge). Registered
 * from the group's composition file.
 */
import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import type { PlannedShift } from '../arrangements/domain/expected';
import type { PlannedShiftSource } from '../arrangements/ports';
import type { Finding } from '../results/domain/types';
import type { FindingContributor } from '../results/ports';
import { worktimePlannedShift, worktimeRoster, worktimeRosterVersion } from './schema';

/** The Planned Shifts in force for relationships over a range, from each roster's current version. */
export async function plannedInForce(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }) {
  if (input.relationshipIds.length === 0) return [];
  return ctx.tx.select({
    id: worktimePlannedShift.id,
    rosterId: worktimePlannedShift.rosterId,
    rosterVersionId: worktimePlannedShift.rosterVersionId,
    relationshipId: worktimePlannedShift.relationshipId,
    personId: worktimePlannedShift.personId,
    legalEntityId: worktimePlannedShift.legalEntityId,
    date: worktimePlannedShift.date,
    kind: worktimePlannedShift.kind,
    templateVersionId: worktimePlannedShift.templateVersionId,
    content: worktimePlannedShift.content,
    label: worktimePlannedShift.label,
  }).from(worktimePlannedShift)
    .innerJoin(worktimeRoster, and(
      eq(worktimeRoster.organizationId, worktimePlannedShift.organizationId),
      eq(worktimeRoster.id, worktimePlannedShift.rosterId),
      eq(worktimeRoster.currentVersionId, worktimePlannedShift.rosterVersionId),
    ))
    .where(and(
      eq(worktimePlannedShift.organizationId, ctx.organization.id),
      inArray(worktimePlannedShift.relationshipId, [...new Set(input.relationshipIds)]),
      gte(worktimePlannedShift.date, input.from),
      lte(worktimePlannedShift.date, input.to),
    ));
}

export const plannedShiftSource: PlannedShiftSource = {
  id: 'worktime.rosters',
  async planned(ctx, input) {
    const out = new Map<Id, Map<LocalDate, PlannedShift>>();
    for (const row of await plannedInForce(ctx, input)) {
      const byDate = out.get(row.relationshipId) ?? new Map<LocalDate, PlannedShift>();
      byDate.set(row.date, {
        rosterVersionId: row.rosterVersionId,
        kind: row.kind,
        templateVersionId: row.templateVersionId,
        template: row.kind === 'rest' ? null : row.content ?? null,
        label: row.label,
      });
      out.set(row.relationshipId, byDate);
    }
    return out;
  },
};

/** `late_roster_change` on each day a publication changed inside the notice window. */
export const lateChangeContributor: FindingContributor = {
  id: 'worktime.rosters.lateChange',
  async findings(ctx, input) {
    if (input.relationshipIds.length === 0) return [];
    const wanted = new Set(input.relationshipIds);
    const versions = await ctx.tx.select({ id: worktimeRosterVersion.id, changes: worktimeRosterVersion.changes }).from(worktimeRosterVersion).where(and(
      eq(worktimeRosterVersion.organizationId, ctx.organization.id),
      lte(worktimeRosterVersion.dateFrom, input.to),
      gte(worktimeRosterVersion.dateTo, input.from),
    ));
    const out: { relationshipId: Id; date: LocalDate; finding: Finding }[] = [];
    for (const version of versions) {
      for (const change of version.changes) {
        if (!change.late || !wanted.has(change.relationshipId)) continue;
        if (LocalDate.compare(change.date, input.from) < 0 || LocalDate.compare(change.date, input.to) > 0) continue;
        out.push({
          relationshipId: change.relationshipId,
          date: change.date,
          finding: {
            kind: 'late_roster_change',
            severity: 'warning',
            anchor: `roster:${version.id}`,
            fingerprint: `${version.id}:${change.change}`,
            params: { change: change.change },
            pack: false,
          },
        });
      }
    }
    return out;
  },
};
