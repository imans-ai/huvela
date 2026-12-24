import { and, asc, desc, eq, getTableColumns, lte } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type Resolution, decideCase, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { Money } from '../../../kernel/quantities';
import { LocalDate } from '../../../kernel/time';
import { recordPlanAdhesion } from '../../pay';
import { activeDesignation } from '../../people';
import { evaluateOffers } from '../eligibility/eligibility';
import { plansOn } from '../plans/plans';
import { benefitsPlan } from '../plans/schema';
import { BENEFITS_ANALYST_PROFILE, MANAGE, SELF, VIEW, enrolmentKind, refuse } from '../shared';
import { transportOn } from '../transport/transport';
import { CHANGE_KINDS, CHANNELS, benefitsEnrolment, benefitsEnrolmentChange } from './schema';

type Row = typeof benefitsEnrolment.$inferSelect;
type Change = typeof benefitsEnrolmentChange.$inferSelect;
type Request = Pick<Row, 'relationshipId' | 'planId' | 'option' | 'channel'> & { date: LocalDate; quoteToken?: string; channelRef?: string; acceptanceId?: Id };
const choiceAuthority = Symbol('benefit choice hand-over');
const requestType = 'benefits.enrolment';
const anchorColumns = { person: benefitsEnrolment.personId, relationship: benefitsEnrolment.relationshipId, legalEntity: benefitsEnrolment.legalEntityId };
const subjectOf = ({ personId, legalEntityId, relationshipId }: Pick<Row, 'personId' | 'legalEntityId' | 'relationshipId'>) => ({ personId, legalEntityId, relationshipId });
const auditSubject = (row: Row) => ({ kind: enrolmentKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId });
const scoped = (ctx: OperationContext, id: Id) => and(eq(benefitsEnrolment.organizationId, ctx.organization.id), eq(benefitsEnrolment.id, id));

async function lockEnrolment(ctx: CommandContext, id: Id): Promise<Row> {
  const [row] = await ctx.tx.select().from(benefitsEnrolment).where(scoped(ctx, id)).for('update');
  if (!row) throw refuse('not_found', 'enrolment_not_found');
  return row;
}

export async function lastChange(ctx: OperationContext, id: Id, on?: LocalDate): Promise<Change | undefined> {
  const c = benefitsEnrolmentChange;
  const [row] = await ctx.tx.select().from(c).where(and(eq(c.organizationId, ctx.organization.id), eq(c.enrolmentId, id), on ? lte(c.from, on) : undefined))
    .orderBy(desc(c.from)).limit(1);
  return row;
}

export async function dependantCoverageOn(ctx: OperationContext, id: Id, on: LocalDate): Promise<ReadonlySet<Id>> {
  const c = benefitsEnrolmentChange;
  const changes = await ctx.tx.select({ kind: c.kind, designationId: c.designationId }).from(c)
    .where(and(eq(c.organizationId, ctx.organization.id), eq(c.enrolmentId, id), lte(c.from, on))).orderBy(asc(c.from));
  const covered = new Set<Id>();
  for (const { kind, designationId } of changes) {
    if (!designationId) continue;
    if (kind === 'dependant_add') covered.add(designationId);
    if (kind === 'dependant_remove') covered.delete(designationId);
  }
  return covered;
}

