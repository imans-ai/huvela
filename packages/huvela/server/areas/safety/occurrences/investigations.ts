import { and, eq, lte, sql } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { defineCommand, type CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { required, rule, tenant } from '../exposure/store';
import { causeFactorOptions } from './catalog';
import { safetyTechnicalDocument as documents } from '../programmes/schema';
import { parseCauses, type Cause } from './domain';
import { nonblank, reachedOccurrence, reporterOf, subject, type Occurrence } from './records';
import { safetyCause, safetyInvestigation as t, safetyOccurrenceReviewTrigger as triggers } from './schema';

async function investigationOf(ctx: CommandContext, row: Occurrence) {
  if (row.state !== 'triaged') rule('occurrence_not_triaged');
  return (await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.occurrenceId, row.id))).for('update'))[0];
}

export const openInvestigation = defineCommand('safety.openInvestigation', async (ctx, input: { id: Id; team: Id[]; method?: string }) => {
  const row = await reachedOccurrence(ctx, input.id, true);
  if (await investigationOf(ctx, row)) rule('investigation_exists');
  const team = [...new Set(input.team)];
  if (!team.length) rule('investigation_team_required', 'invalid_input');
  const reporter = await reporterOf(ctx, row.id);
  const involved = [reporter?.onBehalfOf, ...row.parties.map(p => p.relationshipId), ...row.witnesses.map(w => w.relationshipId)];
  const conflicts = await Promise.all(involved.flatMap(relationshipId => relationshipId ? [people(ctx).employment(ctx, { relationshipId })] : []));
  if (team.some(personId => personId === reporter?.personId || conflicts.some(c => c?.personId === personId))) rule('investigator_conflict');
  if ((await people(ctx).displayNames(ctx, { personIds: team, purpose: 'everyday' })).size !== team.length) rule('unknown_investigator', 'invalid_input');
  const [saved] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, occurrenceId: row.id, team, method: input.method?.trim(), version: 1 }).returning();
  await recordAuditEvent(ctx, { action: 'safety.investigation.opened', subject: subject(row), changes: [{ table: t, id: saved!.id, fields: [t.occurrenceId, t.team] }] });
  return { id: saved!.id, version: saved!.version };
});

export const concludeInvestigation = defineCommand('safety.concludeInvestigation', async (ctx, input: { id: Id; timeline: { on: LocalDate; fact: string }[]; evidence?: Id[]; causes: Cause[]; conclusion: string; measures: string }) => {
  const row = await reachedOccurrence(ctx, input.id, true);
  const investigation = required(await investigationOf(ctx, row), 'investigation');
  ctx.expectVersion(investigation.version);
  if (investigation.closedAt) rule('investigation_closed');
  const causes = parseCauses(input.causes);
  if (!causes.success) rule('invalid_investigation_cause', 'invalid_input');
  const { items } = await causeFactorOptions(ctx, {});
  const offered = new Set(items.map(({ code }) => code));
  if (causes.data.some(({ factor }) => !offered.has(factor))) rule('invalid_investigation_cause', 'invalid_input');
  if (!input.timeline.length || input.timeline.some(f => !LocalDate.is(f.on))) rule('investigation_timeline_required', 'invalid_input');
  const timeline = input.timeline.map(({ on, fact }) => ({ on, fact: nonblank(fact, 'investigation_fact') })).sort((a, b) => a.on.localeCompare(b.on));
  for (const id of input.evidence ?? []) {
    const document = await getDocument(ctx, { id });
    if (document.legalEntityId !== row.legalEntityId || document.dataClass.startsWith('health_')) rule('investigation_evidence_scope');
  }
  const version = investigation.version + 1;
  await ctx.tx.update(t).set({ timeline, evidence: input.evidence ?? [], conclusion: nonblank(input.conclusion, 'investigation_conclusion'), measures: nonblank(input.measures, 'investigation_measures'), closedAt: ctx.clock.now(), version }).where(and(tenant(ctx, t), eq(t.id, investigation.id)));
  const created = await ctx.tx.insert(safetyCause).values(causes.data.map(cause => ({ organizationId: ctx.organization.id, investigationId: investigation.id, cause }))).returning({ id: safetyCause.id });
  const covered = await ctx.tx.select({ id: documents.id }).from(documents).where(and(tenant(ctx, documents), eq(documents.legalEntityId, row.legalEntityId), lte(documents.effectiveFrom, row.on), sql`(${documents.establishmentIds} = '[]'::jsonb or ${documents.establishmentIds} @> ${JSON.stringify([row.establishmentId])}::jsonb)`));
  const reviews = covered.length ? await ctx.tx.insert(triggers).values(covered.map(({ id }) => ({ organizationId: ctx.organization.id, investigationId: investigation.id, technicalDocumentId: id, groupVersionIds: row.groupVersions, reviewed: false }))).returning({ id: triggers.id }) : [];
  await recordAuditEvent(ctx, { action: 'safety.investigation.concluded', subject: subject(row), changes: [
    { table: t, id: investigation.id, fields: [t.closedAt, t.conclusion] },
    ...created.map(({ id }) => ({ table: safetyCause, id, fields: [safetyCause.cause] })),
    ...reviews.map(({ id }) => ({ table: triggers, id, fields: [triggers.technicalDocumentId] })),
  ] });
  return { id: investigation.id, version, reviewTriggerIds: reviews.map(({ id }) => id) };
});

export const waiveInvestigation = defineCommand('safety.waiveInvestigation', async (ctx, input: { id: Id; reason: string }) => {
  const row = await reachedOccurrence(ctx, input.id, true);
  const previous = await investigationOf(ctx, row);
  ctx.expectVersion(previous?.version ?? 0);
  if (previous?.closedAt) rule('investigation_closed');
  const { relationshipIds, today } = await accessContext(ctx);
  const managers = await Promise.all(row.parties.flatMap(p => p.relationshipId ? [people(ctx).managerOf(ctx, { relationshipId: p.relationshipId, on: today })] : []));
  if ((row.managerRelationshipId && relationshipIds.includes(row.managerRelationshipId)) || managers.some(m => m.relationshipId && relationshipIds.includes(m.relationshipId))) rule('manager_cannot_waive', 'no_access');
  const patch = { waiver: nonblank(input.reason, 'waiver_reason'), closedAt: ctx.clock.now(), version: (previous?.version ?? 0) + 1 };
  const [saved] = previous
    ? await ctx.tx.update(t).set(patch).where(and(tenant(ctx, t), eq(t.id, previous.id))).returning()
    : await ctx.tx.insert(t).values({ ...patch, organizationId: ctx.organization.id, occurrenceId: row.id, team: [] }).returning();
  await recordAuditEvent(ctx, { action: 'safety.investigation.waived', subject: subject(row), changes: [{ table: t, id: saved!.id, fields: [t.waiver, t.closedAt] }] });
  return { id: saved!.id, version: saved!.version };
});
