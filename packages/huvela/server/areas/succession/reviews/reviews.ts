import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { GrantScope } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import { type Lens, activeSubject, covering, denied, lens, log, missing, refused, scope, unitPlace } from '../access';
import { id, reviewInput } from '../model';
import { beforeDisposal, retain, reviewClock, reviewKind } from '../retention';
import { successionReview as r } from './schema';

export { reviewKind } from '../retention';

async function coverReview(ctx: OperationContext, access: Lens, row: Pick<typeof r.$inferSelect, 'unitIds' | 'participantRelationshipIds' | 'discussedRelationshipIds'>,
  additional: readonly EmploymentFacts[] = [], grants?: readonly GrantScope[]) {
  const places = await Promise.all(row.unitIds.map(unitId => unitPlace(ctx, unitId, access.today)));
  const ids = [...new Set([...row.participantRelationshipIds, ...row.discussedRelationshipIds])];
  const subjects = await Promise.all(ids.map(relationshipId => people(ctx).employment(ctx, { relationshipId })));
  if (subjects.some(item => !item)) return null;
  const shown = subjects.filter((item): item is EmploymentFacts => item !== null);
  const [grant] = await covering(ctx, access, places, [...shown, ...additional], grants ? [...grants] : undefined);
  return grant ? { grant, subjects: shown } : null;
}

export const planReview = defineCommand('succession.planReview', async (ctx, raw: z.input<typeof reviewInput>) => {
  const input = reviewInput.parse(raw);
  const access = await lens(ctx, 'manage');
  if (!access.eligible.length) throw denied();
  const discussedRelationshipIds: Id[] = [];
  if (!await coverReview(ctx, access, { ...input, discussedRelationshipIds })) throw denied();
  ctx.expectVersion(0);
  const [row] = await ctx.tx.insert(r).values({ ...input, discussedRelationshipIds, state: 'planned', organizationId: ctx.organization.id }).returning();
  if (!row) throw missing();
  await recordAuditEvent(ctx, { action: 'succession.review.planned', subject: { kind: reviewKind, id: row.id }, changes: [{ table: r, id: row.id, fields: [r.date, r.unitIds, r.state] }] });
  return { id: row.id, version: row.version };
});

export async function attachOutcome(ctx: CommandContext, access: Lens, reviewId: Id, subject: EmploymentFacts, grants?: readonly GrantScope[]) {
  const where = and(scope(ctx, r), eq(r.id, reviewId));
  const [row] = await ctx.tx.select().from(r).where(where).for('update');
  if (!row || !await coverReview(ctx, access, row, [subject], grants)) throw missing();
  if (row.state === 'closed' || row.date > access.today) throw refused('review_not_held');
  const discussedRelationshipIds = [...new Set([...row.discussedRelationshipIds, subject.relationshipId])];
  await ctx.tx.update(r).set({ discussedRelationshipIds, state: 'held', version: row.version + 1 }).where(where);
  await recordAuditEvent(ctx, { action: 'succession.review.outcome_recorded', subject: { kind: reviewKind, id: row.id, personId: subject.personId },
    changes: [{ table: r, id: row.id, fields: [r.discussedRelationshipIds, r.state] }] });
}

export const closeReview = defineCommand('succession.closeReview', async (ctx, input: { reviewId: Id; discussedRelationshipIds?: Id[] }) => {
  const access = await lens(ctx, 'manage');
  if (!access.eligible.length) throw denied();
  const where = and(scope(ctx, r), eq(r.id, id.parse(input.reviewId)));
  const [row] = await ctx.tx.select().from(r).where(where).for('update');
  if (!row || !await coverReview(ctx, access, row)) throw missing();
  ctx.expectVersion(row.version);
  if (row.state === 'closed' || row.date > access.today) throw refused('review_not_held');
  const subjects = await Promise.all((input.discussedRelationshipIds ?? []).map(item => activeSubject(ctx, id.parse(item), access.today)));
  const covered = await coverReview(ctx, access, row, subjects);
  if (!covered) throw denied();
  const version = row.version + 1;
  await ctx.tx.update(r).set({ state: 'closed', version, discussedRelationshipIds: [...new Set([...row.discussedRelationshipIds, ...subjects.map(subject => subject.relationshipId)])] }).where(where);
  await retain(ctx, reviewClock, row.id, [...covered.subjects, ...subjects].map(subject => subject.personId), { closedOn: access.today });
  await recordAuditEvent(ctx, { action: 'succession.review.closed', subject: { kind: reviewKind, id: row.id }, changes: [{ table: r, id: row.id, fields: [r.state, r.discussedRelationshipIds] }] });
  return { id: row.id, version };
});

export const reviews = defineQuery('succession.reviews', async (ctx, _input: Record<string, never>) => {
  const access = await lens(ctx, 'read');
  if (!access.eligible.length) return [];
  const rows = await ctx.tx.select().from(r).where(scope(ctx, r)).orderBy(r.date, r.id);
  const views = [];
  for (const row of rows) {
    if (row.state === 'closed' && !await beforeDisposal(ctx, reviewClock, row.id, access.today)) continue;
    const covered = await coverReview(ctx, access, row);
    if (!covered) continue;
    await log(ctx, reviewKind, row.id, covered.grant, covered.subjects.map(subject => subject.personId));
    views.push({ id: row.id, version: row.version, date: row.date, state: row.state, unitIds: row.unitIds,
      participantCount: row.participantRelationshipIds.length, discussedCount: row.discussedRelationshipIds.length });
  }
  return views;
});