export const requestEnrolment = defineCommand('benefits.requestEnrolment', async (ctx, input: Request & { [choiceAuthority]?: true }) => {
  const from = LocalDate.parse(input.date);
  if (!CHANNELS.includes(input.channel) || (input.channelRef?.length ?? 0) > 200) throw refuse('invalid_input', 'invalid_enrolment');
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: from });
  if (!facts) throw refuse('not_found', 'relationship_not_found');
  const self = input.channel === 'self' || input.channel === 'choice';
  const subject = subjectOf(facts);
  // The choice adapter has already authorized the election or runs the locked deadline roster.
  // A symbol cannot be supplied by a client; all channel, offer and contribution checks still run.
  if (!input[choiceAuthority]) await authorize(ctx, { capability: self ? SELF : MANAGE, selfOnly: self, subject, classes: ['employment', 'payroll_financial'] });
  const org = ctx.organization.id;
  const [plan] = await ctx.tx.select({ id: benefitsPlan.id }).from(benefitsPlan)
    .where(and(eq(benefitsPlan.organizationId, org), eq(benefitsPlan.id, input.planId))).for('update');
  if (!plan) throw refuse('not_found', 'plan_not_found');
  const [offer] = await evaluateOffers(ctx, { ...input, date: from }, facts);
  const option = offer?.plan.terms.options.find(item => item.code === input.option);
  if (!offer?.eligible || !option) throw refuse('domain_rule_violated', 'not_eligible');
  if ((self && input.quoteToken !== offer.quoteToken) || (input.quoteToken && input.quoteToken !== offer.quoteToken)) {
    throw refuse('version_conflict', 'offer_changed');
  }
  const terms = offer.plan.terms;
  if ((self && terms.mode === 'hr_only') || (input.channel === 'automatic' && terms.mode !== 'automatic')) {
    throw refuse('no_access', 'enrolment_channel_unavailable');
  }
  const paid = !Money.parse(option.employee, terms.currency).isZero();
  const transport = offer.plan.kind === 'transport';
  if (transport && (offer.plan.regulatoryProfile !== 'transport_voucher' || !self || !input.acceptanceId || terms.counting !== 'planned_presential_days' || paid
    || (await transportOn(ctx, facts.relationshipId, from))?.state !== 'uses')) {
    throw refuse('domain_rule_violated', 'acceptance_required');
  }
  if (paid && (!self || !input.acceptanceId || terms.counting !== 'fixed_monthly')) {
    throw refuse('domain_rule_violated', 'acceptance_required');
  }
  const b = benefitsEnrolment;
  const [existing] = await ctx.tx.select().from(b).where(and(eq(b.organizationId, org), eq(b.relationshipId, input.relationshipId), eq(b.planId, plan.id)));
  if (existing && input[choiceAuthority] && existing.requestState === 'approved' && existing.from <= from) {
    const change = await lastChange(ctx, existing.id, from);
    if ((!change || change.participation === 'active') && (change?.option ?? existing.option) === input.option) {
      await recordAuditEvent(ctx, { action: 'benefits.enrolment.choice_retained', subject: auditSubject(existing) });
      return existing;
    }
  }
  if (existing) throw refuse('domain_rule_violated', 'enrolment_exists');
  const authorisationId = (paid || transport) && input.acceptanceId
    ? await recordPlanAdhesion(ctx, { relationshipId: input.relationshipId,
        planVersionId: terms.id, option: option.code, validFrom: from, amount: option.employee, currency: terms.currency, acceptanceId: input.acceptanceId,
        ...(transport ? { valuation: 'statutory_transport' } : {}) })
    : null;
  const needsApproval = Boolean(option.requiresApproval || offer.exception === 'include');
  const [row] = await ctx.tx.insert(b).values({ organizationId: org, ...subject, planId: plan.id, planVersionId: terms.id,
    from, option: option.code, channel: input.channel, channelRef: input.channelRef ?? null, authorisationId, requestState: needsApproval ? 'pending' : 'approved' }).returning();
  await recordAuditEvent(ctx, { action: 'benefits.enrolment.requested', subject: auditSubject(row!),
    changes: [{ table: b, id: row!.id, fields: [b.option, b.requestState, b.from, b.authorisationId] }] });
  if (!needsApproval) return row!;
  const requester = await linkedPersonOf(ctx);
  const opened = await openCase(ctx, { requestType, subject: { kind: enrolmentKind, id: row!.id, ...subject }, revision: `${row!.id}:1`,
    facts: { legal_entity: subject.legalEntityId }, excludedPersons: [...new Set([subject.personId, ...(requester ? [requester] : [])])] });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'approval_not_coverable');
  const [updated] = await ctx.tx.update(b).set({ approvalCaseId: opened.caseId }).where(scoped(ctx, row!.id)).returning();
  return updated!;
});

/** Composition-only adapter for an authorized election; the existing enrolment command owns the write. */
export function requestChoiceEnrolment(ctx: CommandContext, input: Omit<Request, 'channel'>) {
  return requestEnrolment(ctx, { ...input, channel: 'choice', [choiceAuthority]: true });
}

