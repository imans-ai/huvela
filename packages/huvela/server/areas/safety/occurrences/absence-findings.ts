import { and, eq, isNull, ne } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { rule, tenant } from '../exposure/store';
import { OCCURRENCES, occurrenceKind } from './records';
import { accidentReportKind } from './reports';
import { safetyAccidentFinding as findings, safetyAccidentReport as reports, safetyOccurrence as occurrences } from './schema';

export async function syncAccidentAbsenceFinding(ctx: CommandContext, input: { absenceId: Id; relationshipId: Id; legalEntityId: Id; accident: boolean; recognised: boolean; occurrenceRef: { kind: 'occurrence' | 'accident_report'; id: Id } | null }) {
  if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId || !ctx.actor.principalId.startsWith('job:')) rule('accident_finding_system_only', 'no_access');
  const where = and(tenant(ctx, findings), eq(findings.absenceId, input.absenceId));
  const worker = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  const [linked] = await ctx.tx.select({ id: reports.id }).from(reports).where(and(tenant(ctx, reports), eq(reports.relationshipId, input.relationshipId), eq(reports.absenceId, input.absenceId)));
  if (!input.accident || linked || !worker || worker.legalEntityId !== input.legalEntityId) {
    const [deleted] = await ctx.tx.delete(findings).where(where).returning({ id: findings.id });
    if (deleted) await recordAuditEvent(ctx, { action: 'safety.accident_finding.cleared', subject: { kind: occurrenceKind, id: deleted.id }, changes: [{ table: findings, id: deleted.id, fields: [findings.finding] }] });
    return;
  }
  let occurrenceId: Id | null = input.occurrenceRef?.kind === 'occurrence' ? input.occurrenceRef.id : null;
  if (input.occurrenceRef?.kind === 'accident_report') {
    const [report] = await ctx.tx.select({ occurrenceId: reports.occurrenceId }).from(reports).where(and(tenant(ctx, reports), eq(reports.relationshipId, input.relationshipId), eq(reports.id, input.occurrenceRef.id)));
    occurrenceId = report?.occurrenceId ?? null;
  }
  const [row] = occurrenceId ? await ctx.tx.select().from(occurrences).where(and(tenant(ctx, occurrences), eq(occurrences.id, occurrenceId), eq(occurrences.legalEntityId, input.legalEntityId))) : [];
  const own = row?.parties.some(party => party.injured && party.relationshipId === input.relationshipId) ? row : null;
  const finding = input.recognised ? 'review_nexus' : own?.state === 'closed' ? 'propose_reopening' : 'decide_reportability';
  const [old] = await ctx.tx.select().from(findings).where(where).for('update');
  if (old?.finding === finding && old.occurrenceId === (own?.id ?? null)) return;
  const [saved] = await ctx.tx.insert(findings).values({ organizationId: ctx.organization.id, absenceId: input.absenceId, relationshipId: input.relationshipId, personId: worker.personId, legalEntityId: input.legalEntityId, occurrenceId: own?.id, finding })
    .onConflictDoUpdate({ target: [findings.organizationId, findings.absenceId], set: { occurrenceId: own?.id ?? null, finding } }).returning({ id: findings.id });
  await recordAuditEvent(ctx, { action: 'safety.accident_finding.recorded', subject: { kind: occurrenceKind, id: own?.id ?? saved!.id, legalEntityId: input.legalEntityId }, changes: [{ table: findings, id: saved!.id, fields: [findings.finding] }] });
}

export const accidentAbsenceFindings = defineQuery('safety.accidentAbsenceFindings', (ctx, input: { relationshipId?: Id }) => readWithAccess(ctx, {
  capability: OCCURRENCES, subjectKind: occurrenceKind, subject: { person: findings.personId, relationship: findings.relationshipId, legalEntity: findings.legalEntityId }, tables: [findings],
  query: ({ where, select }) => ctx.tx.select({ ...select, id: findings.id, absenceId: findings.absenceId, occurrenceId: findings.occurrenceId, finding: findings.finding }).from(findings)
    .where(and(tenant(ctx, findings), where, input.relationshipId ? eq(findings.relationshipId, input.relationshipId) : undefined)),
}));

/** Time Off receives only a suggestion; its administrator still decides whether to record an Absence. */
export function timeAwayFindings(ctx: OperationContext, input: { relationshipId: Id }) {
  return readWithAccess(ctx, { capability: 'huvela.time_off.manage', subjectKind: accidentReportKind,
    subject: { person: reports.personId, relationship: reports.relationshipId, legalEntity: reports.legalEntityId }, tables: [reports],
    query: ({ where, select }) => ctx.tx.select({ ...select, id: reports.id, timeAway: reports.timeAway, on: reports.at }).from(reports)
      .where(and(tenant(ctx, reports), where, eq(reports.relationshipId, input.relationshipId), eq(reports.timeAway, true), ne(reports.state, 'draft'), isNull(reports.absenceId))),
  }).then(rows => rows.filter(row => row.timeAway).map(({ id, on }) => ({ reportId: id, at: on })));
}
