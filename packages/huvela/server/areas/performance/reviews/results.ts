import { and, desc, eq, inArray, lte } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand, defineQuery } from '../../../kernel/http';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant } from '../../../kernel/time';
import { grantedTalent } from '../calibration/reads';
import { performanceTalentPlacement } from '../calibration/schema';
import { performanceReview } from '../cycles/schema';
import { notFound, refuse, requirePermission, reviewKind } from '../templates/common';
import { lockReview, readReview } from './access';
import { reviewContext } from './context';
import type { PerformanceResults, ReleasedResult, ResultUseInput } from './ports';
import { performanceResultContest, performanceResultUse, performanceResultVersion } from './schema';

export const RESULTS_READ = 'huvela.performance.results_read';
export const RESULTS_AMEND = 'huvela.performance.results_amend';
export const CONTEST_DECIDE = 'huvela.performance.contest_decide';

export async function activeContest(ctx: OperationContext, resultVersionId: Id) {
  const [row] = await ctx.tx.select().from(performanceResultContest).where(and(
    eq(performanceResultContest.organizationId, ctx.organization.id), eq(performanceResultContest.resultVersionId, resultVersionId), eq(performanceResultContest.state, 'open'),
  ));
  return row ?? null;
}

export async function reassessmentOf(ctx: OperationContext, resultVersionId: Id) {
  const [row] = await ctx.tx.select({ state: performanceReview.state, resultVersionId: performanceReview.resultVersionId }).from(performanceResultContest)
    .innerJoin(performanceReview, and(eq(performanceReview.organizationId, performanceResultContest.organizationId), eq(performanceReview.id, performanceResultContest.reassessmentReviewId)))
    .where(and(eq(performanceResultContest.organizationId, ctx.organization.id), eq(performanceResultContest.resultVersionId, resultVersionId), eq(performanceResultContest.state, 'reassess')));
  return row && row.state !== 'cancelled' && row.state !== 'interrupted' ? row : null;
}

export const resultDocument = defineQuery('performance.resultDocument', async (ctx, input: { reviewId: Id; version?: number }) => {
  const { row, role } = await readReview(ctx, input.reviewId);
  if (row.state !== 'released' || !['reviewee', 'reviewing_manager', 'hr'].includes(role)) throw notFound('performance_review');
  const [result] = await ctx.tx.select().from(performanceResultVersion).where(and(
    eq(performanceResultVersion.organizationId, ctx.organization.id), eq(performanceResultVersion.reviewId, row.id),
    input.version === undefined ? eq(performanceResultVersion.id, row.resultVersionId!) : eq(performanceResultVersion.number, input.version),
  ));
  if (!result) throw notFound('performance_review');
  return { number: result.number, content: result.content, documentId: result.documentId, releasedAt: result.releasedAt };
});

export const releasedResults = defineQuery('performance.releasedResults', async (ctx, input: Parameters<PerformanceResults['releasedResults']>[1]) => {
  requirePermission(ctx, RESULTS_READ);
  const output = new Map<Id, ReleasedResult | null>(input.relationshipIds.map(id => [id, null]));
  if (!output.size) return output;
  const rows = await readWithAccess(ctx, {
    capability: RESULTS_READ, subjectKind: reviewKind,
    subject: { person: performanceReview.personId, relationship: performanceReview.relationshipId, legalEntity: performanceReview.legalEntityId, record: performanceReview.id },
    tables: [performanceReview, performanceResultVersion],
    fields: { result: ['performance'], row: ['employment', 'performance'] },
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ row: performanceReview, result: performanceResultVersion, ...select }).from(performanceReview)
        .innerJoin(performanceResultVersion, and(eq(performanceResultVersion.organizationId, performanceReview.organizationId), eq(performanceResultVersion.reviewId, performanceReview.id)))
        .where(and(where, eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.state, 'released'),
          inArray(performanceReview.relationshipId, [...output.keys()]),
          input.trial ? and(eq(performanceReview.anchorKey, `trial-${input.trial.sequence}`), eq(performanceReview.anchorDate, input.trial.termEnd)) : undefined,
          input.asOf ? lte(performanceResultVersion.releasedAt, Instant.parse(input.asOf)) : undefined,
          input.cycleId ? eq(performanceReview.cycleId, input.cycleId) : undefined))
        .orderBy(desc(performanceReview.releasedAt), desc(performanceReview.id), desc(performanceResultVersion.number));
      return found.map(entry => ({ ...entry, id: entry.result.id }));
    },
  });
  const seen = new Set<Id>();
  for (const { row, result, allowedBy } of rows) {
    if (allowedBy.rule !== 'grant' || !row || !result || seen.has(row.relationshipId)) continue;
    seen.add(row.relationshipId);
    const { scale, cycle } = await reviewContext(ctx, row);
    const label = scale?.labels.find(label => label.code === result.finalCode);
    const [next] = await ctx.tx.select({ id: performanceResultVersion.id }).from(performanceResultVersion).where(and(
      eq(performanceResultVersion.organizationId, ctx.organization.id), eq(performanceResultVersion.reviewId, row.id), eq(performanceResultVersion.number, result.number + 1),
    ));
    output.set(row.relationshipId, {
      reviewId: row.id, cycleId: cycle.id, assessmentPeriod: { from: cycle.periodFrom, to: cycle.periodTo },
      resultVersionId: result.id, sourceRef: result.id, outcome: result.ratingOutcome,
      band: label ? { code: label.code, rank: label.rank, label: label.name } : null,
      scaleVersion: scale?.id ?? null, scaleVersionId: scale?.id ?? null, scaleFamily: scale?.family ?? null,
      source: result.amendmentReason ? 'amended' : result.calibratedCode ? 'calibrated' : 'decided',
      releasedAt: result.releasedAt, contested: Boolean(await activeContest(ctx, result.id)), supersededBy: next?.id ?? (await reassessmentOf(ctx, result.id))?.resultVersionId ?? null,
    });
  }
  return output;
});