async function onResolved(ctx: CommandContext, result: Resolution): Promise<void> {
  const row = await lockEnrolment(ctx, result.subject.id);
  if (row.requestState !== 'pending' || row.approvalCaseId !== result.caseId || result.revision !== `${row.id}:${row.version}`) {
    throw refuse('version_conflict', 'enrolment_changed');
  }
  if (result.state === 'approved') {
    await authorize(ctx, { capability: MANAGE, subject: subjectOf(row), classes: ['employment', 'payroll_financial'] });
    const [facts] = await relationshipFacts(ctx, { relationshipIds: [row.relationshipId], on: row.from });
    const [offer] = facts ? await evaluateOffers(ctx, { relationshipId: row.relationshipId, planId: row.planId, date: row.from }, facts) : [];
    if (!offer?.eligible || offer.plan.terms.id !== row.planVersionId) throw refuse('version_conflict', 'offer_changed');
  }
  const state = result.state === 'approved' ? 'approved' : result.state === 'rejected' || result.state === 'returned' ? 'refused' : 'withdrawn';
  const b = benefitsEnrolment;
  await ctx.tx.update(b).set({ requestState: state, version: row.version + 1 }).where(scoped(ctx, row.id));
  await recordAuditEvent(ctx, { action: 'benefits.enrolment.decided', subject: auditSubject(row),
    changes: [{ table: b, id: row.id, fields: [{ column: b.requestState, from: row.requestState, to: state }] }] });
}

export const enrolmentRequestType = defineRequestType({
  key: requestType, labelKey: 'huvela.benefits.approval', subjectKind: enrolmentKind, facts: { legal_entity: 'legal_entity' }, soleAuthority: false,
  defaultRoute: { stages: [{ key: 'benefits_analyst', label: 'huvela.benefits.approval',
    approvers: [{ kind: 'profile_holders', profile: BENEFITS_ANALYST_PROFILE, dataClass: 'payroll_financial' }],
    quorum: { kind: 'any' }, due: { amount: 3, unit: 'business_days' } }],
  fallback: { kind: 'profile_holders', profile: BENEFITS_ANALYST_PROFILE, dataClass: 'payroll_financial' }, expiry: { amount: 30, unit: 'calendar_days' } },
  link: () => '/huvela/benefits/enrolments', onResolved,
});

export const decideEnrolment = defineCommand('benefits.decideEnrolment', async (ctx, input: { enrolmentId: Id; caseVersion: number; outcome: 'approved' | 'rejected'; comment?: string }) => {
  // The approval kernel locks the case first; its effect then locks and versions the enrolment.
  const [row] = await ctx.tx.select().from(benefitsEnrolment).where(scoped(ctx, input.enrolmentId));
  if (!row) throw refuse('not_found', 'enrolment_not_found');
  await authorize(ctx, { capability: MANAGE, subject: subjectOf(row), classes: ['employment', 'payroll_financial'] });
  ctx.expectVersion(row.version);
  if (row.requestState !== 'pending' || !row.approvalCaseId) throw refuse('domain_rule_violated', 'enrolment_not_pending');
  await decideCase(ctx, { caseId: row.approvalCaseId, outcome: input.outcome, comment: input.comment ?? null }, { expectedVersion: input.caseVersion });
  const [decided] = await ctx.tx.select().from(benefitsEnrolment).where(scoped(ctx, row.id));
  return decided!;
});

