/**
 * Operation group `promotions` of the `career` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/career/index.ts`), which lists one line per
 * group.
 */
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type Resolution, cancelCase, caseState, caseTrail, defineRequestType, openCase, pendingApprovals } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind, newId } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { defineItemClock, trackItem } from '../../../kernel/privacy';
import { LocalDate } from '../../../kernel/time';
import { compare } from '../../competencies';
import { certificationStatus } from '../../learning';
import { jobArchitecture } from '../../org';
import { type AuthorizedPayload, applyAuthorized, authorityPayloadHash, authorizeMovement, factsMany } from '../../people';
import { activeAnchor, actorId, careerConfigure, careerDenied, careerLens, careerMissing, careerRefused, careerToday, inOrganization } from '../profile/access';
import { type Finding, conditionsInput, factsInput, nominateInput, nominationInput, withdrawInput } from './model';
import { type PromotionSubject, careerPayProposal, promotionResults } from './ports';
import { careerNominationFinding as finding, careerPromotionConditions as conditions, careerPromotionConditionsVersion as versions,
  careerPromotionNomination as n, careerPromotionPolicy as policy } from './schema';

export const promotionManage = 'huvela.career.promotions_manage';
export const promotionNominate = 'huvela.career.promotions_nominate';
export const promotionKind = defineSubjectKind('career_promotion_nomination');
export const promotionConditionsKind = defineSubjectKind('career_promotion_conditions');
export const promotionAuthorityKind = 'career.promotion_nomination';
export { conditionsInput, nominateInput, nominationInput, withdrawInput } from './model';
export const nominationRetention = defineItemClock({
  key: 'career.nomination', activity: 'career.promotion_nominations', itemKind: promotionKind,
  triggers: [{ field: 'dispose_on', afterDays: 0 }],
  async dispose(ctx, { item }) {
    const [row] = await ctx.tx.select().from(n).where(scope(ctx, item.id)).for('update');
    if (!row || !['withdrawn', 'declined', 'superseded_by_review'].includes(row.state)) return;
    await ctx.tx.delete(finding).where(and(inOrganization(ctx, finding), eq(finding.nominationId, row.id)));
    await ctx.tx.delete(n).where(scope(ctx, row.id));
  },
});
const promotionResolved = defineEventType('career.promotionNomination.resolved.v1', z.object({ nominationId: Id.schema }));
type Nomination = typeof n.$inferSelect;
type Anchor = Awaited<ReturnType<typeof activeAnchor>>;
const scope = (ctx: OperationContext, id: Id) => and(inOrganization(ctx, n), eq(n.id, id));
const policyScope = (ctx: OperationContext) => and(inOrganization(ctx, policy), eq(policy.key, 'nominations'));
const hr = { kind: 'profile_holders', profile: 'hr_generalist' } as const;
const payDisplay = z.object({
  amount: z.string().regex(/^\d+(?:\.\d+)?$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  payUnit: z.enum(['hourly', 'daily', 'weekly', 'fortnightly', 'monthly', 'annual', 'per_unit']),
});

async function retainClosedNomination(ctx: CommandContext, row: Nomination) {
  await trackItem(ctx, { clock: nominationRetention, item: { kind: promotionKind, id: row.id }, legalEntityId: row.legalEntityId,
    personIds: [row.personId, ...(row.nominatorPersonId ? [row.nominatorPersonId] : [])], fields: { dispose_on: LocalDate.addMonths(careerToday(ctx), 60) } });
}

async function policyOf(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(policy).where(policyScope(ctx));
  return { enabled: row?.enabled ?? false, selfNomination: row?.selfNomination ?? false };
}

async function lock(ctx: CommandContext, id: Id) {
  const [row] = await ctx.tx.select().from(n).where(scope(ctx, id)).for('update');
  if (!row) throw careerMissing('career_promotion_nomination');
  ctx.expectVersion(row.version);
  return row;
}

async function audit(ctx: CommandContext, row: Nomination, action: string, changes: readonly Id[] = [], reason?: string) {
  await recordAuditEvent(ctx, { action: `career.promotion_nomination.${action}`, subject: { kind: promotionKind, id: row.id, personId: row.personId,
    employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, reason, changes: [
    { table: n, id: row.id, fields: [n.state, n.targetJobId, n.date, n.justification, n.caseId, n.movementId, n.revision] },
    ...changes.map(id => ({ table: finding, id, fields: [finding.finding, finding.resultUse] })),
  ] });
}

export const saveConditions = defineCommand('career.savePromotionConditions', async (ctx, raw: z.input<typeof conditionsInput>) => {
  if (!ctx.can(careerConfigure)) throw careerDenied();
  const input = conditionsInput.parse(raw);
  const targetId = input.jobId ?? input.levelId;
  if (input.jobId && input.levelId) throw careerRefused('single_condition_target_required');
  if (!targetId && input.enabled === undefined && input.selfNomination === undefined) throw careerRefused('condition_target_required');
  if (input.enabled !== undefined || input.selfNomination !== undefined) {
    const previous = await policyOf(ctx);
    const values = { enabled: input.enabled ?? previous.enabled, selfNomination: input.selfNomination ?? previous.selfNomination };
    const [row] = await ctx.tx.insert(policy).values({ organizationId: ctx.organization.id, key: 'nominations', ...values })
      .onConflictDoUpdate({ target: [policy.organizationId, policy.key], set: values }).returning();
    if (!row) throw careerRefused('promotion_policy_changed');
    await recordAuditEvent(ctx, { action: 'career.promotion_policy.saved', subject: { kind: promotionConditionsKind, id: row.id },
      changes: [{ table: policy, id: row.id, fields: [policy.enabled, policy.selfNomination] }] });
  }
  if (!targetId) return { version: 0 };
  const kind = input.jobId ? 'job' : 'level';
  const where = and(inOrganization(ctx, conditions), eq(conditions.targetId, targetId), eq(conditions.kind, kind));
  const [previous] = await ctx.tx.select().from(conditions).where(where).for('update');
  ctx.expectVersion(previous?.version ?? 0);
  const version = (previous?.version ?? 0) + 1;
  const [row] = previous
    ? await ctx.tx.update(conditions).set({ version }).where(where).returning()
    : await ctx.tx.insert(conditions).values({ organizationId: ctx.organization.id, targetId, kind, version }).onConflictDoNothing().returning();
  if (!row) throw careerRefused('promotion_conditions_changed');
  const [entry] = await ctx.tx.insert(versions).values({ organizationId: ctx.organization.id, conditionsId: row.id, version, conditions: input.conditions }).returning();
  if (!entry) throw careerRefused('promotion_conditions_changed');
  await recordAuditEvent(ctx, { action: 'career.promotion_conditions.saved', subject: { kind: promotionConditionsKind, id: row.id }, changes: [
    { table: conditions, id: row.id, fields: [conditions.targetId, conditions.version] }, { table: versions, id: entry.id, fields: [versions.conditions] },
  ] });
  return { id: row.id, version };
});

const sources = { min_months_in_level: 'job_level', released_result_at_least: 'performance', expectations_met: 'competencies', certifications_held: 'learning', human_check: 'human' } as const;
type Evaluation = { view: Finding; resultId?: Id };

async function evaluate(ctx: OperationContext, input: PromotionSubject): Promise<Evaluation[]> {
  const target = await jobArchitecture(ctx, { id: input.targetJobId, on: input.date });
  if (target.state !== 'known') return [];
  const rows = await ctx.tx.select({ id: versions.id, items: versions.conditions }).from(conditions)
    .innerJoin(versions, and(eq(versions.organizationId, conditions.organizationId), eq(versions.conditionsId, conditions.id), eq(versions.version, conditions.version)))
    .where(and(inOrganization(ctx, conditions), or(and(eq(conditions.kind, 'job'), eq(conditions.targetId, input.targetJobId)),
      target.level ? and(eq(conditions.kind, 'level'), eq(conditions.targetId, target.level.id)) : sql`false`)));
  return Promise.all(rows.flatMap(row => row.items.map(async (rule, index): Promise<Evaluation> => {
    const view: Finding = { id: `${row.id}:${index}`, kind: rule.kind, label: 'label' in rule ? rule.label : null, state: 'unknown', date: input.date, source: sources[rule.kind] };
    try {
      if (rule.kind === 'released_result_at_least') {
        const answer = await promotionResults()?.check(ctx, { ...input, minimum: rule.label });
        return { view: { ...view, state: answer?.state ?? 'unknown', ...(answer?.contested ? { contested: true } : {}) }, resultId: answer?.resultId };
      }
      if (rule.kind === 'expectations_met') {
        const comparison = await compare(ctx, input);
        if (comparison.assessedHidden) view.state = 'not_shown';
        else if (comparison.entries.some(entry => entry.state === 'not_met')) view.state = 'not_met';
        else if (comparison.entries.length && comparison.entries.every(entry => entry.state === 'met')) view.state = 'met';
      }
      if (rule.kind === 'certifications_held') {
        const statuses = await certificationStatus(ctx, { ...input, certificationCodes: rule.codes });
        if (statuses.length && statuses.every(({ status }) => status === 'met' || status === 'expiring')) view.state = 'met';
        else if (statuses.some(({ status }) => ['expired', 'suspended', 'due', 'overdue', 'prerequisite_missing'].includes(status))) view.state = 'not_met';
      }
      if (rule.kind === 'min_months_in_level') {
        const [current, earlier] = await Promise.all([input.date, LocalDate.addMonths(input.date, -rule.months)].map(async date =>
          (await factsMany(ctx, { relationshipIds: [input.relationshipId], date, groups: ['assignment'] })).get(input.relationshipId)?.groups.assignment));
        const currentJobId = current?.state === 'known' ? z.object({ jobId: Id.schema }).safeParse(current.value).data?.jobId : null;
        if (currentJobId && current?.state === 'known') {
          const level = (await jobArchitecture(ctx, { id: currentJobId, on: input.date })).level;
          if (level && current.from <= LocalDate.addMonths(input.date, -rule.months) && earlier?.state === 'known' && earlier.from === current.from) view.state = 'met';
        }
      }
    }
    catch (error) {
      if (!(error instanceof HuvelaError)) throw error;
      if (error.code === 'no_access') view.state = 'not_shown';
      else if (!['not_found', 'unsupported'].includes(error.code)) throw error;
    }
    return { view };
  })));
}

async function nominateBy(ctx: OperationContext, anchor: Anchor, allowSelf: boolean) {
  const lens = await careerLens(ctx, anchor.personId, anchor.relationshipId);
  if (lens.audience === 'self' && !allowSelf) throw careerDenied();
  await authorize(ctx, { capability: lens.audience === 'hr' ? promotionManage : promotionNominate, subject: anchor, classes: ['employment'] });
  return lens.audience;
}

export const promotionPolicy = defineQuery('career.promotionPolicy', async (ctx, _input: Record<string, never>) => policyOf(ctx));

export const promotionFacts = defineQuery('career.promotionFacts', async (ctx, raw: z.input<typeof factsInput>) => {
  const input = factsInput.parse(raw);
  const anchor = await activeAnchor(ctx, input.relationshipId);
  await nominateBy(ctx, anchor, false);
  return (await evaluate(ctx, input)).map(({ view }) => view);
});

export const nominate = defineCommand('career.nominatePromotion', async (ctx, raw: z.input<typeof nominateInput>) => {
  const input = nominateInput.parse(raw);
  const settings = await policyOf(ctx);
  if (!settings.enabled) throw careerRefused('nominations_disabled');
  const anchor = await activeAnchor(ctx, input.relationshipId);
  const origin = await nominateBy(ctx, anchor, settings.selfNomination);
  if (input.date < careerToday(ctx)) throw careerRefused('promotion_date_in_past');
  if ((await jobArchitecture(ctx, { id: input.targetJobId, on: input.date })).state !== 'known') throw careerMissing('job');
  const [row] = await ctx.tx.insert(n).values({ ...input, ...anchor, organizationId: ctx.organization.id, origin, state: 'draft',
    nominatedBy: actorId(ctx), nominatorPersonId: await linkedPersonOf(ctx) }).returning();
  if (!row) throw careerRefused('nomination_changed');
  await audit(ctx, row, 'drafted');
  return { id: row.id, state: row.state, version: row.version };
});

async function snapshot(ctx: CommandContext, row: Nomination, caseId: Id, phase: 'submission' | 'decision', evaluated: Evaluation[], waivers: Map<string, string> = new Map()) {
  if (!evaluated.length) return [];
  const values = [];
  for (const { view, resultId } of evaluated) {
    const waiver = waivers.get(view.id);
    if (phase === 'decision' && view.state === 'not_met' && !waiver) throw careerRefused('condition_waiver_required');
    const id = newId();
    if (resultId) await promotionResults()?.recordUse(ctx, { findingId: id, resultId });
    const evidenceClass = view.source === 'performance' ? 'performance' as const : view.source === 'learning' || view.source === 'competencies' ? 'development' as const : 'employment' as const;
    values.push({ id, organizationId: ctx.organization.id, nominationId: row.id, caseId, phase, evidenceClass, finding: { ...view, ...(waiver && view.state === 'not_met' ? { waiver } : {}) }, resultUse: resultId });
  }
  return (await ctx.tx.insert(finding).values(values).returning({ id: finding.id })).map(({ id }) => id);
}

async function placementFor(ctx: OperationContext, row: Nomination) {
  const placement = (await factsMany(ctx, { relationshipIds: [row.relationshipId], date: row.date, groups: ['assignment'] })).get(row.relationshipId)?.groups.assignment;
  return placement?.state === 'known' && placement.value && typeof placement.value === 'object' ? placement.value : null;
}

export const submitNomination = defineCommand('career.submitNomination', async (ctx, raw: z.input<typeof nominationInput>) => {
  const row = await lock(ctx, nominationInput.parse(raw).nominationId);
  if (row.nominatedBy !== actorId(ctx)) throw careerDenied();
  const settings = await policyOf(ctx);
  if (!settings.enabled) throw careerRefused('nominations_disabled');
  const anchor = await activeAnchor(ctx, row.relationshipId);
  await nominateBy(ctx, anchor, settings.selfNomination);
  if (row.state !== 'draft' || row.date < careerToday(ctx)) throw careerRefused('nomination_not_submittable');
  const placement = await placementFor(ctx, row);
  if (!placement) throw careerRefused('placement_unknown');
  if ('jobId' in placement && placement.jobId === row.targetJobId) throw careerRefused('target_job_unchanged');
  const adapter = careerPayProposal();
  if (row.payProposal && !adapter) throw careerRefused('pay_proposal_unavailable');
  const checkedPay = row.payProposal && adapter ? await adapter.check(ctx, { ...row, proposal: row.payProposal }) : null;
  const payload: AuthorizedPayload = { type: 'job_change', relationshipId: row.relationshipId, effectiveDate: row.date, reasonCode: 'promotion',
    changes: { assignment: { ...placement, jobId: row.targetJobId }, ...(checkedPay ? { base_pay: checkedPay.pay } : {}) } };
  const revision = authorityPayloadHash(payload);
  const opened = await openCase(ctx, { requestType: promotionRequest.key, subject: { ...row, kind: promotionKind }, revision,
    facts: { self_nomination: row.origin === 'self', has_pay_proposal: checkedPay !== null },
    excludedPersons: [row.personId, ...(row.nominatorPersonId ? [row.nominatorPersonId] : [])] });
  if (opened.status === 'not_coverable') throw careerRefused('promotion_not_coverable');
  const findings = await snapshot(ctx, row, opened.caseId, 'submission', await evaluate(ctx, row));
  const [saved] = await ctx.tx.update(n).set({ state: 'pending', caseId: opened.caseId, payload, payProposal: checkedPay?.pay ?? null, revision, version: row.version + 1 }).where(scope(ctx, row.id)).returning();
  if (!saved) throw careerRefused('nomination_changed');
  await audit(ctx, saved, 'submitted', findings);
  return { id: saved.id, state: saved.state, caseId: saved.caseId, version: saved.version };
});

async function changedInputs(ctx: CommandContext, row: Nomination, caseId: Id, current: Evaluation[]) {
  const placement = await placementFor(ctx, row);
  if (!row.payload || !placement || row.date < careerToday(ctx)
    || ('jobId' in placement && placement.jobId === row.targetJobId)
    || authorityPayloadHash({ ...row.payload, changes: { ...row.payload.changes, assignment: { ...placement, jobId: row.targetJobId } } }) !== row.revision) return true;
  if ((await jobArchitecture(ctx, { id: row.targetJobId, on: row.date })).state !== 'known') return true;
  const previous = await ctx.tx.select().from(finding).where(and(inOrganization(ctx, finding), eq(finding.nominationId, row.id), eq(finding.caseId, caseId), eq(finding.phase, 'submission')));
  const byId = new Map(previous.map(entry => [entry.finding.id, entry]));
  return previous.length !== current.length || current.some(({ view, resultId }) => {
    const before = byId.get(view.id);
    if (!before) return true;
    // Different reviewers can have different access. A redaction is not evidence that a fact changed.
    if (before.finding.state === 'not_shown' || view.state === 'not_shown') return false;
    return before.finding.state !== view.state || before.finding.contested !== view.contested || (before.resultUse !== null && resultId !== undefined && before.resultUse !== resultId);
  });
}

async function resolved(ctx: CommandContext, result: Resolution) {
  const [row] = await ctx.tx.select().from(n).where(scope(ctx, result.subject.id)).for('update');
  if (!row || row.state !== 'pending' || result.caseId !== row.caseId || result.revision !== row.revision) return;
  const state = result.state === 'approved' ? 'approved' : result.state === 'rejected' ? 'declined' : result.state === 'returned' ? 'draft' : 'withdrawn';
  let ids: Id[] = [];
  if (state === 'approved') {
    const current = await evaluate(ctx, row);
    if (await changedInputs(ctx, row, result.caseId, current)) {
      const [saved] = await ctx.tx.update(n).set({ state: 'draft', caseId: null, payload: null, revision: null, version: row.version + 1 }).where(scope(ctx, row.id)).returning();
      if (!saved) throw careerRefused('nomination_changed');
      await audit(ctx, saved, 'review_invalidated');
      return;
    }
    const trail = await caseTrail(ctx, { caseId: result.caseId });
    const decisions = trail.decisions.filter(decision => !decision.superseded && decision.outcome === 'approved');
    if (row.payProposal && !await careerPayProposal()?.approvedBy(ctx, { legalEntityId: row.legalEntityId, relationshipId: row.relationshipId,
      personIds: decisions.flatMap(({ actor }) => actor.personId ? [actor.personId] : []) })) throw careerRefused('pay_approval_required');
    const waivers = new Map<string, string>();
    for (const decision of decisions) {
      for (const line of (decision.comment ?? '').split('\n')) {
        const match = /^([\da-f-]{36}:\d+)\s+(.+)$/i.exec(line.trim());
        if (match?.[1] && match[2]?.trim()) waivers.set(match[1], match[2].trim());
      }
    }
    ids = await snapshot(ctx, row, result.caseId, 'decision', current, waivers);
  }
  let [saved] = await ctx.tx.update(n).set({ state, version: row.version + 1 }).where(scope(ctx, row.id)).returning();
  if (!saved) throw careerRefused('nomination_changed');
  if (state === 'approved') {
    if (!row.payload) throw careerRefused('promotion_payload_missing');
    const movement = await authorizeMovement(ctx, { payload: row.payload, authority: { kind: promotionAuthorityKind, ref: row.id }, origin: { area: 'career', ref: row.id } });
    [saved] = await ctx.tx.update(n).set({ movementId: movement.movementId }).where(scope(ctx, row.id)).returning();
    if (!saved) throw careerRefused('nomination_changed');
  }
  await audit(ctx, saved, state, ids);
  if (state === 'declined' || state === 'withdrawn') await retainClosedNomination(ctx, saved);
  await publish(ctx, promotionResolved, { subject: { kind: promotionKind, id: row.id }, legalEntityId: row.legalEntityId, data: { nominationId: row.id } });
}

export const promotionRequest = defineRequestType({ key: 'career.promotion', labelKey: 'huvela.career_promotions.title', subjectKind: promotionKind,
  facts: { self_nomination: 'boolean', has_pay_proposal: 'boolean', pay_approver: 'text' }, soleAuthority: false, defaultRoute: { fallback: hr, stages: [
    { key: 'line_manager', conditions: [{ fact: 'self_nomination', operator: 'eq', value: true }], approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'any' } },
    { key: 'next_manager', approvers: [{ kind: 'line_manager', level: 2 }], quorum: { kind: 'any' } },
    { key: 'hr', approvers: [hr], quorum: { kind: 'any' } },
    { key: 'compensation', conditions: [{ fact: 'has_pay_proposal', operator: 'eq', value: true }],
      approvers: [{ kind: 'profile_holders', profile: 'compensation.compensation_specialist', dataClass: 'compensation' }], quorum: { kind: 'any' } },
  ] }, onResolved: resolved });

export const promotionAuthority = {
  kind: promotionAuthorityKind,
  async verify(ctx: OperationContext, { ref }: { ref: string }) {
    if (!Id.is(ref)) return null;
    const [row] = await ctx.tx.select().from(n).where(scope(ctx, ref));
    if (!row?.payload || !row.revision || !row.caseId) return null;
    const state = await caseState(ctx, { caseId: row.caseId });
    const hash = authorityPayloadHash(row.payload);
    return { resolved: row.state === 'approved' && state?.state === 'approved' && row.revision === hash, revision: `${row.caseId}@${state?.round ?? 0}:${hash}`,
      relationshipId: row.relationshipId, types: ['job_change' as const], payloadHash: hash };
  },
};

async function requireNominator(ctx: OperationContext, row: Nomination) {
  if (row.nominatedBy === actorId(ctx)) {
    await nominateBy(ctx, await activeAnchor(ctx, row.relationshipId), row.origin === 'self');
  }
  else await authorize(ctx, { capability: promotionManage, subject: row, classes: ['employment'] });
}

export const withdrawNomination = defineCommand('career.withdrawNomination', async (ctx, raw: z.input<typeof withdrawInput>) => {
  const input = withdrawInput.parse(raw);
  const [candidate] = await ctx.tx.select().from(n).where(scope(ctx, input.nominationId));
  if (!candidate) throw careerMissing('career_promotion_nomination');
  await requireNominator(ctx, candidate);
  ctx.expectVersion(candidate.version);
  if (candidate.state !== 'draft' && candidate.state !== 'pending') throw careerRefused('nomination_not_open');
  if (candidate.state === 'pending' && candidate.caseId) {
    await cancelCase(ctx, { caseId: candidate.caseId, reason: input.reason });
    const [updated] = await ctx.tx.select().from(n).where(scope(ctx, candidate.id));
    if (!updated) throw careerRefused('nomination_changed');
    return { id: updated.id, state: updated.state, version: updated.version };
  }
  const row = await lock(ctx, candidate.id);
  if (row.state !== 'draft') throw careerRefused('nomination_not_open');
  const [saved] = await ctx.tx.update(n).set({ state: 'withdrawn', version: row.version + 1 }).where(scope(ctx, row.id)).returning();
  if (!saved) throw careerRefused('nomination_changed');
  await audit(ctx, saved, 'withdrawn', [], input.reason);
  await retainClosedNomination(ctx, saved);
  return { id: saved.id, state: saved.state, version: saved.version };
});

export const communicateNomination = defineCommand('career.communicateNomination', async (ctx, raw: z.input<typeof nominationInput>) => {
  const row = await lock(ctx, nominationInput.parse(raw).nominationId);
  if (row.origin === 'self') await authorize(ctx, { capability: promotionManage, subject: row, classes: ['employment'] });
  else await requireNominator(ctx, row);
  if (row.state !== 'approved' || !row.movementId) throw careerRefused('nomination_not_approved');
  return applyAuthorized(ctx, { movementId: row.movementId });
});

async function activePromotionCases(ctx: OperationContext) {
  const approvals = await pendingApprovals(ctx, {});
  return approvals.filter(entry => entry.requestType === promotionRequest.key).map(entry => entry.caseId);
}

export async function promotionApproverMembers(ctx: OperationContext) {
  const caseIds = await activePromotionCases(ctx);
  return sql`select ${n.id}, 'promotion_approver'::text, '-infinity'::date, null::date from ${n}
    where ${n.organizationId} = ${ctx.organization.id} and ${inArray(n.caseId, caseIds)}`;
}

export const nominations = defineQuery('career.nominations', async (ctx, input: { relationshipId?: Id; ownManagerOnly?: boolean }) => {
  const author = actorId(ctx);
  const pending = ctx.can(promotionNominate) ? await activePromotionCases(ctx) : [];
  const subject = { person: n.personId, relationship: n.relationshipId, legalEntity: n.legalEntityId, record: n.id };
  const read = (capability: typeof promotionManage | typeof promotionNominate) => readWithAccess(ctx, {
    capability, subjectKind: promotionKind, tables: n, subject,
    query: ({ where, select }) => ctx.tx.select({ id: n.id, state: n.state, caseId: n.caseId, movementId: n.movementId, version: n.version, origin: n.origin, nominatedBy: n.nominatedBy, ...select,
      relationshipId: n.relationshipId, targetJobId: n.targetJobId, date: n.date, justification: n.justification,
      ...(ctx.can('huvela.pay.view') ? { payProposal: n.payProposal } : {}) })
      .from(n).where(and(inOrganization(ctx, n), where, input.relationshipId ? eq(n.relationshipId, input.relationshipId) : undefined,
        input.ownManagerOnly
          ? and(eq(n.nominatedBy, author), eq(n.origin, 'manager'))
          : capability === promotionNominate ? or(eq(n.nominatedBy, author), inArray(n.caseId, pending)) : undefined)).orderBy(desc(n.date)).limit(100),
  });
  const managed = !input.ownManagerOnly && ctx.can(promotionManage) ? await read(promotionManage) : [];
  const involved = ctx.can(promotionNominate) ? await read(promotionNominate) : [];
  const managedIds = new Set(managed.map(row => row.id));
  return [...new Map([...involved, ...managed].filter(row => row.targetJobId).map(row => [row.id, row])).values()].map(({ nominatedBy, payProposal, ...row }) => ({ ...row,
    pay: payDisplay.safeParse(payProposal).data ?? null,
    canCommunicate: row.state === 'approved' && (managedIds.has(row.id) || (row.origin !== 'self' && nominatedBy === author)),
  }));
});

export const myNominations = defineQuery('career.myNominations', async (ctx, input: { relationshipId: Id }) => {
  const anchor = await activeAnchor(ctx, input.relationshipId);
  if (anchor.personId !== await linkedPersonOf(ctx) || !ctx.can(promotionNominate)) throw careerDenied();
  const settings = await policyOf(ctx);
  const rows = await readWithAccess(ctx, {
    capability: promotionNominate, subjectKind: promotionKind, tables: n, selfOnly: true,
    subject: { person: n.personId, relationship: n.relationshipId, legalEntity: n.legalEntityId, record: n.id },
    query: ({ where, select }) => ctx.tx.select({ id: n.id, state: n.state, date: n.date, justification: n.justification, version: n.version, ...select })
      .from(n).where(and(inOrganization(ctx, n), where, eq(n.personId, anchor.personId), eq(n.relationshipId, anchor.relationshipId),
        eq(n.origin, 'self'), eq(n.nominatedBy, actorId(ctx)))).orderBy(desc(n.date)).limit(100),
  });
  return { enabled: settings.enabled && settings.selfNomination, rows: rows.map(({ id, state, date, justification, version }) => ({
    id, state: state === 'approved' || state === 'declined' ? 'reviewed' as const : state, date, justification, version,
  })) };
});

export const teamNominations = defineQuery('career.teamNominations', async (ctx, input: { relationshipId: Id }) => {
  if (!ctx.can('huvela.team.use')) throw careerDenied();
  const anchor = await activeAnchor(ctx, input.relationshipId);
  if ((await careerLens(ctx, anchor.personId, anchor.relationshipId)).audience !== 'manager') throw careerDenied();
  if (!ctx.can(promotionNominate)) return { enabled: false, rows: [] };
  const rows = await nominations(ctx, { ...input, ownManagerOnly: true });
  return { enabled: (await policyOf(ctx)).enabled, rows: rows.map(({ id, date, state, justification, version, canCommunicate }) => ({ id, date, state, justification, version, canCommunicate })) };
});