export const recordUse = defineCommand('performance.recordUse', async (ctx, input: ResultUseInput) => {
  requirePermission(ctx, RESULTS_READ);
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(input.consumer)) throw refuse('invalid_input', 'consumer_invalid', ['consumer']);
  const purpose = typeof input.purpose === 'string' ? input.purpose.trim() : '';
  if (!purpose || purpose.length > 200) throw refuse('invalid_input', 'purpose_required', ['purpose']);
  const [found] = await ctx.tx.select({ row: performanceReview }).from(performanceReview)
    .innerJoin(performanceResultVersion, and(eq(performanceResultVersion.organizationId, performanceReview.organizationId), eq(performanceResultVersion.reviewId, performanceReview.id)))
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.state, 'released'), eq(performanceResultVersion.id, input.resultVersionId)));
  if (!found) throw notFound('performance_review');
  const row = await lockReview(ctx, found.row.id);
  await authorize(ctx, { capability: RESULTS_READ, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['performance'] });
  const reference = and(eq(performanceResultUse.organizationId, ctx.organization.id), eq(performanceResultUse.consumer, input.consumer),
    eq(performanceResultUse.referenceKind, input.reference.kind), eq(performanceResultUse.referenceId, input.reference.id));
  const [existing] = await ctx.tx.select().from(performanceResultUse).where(reference);
  if (existing && (existing.resultVersionId !== input.resultVersionId || existing.purpose !== purpose)) throw refuse('domain_rule_violated', 'result_use_reference_taken');
  if (!existing && (row.resultVersionId !== input.resultVersionId || (await reassessmentOf(ctx, input.resultVersionId))?.resultVersionId)) throw refuse('domain_rule_violated', 'result_superseded');
  const [inserted] = existing
    ? []
    : await ctx.tx.insert(performanceResultUse).values({
        organizationId: ctx.organization.id, resultVersionId: input.resultVersionId, consumer: input.consumer,
        purpose, referenceKind: input.reference.kind, referenceId: input.reference.id, recordedAt: ctx.clock.now(),
        recordedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId,
      }).onConflictDoNothing().returning({ id: performanceResultUse.id });
  if (!existing && !inserted) throw refuse('domain_rule_violated', 'result_use_reference_taken');
  await recordAuditEvent(ctx, {
    action: inserted ? 'performance.result.used' : 'performance.result.use_repeated',
    subject: { kind: reviewKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId },
    changes: inserted ? [{ table: performanceResultUse, id: inserted.id, fields: [performanceResultUse.consumer, performanceResultUse.purpose, performanceResultUse.referenceId] }] : [],
  });
  return { resultVersionId: input.resultVersionId, recorded: Boolean(inserted) };
});

export const talentPlacements = defineQuery('performance.talentPlacements', async (ctx, input: { relationshipIds: readonly Id[] }) => {
  requirePermission(ctx, 'huvela.talent.read');
  if (!input.relationshipIds.length) return new Map();
  const rows = await grantedTalent(ctx, and(eq(performanceReview.state, 'released'), inArray(performanceReview.relationshipId, [...input.relationshipIds]))!, async (reviewId) => {
    const [result] = await ctx.tx.select({ relationshipId: performanceReview.relationshipId, resultVersionId: performanceTalentPlacement.resultVersionId,
      matrixId: performanceTalentPlacement.matrixId, placement: performanceTalentPlacement.placement, asOf: performanceTalentPlacement.asOf, releasedAt: performanceReview.releasedAt }).from(performanceReview)
      .innerJoin(performanceTalentPlacement, and(eq(performanceTalentPlacement.organizationId, performanceReview.organizationId), eq(performanceTalentPlacement.resultVersionId, performanceReview.resultVersionId)))
      .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.id, reviewId)));
    return result;
  });
  const ordered = rows.flatMap(row => row ? [row] : []).sort((a, b) => (a.releasedAt ?? '').localeCompare(b.releasedAt ?? '') || a.resultVersionId.localeCompare(b.resultVersionId));
  return new Map(ordered.map(row => [row.relationshipId, { resultVersionId: row.resultVersionId, matrixId: row.matrixId, placement: row.placement, asOf: row.asOf }]));
});

export const performanceResults: PerformanceResults = { releasedResults, recordUse, talentPlacements };
