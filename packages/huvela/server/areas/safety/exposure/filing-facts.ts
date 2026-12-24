import { and, eq, getTableColumns, gt, isNull, lt, or } from 'drizzle-orm';
import { defineQuery, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { factsMany } from '../../people';
import { hazardPayConditions } from '../programmes';
import { visibleFacts } from './assignments';
import { VIEW } from './model';
import { exposureRules, type SocialSecurityConclusion } from './ports';
import { safetyAssignment, safetyAssignmentSlot, safetyExclusion } from './schema';
import { groupOf, permission, readReviews, rule, tenant, versionOf } from './store';

type Period = { from: LocalDate; to: LocalDate };
type Scope = { relationshipId: Id; period: Period };

export const hazardPayFacts = defineQuery('safety.hazardPayFacts', async (ctx, input: Scope) => {
  const segments = await hazardPayConditions(ctx, input);
  const gaps = segments.filter(({ state }) => state === 'unknown').map(({ from, to }) => ({ from, to, code: 'hazard_pay_conclusion' as const }));
  return { state: gaps.length ? 'incomplete' as const : 'complete' as const, gaps, segments };
});

function isFilingJob(ctx: OperationContext): boolean {
  return ctx.actor.kind === 'machine' && !ctx.actor.actsAsUserId && ctx.actor.principalId.startsWith('job:');
}

async function filingAssignments(ctx: OperationContext, relationshipId: Id) {
  const slot = safetyAssignmentSlot;
  const assignment = safetyAssignment;
  return ctx.tx.select({ ...getTableColumns(assignment), groupId: slot.groupId, from: assignment.validFrom, to: assignment.validTo }).from(slot)
    .innerJoin(assignment, and(eq(assignment.organizationId, slot.organizationId), eq(assignment.subjectId, slot.id)))
    .where(and(tenant(ctx, slot), eq(slot.relationshipId, relationshipId), isNull(assignment.supersededAt))).orderBy(assignment.validFrom, assignment.id);
}

async function periodFacts(ctx: OperationContext, { relationshipId, period }: Scope, filingJob = false) {
  const { from, to } = period;
  if (to <= from) rule('invalid_period', 'invalid_input');
  const facts = filingJob ? await filingAssignments(ctx, relationshipId) : await visibleFacts(ctx, { relationshipId });
  const assignments = facts.flatMap((fact) => {
    if (!fact.groupVersionId || !fact.groupId || !fact.from || fact.to === undefined || fact.from >= to || (fact.to && fact.to <= from)) return [];
    return [{ ...fact, groupVersionId: fact.groupVersionId, groupId: fact.groupId, from: fact.from, to: fact.to }];
  });
  const x = safetyExclusion;
  const exclusions = assignments.length
    ? await ctx.tx.select({ groupId: x.groupId, from: x.from, to: x.to }).from(x)
        .where(and(tenant(ctx, x), eq(x.relationshipId, relationshipId), lt(x.from, to), or(isNull(x.to), gt(x.to, from))))
    : [];
  const versions = await Promise.all(assignments.map(async assignment => ({
    assignment, version: await versionOf(ctx, assignment.groupVersionId), group: await groupOf(ctx, assignment.groupId),
  })));
  const pending = filingJob
    ? [] // A filing is based on confirmed assignments and transcribed conclusions, not proposals.
    : (await readReviews(ctx, VIEW, relationshipId)).flatMap(review =>
        review.effectiveOn && (review.state === 'open' || review.state === 'proposed') ? [review.effectiveOn] : []);
  const points = [...new Set([from, to, ...[...assignments, ...exclusions].flatMap(row => [row.from, row.to]), ...pending])]
    .filter((point): point is LocalDate => !!point && point >= from && point <= to).sort();
  const subject = assignments.length ? (await factsMany(ctx, { relationshipIds: [relationshipId], date: from, groups: [] })).get(relationshipId) : undefined;
  const entity = subject ? await getLegalEntity(ctx, { id: subject.legalEntityId }) : null;
  const segments = points.slice(0, -1).map((start, index) => {
    const gaps: string[] = [];
    const conclusions: SocialSecurityConclusion[] = [];
    const rules = entity ? exposureRules(entity, start) : null;
    const rows = versions.flatMap(({ assignment, version, group }) => {
      if (assignment.from > start || (assignment.to && assignment.to <= start)) return [];
      if (exclusions.some(row => row.groupId === group.id && row.from <= start && (!row.to || row.to > start))) {
        gaps.push('excluded_assignment');
        return [];
      }
      const conclusion = version.socialSecurity;
      if (conclusion) conclusions.push(conclusion);
      else gaps.push('technical_conclusion');
      const agents = version.hazards.filter(hazard => conclusion?.agentCodes.includes(hazard.code));
      if (agents.some(agent => agent.code !== rules?.absenceCode && (!agent.tableVersion || !agent.evaluation
        || (agent.evaluation === 'quantitative' && (!agent.intensity || !agent.unit || !agent.technique))))) gaps.push('agent_evidence');
      return [{ assignmentId: assignment.id, groupVersionId: version.id, sourceId: version.technicalDocumentId,
        establishmentId: group.establishmentId, environmentIds: version.environmentIds, activities: assignment.activities ?? version.activities, agents }];
    });
    if (!rows.length) gaps.push('assignment');
    if (pending.some(effectiveOn => effectiveOn <= start)) gaps.push('exposure_review');
    if (rows.length && !rules?.classifySocialSecurity) gaps.push('unsupported');
    const classification = gaps.length ? null : rules?.classifySocialSecurity?.(conclusions) ?? null;
    if (!classification && !gaps.length) gaps.push('classification');
    return { from: start, to: points[index + 1]!, rows, classification, gaps: [...new Set(gaps)] };
  });
  return { state: segments.some(({ gaps }) => gaps.length) ? 'incomplete' as const : 'complete' as const, segments };
}

export const exposureFacts = defineQuery('safety.exposureFacts', async (ctx, input: Scope) => {
  permission(ctx, VIEW);
  return periodFacts(ctx, input);
});

/** Worker-only filing read; never grants a user a route around the exposure access projection. */
export async function exposureFilingFacts(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }) {
  if (!isFilingJob(ctx)) rule('filing_job_required', 'no_access');
  const subject = (await factsMany(ctx, { relationshipIds: [input.relationshipId], date: input.date, groups: [] })).get(input.relationshipId);
  if (!subject) return null;
  const facts = await periodFacts(ctx, { relationshipId: input.relationshipId, period: { from: input.date, to: LocalDate.addDays(input.date, 1) } }, true);
  return { subject, ...facts };
}
