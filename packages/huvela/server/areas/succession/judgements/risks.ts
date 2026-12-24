import { and, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { activeOnly, defineItemClock, trackItem } from '../../../kernel/privacy';
import { LocalDate } from '../../../kernel/time';
import { type Lens, activeSubject, actor, covering, denied, lens, log, mayPropose, refused, scope } from '../access';
import { checkCatalog, exitReasons } from '../catalogs';
import { id, riskInput } from '../model';
import { acceptProposal, submit } from '../plans/proposals';
import { scheduleSuccessionReminder } from '../plans/reminders';
import { beforeDisposal, riskKind } from '../retention';
import { attachOutcome } from '../reviews/reviews';
import { placementSource } from './ports';
import { successionExitRisk as r } from './schema';

export { riskKind } from '../retention';
export const riskClock = defineItemClock({ key: 'succession.exit_risk_retention', activity: 'succession.exit_risk', itemKind: riskKind,
  triggers: [{ field: 'disposableOn', afterDays: 0 }, { event: 'employmentEnded', afterDays: 183 }],
  async dispose(ctx, { item }) {
    const [row] = await ctx.tx.delete(r).where(and(scope(ctx, r), eq(r.id, item.id))).returning({ id: r.id });
    if (row) await recordAuditEvent(ctx, { action: 'succession.exit_risk.disposed', subject: item, changes: [{ table: r, id: row.id, fields: [r.id] }] });
  },
});

export const recordExitRisk = defineCommand('succession.recordExitRisk', async (ctx, raw: z.input<typeof riskInput>) => {
  const { proposalId, reviewBy, ...input } = riskInput.parse(raw);
  const access = await lens(ctx, 'manage');
  if (!access.eligible.length) throw denied();
  const subject = await activeSubject(ctx, input.relationshipId, access.today);
  if (!(await covering(ctx, access, [], [subject])).length) throw denied();
  await checkCatalog(ctx, exitReasons.key, input.reasons, access.today);
  if (reviewBy && reviewBy < access.today) throw refused('review_in_past');
  const where = and(scope(ctx, r), eq(r.relationshipId, subject.relationshipId), isNull(r.supersededOn));
  const [previous] = await ctx.tx.select().from(r).where(where).for('update');
  ctx.expectVersion(previous?.version ?? 0);
  if (proposalId) await acceptProposal(ctx, proposalId, item => item.kind === 'exit_risk' && item.input.relationshipId === subject.relationshipId);
  if (input.reviewId) await attachOutcome(ctx, access, input.reviewId, subject);
  if (previous) await ctx.tx.update(r).set({ supersededOn: access.today }).where(and(scope(ctx, r), eq(r.id, previous.id)));
  const [row] = await ctx.tx.insert(r).values({ ...input, organizationId: ctx.organization.id, personId: subject.personId, author: actor(ctx),
    recordedOn: access.today, reviewBy: reviewBy ?? LocalDate.addMonths(access.today, 6), supersedes: previous?.id ?? null, version: (previous?.version ?? 0) + 1,
  }).onConflictDoNothing().returning();
  if (!row) throw refused('judgement_changed');
  await scheduleSuccessionReminder(ctx, 'exit_risk', row.id, row.reviewBy);
  await trackItem(ctx, { clock: riskClock, item: { kind: riskKind, id: row.id }, legalEntityId: subject.legalEntityId,
    personIds: [subject.personId], fields: { disposableOn: LocalDate.addMonths(row.reviewBy, 12) } });
  await recordAuditEvent(ctx, { action: 'succession.exit_risk.recorded', subject: { kind: riskKind, id: row.id, personId: row.personId }, changes: [
    { table: r, id: row.id, fields: [r.level, r.impact, r.reasons, r.note] },
    ...(previous ? [{ table: r, id: previous.id, fields: [r.supersededOn] }] : []),
  ] });
  return { id: row.id, version: row.version };
});

export const proposeExitRisk = defineCommand('succession.proposeExitRisk', async (ctx, raw: z.input<typeof riskInput>) => {
  const input = riskInput.omit({ reviewId: true, proposalId: true }).parse(raw);
  const proposer = await mayPropose(ctx, input);
  const access = await lens(ctx, 'read');
  await checkCatalog(ctx, exitReasons.key, input.reasons, access.today);
  return submit(ctx, proposer, { kind: 'exit_risk', input });
});

export async function visibleRisks(ctx: OperationContext, access: Lens, personId: Id) {
  const rows = await ctx.tx.select().from(r).where(and(scope(ctx, r), eq(r.personId, personId), isNull(r.supersededOn)));
  const visible = [];
  for (const row of rows) {
    const subject = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
    const [grant] = subject ? await covering(ctx, access, [], [subject]) : [];
    if (!grant || !subject) continue;
    const [active] = await ctx.tx.select({ id: r.id }).from(r).where(and(scope(ctx, r), eq(r.id, row.id), activeOnly(ctx, {
      activity: 'succession.exit_risk', person: r.personId,
    })));
    if (!active || !await beforeDisposal(ctx, riskClock, row.id, access.today)) continue;
    await log(ctx, riskKind, row.id, grant, [personId]);
    visible.push({ id: row.id, version: row.version, level: row.level, impact: row.impact, reasons: row.reasons,
      note: row.note, recordedOn: row.recordedOn, reviewBy: row.reviewBy, stale: row.reviewBy < access.today });
  }
  return visible;
}

export const talentCard = defineQuery('succession.talentCard', async (ctx, input: { personId: Id }) => {
  const personId = id.parse(input.personId);
  const access = await lens(ctx, 'read');
  if (!access.eligible.length || personId === access.personId) return null;
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on: access.today });
  const ids: Id[] = [];
  for (const row of relationships) {
    const [grant] = await covering(ctx, access, [], [row]);
    if (!grant) continue;
    ids.push(row.relationshipId);
    await log(ctx, 'person', personId, grant, [personId]);
  }
  if (!ids.length) return null;
  const displayName = (await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'everyday' })).get(personId) ?? null;
  return { displayName, exitRisks: await visibleRisks(ctx, access, personId), placements: await placementSource(ctx, ids) };
});
