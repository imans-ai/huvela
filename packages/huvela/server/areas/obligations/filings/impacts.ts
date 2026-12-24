import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { definePeriodOwner } from '../../../kernel/periods';
import { notFound, refuse } from '../register/errors';
import { OBLIGATIONS_MANAGE, requirePermission } from '../register/kinds';
import { rebuildRevision, requirementForWrite } from './requirements';
import { obligationsFilingRevision } from './schema';
import { and, eq } from 'drizzle-orm';

export const filingPeriods = definePeriodOwner({ owner: 'obligations', reopenPermission: OBLIGATIONS_MANAGE });

export const decideFilingImpact = defineCommand('obligations.decideFilingImpact', async (ctx, input: {
  requirementId: Id;
  impactId: Id;
  disposition: 'no_effect' | 'rectify' | 'exclude' | 'new_event';
  reason: string;
}) => {
  requirePermission(ctx, OBLIGATIONS_MANAGE);
  const { requirement } = await requirementForWrite(ctx, input.requirementId);
  const revisions = await ctx.tx.select({ id: obligationsFilingRevision.id }).from(obligationsFilingRevision)
    .where(and(eq(obligationsFilingRevision.organizationId, ctx.organization.id), eq(obligationsFilingRevision.requirementId, requirement.id)));
  const ids = new Set(revisions.map(row => row.id));
  const impact = (await filingPeriods.impacts(ctx)).find(row => row.id === input.impactId && row.lock.artifact.kind === 'filing_revision' && ids.has(row.lock.artifact.id));
  if (!impact) throw notFound('filing_impact');
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (input.disposition === 'rectify' || input.disposition === 'exclude') {
    await rebuildRevision(ctx, { requirementId: requirement.id, action: input.disposition === 'rectify' ? 'rectification' : 'exclusion' }, { expectedVersion: requirement.version });
  }
  await filingPeriods.resolveImpact(ctx, { impactId: impact.id, resolution: input.disposition === 'no_effect' ? 'no_effect' : 'adjusted', note: `${input.disposition}: ${reason}` }, { expectedVersion: impact.version });
  return { id: impact.id, disposition: input.disposition };
});