export const requestChange = defineCommand('benefits.requestChange', async (ctx, input: {
  enrolmentId: Id; kind: Change['kind']; date: LocalDate; reason: string; option?: string; designationId?: Id;
}) => {
  const date = LocalDate.parse(input.date);
  const reason = input.reason.trim();
  if (!reason || reason.length > 1000 || !CHANGE_KINDS.includes(input.kind)) throw refuse('invalid_input', 'invalid_enrolment_change');
  const row = await lockEnrolment(ctx, input.enrolmentId);
  const dependantChange = input.kind === 'dependant_add' || input.kind === 'dependant_remove';
  await authorize(ctx, { capability: MANAGE, subject: subjectOf(row), classes: dependantChange ? ['employment', 'payroll_financial', 'personal_identity'] : ['employment', 'payroll_financial'] });
  ctx.expectVersion(row.version);
  const prior = await lastChange(ctx, row.id);
  const state = prior?.participation ?? 'active';
  if (row.requestState !== 'approved' || date < row.from || (prior && date <= prior.from) || state === 'ended'
    || (input.kind === 'suspend' && state !== 'active') || (input.kind === 'resume' && state !== 'suspended')) {
    throw refuse('domain_rule_violated', 'enrolment_change_not_allowed');
  }
  let option = prior?.option ?? row.option;
  const designationId = input.designationId ?? null;
  if (dependantChange !== Boolean(designationId)) throw refuse('invalid_input', 'invalid_designation');
  if (designationId) {
    const covered = await dependantCoverageOn(ctx, row.id, date);
    if (covered.has(designationId) !== (input.kind === 'dependant_remove')) throw refuse('domain_rule_violated', 'invalid_designation_change');
    if (input.kind === 'dependant_add') {
      const [plan] = await plansOn(ctx, { planId: row.planId, legalEntityId: row.legalEntityId, date });
      if (plan?.kind !== 'health' && plan?.kind !== 'childcare') throw refuse('invalid_input', 'invalid_designation');
      if (!(await activeDesignation(ctx, { id: designationId, ...subjectOf(row), purpose: `benefits.${plan.kind}`, on: date }))) {
        throw refuse('invalid_input', 'invalid_designation');
      }
    }
  }
  if (input.kind === 'option_change' || input.kind === 'resume') {
    const [facts] = await relationshipFacts(ctx, { relationshipIds: [row.relationshipId], on: date });
    const [offer] = facts ? await evaluateOffers(ctx, { relationshipId: row.relationshipId, planId: row.planId, date }, facts) : [];
    const selected = offer?.plan.terms.options.find(item => item.code === (input.kind === 'option_change' ? input.option : option));
    if (!offer?.eligible || !selected || selected.requiresApproval || offer.exception || !Money.parse(selected.employee, offer.plan.terms.currency).isZero()) {
      throw refuse('domain_rule_violated', 'option_requires_request');
    }
    option = selected.code;
  }
  const participation = input.kind === 'suspend' ? 'suspended' : input.kind === 'resume' ? 'active' : input.kind === 'end' ? 'ended' : state;
  const c = benefitsEnrolmentChange;
  const [change] = await ctx.tx.insert(c).values({ organizationId: ctx.organization.id, enrolmentId: row.id, from: date, kind: input.kind, participation, option, reason, designationId }).returning();
  await ctx.tx.update(benefitsEnrolment).set({ version: row.version + 1 }).where(scoped(ctx, row.id));
  await recordAuditEvent(ctx, { action: 'benefits.enrolment.changed', subject: auditSubject(row), changes: [{ table: c, id: change!.id, fields: [c.kind, c.from, c.reason, c.designationId] },
    { table: benefitsEnrolment, id: row.id, fields: [benefitsEnrolment.version] }] });
  return { ...change!, version: row.version + 1 };
});

export const enrolments = defineQuery('benefits.enrolments', async (ctx, input: { relationshipId: Id; date: LocalDate; self?: boolean }) => {
  const b = benefitsEnrolment;
  const date = LocalDate.parse(input.date);
  const rows = await readWithAccess(ctx, { capability: input.self ? SELF : VIEW, selfOnly: input.self ?? false, subject: anchorColumns, subjectKind: enrolmentKind, tables: b,
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(b), ...select }).from(b)
      .where(and(eq(b.organizationId, ctx.organization.id), eq(b.relationshipId, input.relationshipId), where)).orderBy(b.id),
  });
  return Promise.all(rows.map(async (row) => {
    // Do not infer a hidden financial field from the Enrolment Change history.
    if (row.requestState === undefined || !row.from) return row;
    const change = await lastChange(ctx, row.id, date);
    const participation = row.requestState !== 'approved' ? null : row.from > date ? 'scheduled' : change?.participation ?? 'active';
    return { ...row, participation, option: change?.option ?? row.option };
  }));
});
