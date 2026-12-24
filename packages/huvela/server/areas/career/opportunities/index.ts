/**
 * Operation group `opportunities` of the `career` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/career/index.ts`), which lists one line per
 * group.
 */
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { linkedPersonOf, readWithAccess, scopesOf } from '../../../kernel/access';
import { type Resolution, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { defineEventType, publish } from '../../../kernel/outbox';
import { people, relationshipFacts } from '../../../kernel/people-port';
import { defineItemClock, trackItem } from '../../../kernel/privacy';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { openChecklist, openChecklistExists } from '../../../kernel/tasks';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { competencyVersionsById, observations, observe } from '../../competencies';
import { certificationStatus } from '../../learning';
import { facts, proposeMovement } from '../../people';
import { activeAnchor, authorizeSelf, careerDenied, careerMissing, careerRefused, careerSelf, careerToday, inOrganization } from '../profile/access';
import { careerProfile } from '../profile/schema';
import { careerInterestExpression as e, careerOpportunity as o, careerParticipation as p, opportunityKinds } from './schema';

export const opportunityHost = 'huvela.career.opportunities_host';
export const opportunityKind = defineSubjectKind('career_opportunity');
export const expressionKind = defineSubjectKind('career_interest_expression');
export const participationKind = defineSubjectKind('career_participation');
export const opportunityPublished = defineEventType('career.opportunity.published.v1', z.object({ opportunityId: Id.schema }));
export const participationChanged = defineEventType('career.participation.changed.v1', z.object({ participationId: Id.schema }));
export const participationReturnWork = defineWorkKind('career.participationReturnDue', z.object({ participationId: Id.schema }));
export const opportunitySelectionNotice = defineNotificationType({
  key: 'career.opportunity_selection', labelKey: 'huvela.career_opportunities.title', titleKey: 'huvela.career_opportunities.title',
  channels: ['in_app'], mandatory: false, sensitivity: 'sensitive', params: {}, link: () => '/huvela/me/career',
});
export const expressionRetention = defineItemClock({
  key: 'career.interest_expression', activity: 'career.opportunities', itemKind: expressionKind,
  triggers: [{ field: 'dispose_on', afterDays: 0 }],
  async dispose(ctx, { item }) {
    const [participation] = await ctx.tx.select({ id: p.id }).from(p).where(and(inOrganization(ctx, p), eq(p.expressionId, item.id))).limit(1);
    if (participation) await ctx.tx.update(e).set({ note: null, reason: null }).where(expressionWhere(ctx, item.id));
    else await ctx.tx.delete(e).where(expressionWhere(ctx, item.id));
  },
});
export const participationRetention = defineItemClock({
  key: 'career.participation', activity: 'career.opportunities', itemKind: participationKind,
  triggers: [{ field: 'dispose_on', afterDays: 0 }],
  async dispose(ctx, { item }) {
    const [removed] = await ctx.tx.delete(p).where(participationWhere(ctx, item.id)).returning({ expressionId: p.expressionId });
    if (removed) await ctx.tx.delete(e).where(expressionWhere(ctx, removed.expressionId));
  },
});
const text = z.string().trim().min(1).max(4000);
const idInput = z.object({ opportunityId: Id.schema });
export const opportunityPublishInput = idInput;
export const opportunitySaveInput = idInput.partial().extend({ hostRelationshipId: Id.schema, title: text.max(200), description: text, kind: z.enum(opportunityKinds),
  share: z.number().int().min(1).max(100), seats: z.number().int().min(1).max(1000), startsOn: LocalDate.schema, endsOn: LocalDate.schema, closesOn: LocalDate.schema,
  targetJobId: Id.schema.optional(), targetUnitId: Id.schema.optional(), place: text.optional(), legalEntityIds: z.array(Id.schema).max(100).default([]),
  competencyVersionIds: z.array(Id.schema).max(30).default([]), confidential: z.boolean().default(false), release: z.enum(['approval', 'notice']).optional() });
export const expressInput = idInput.extend({ relationshipId: Id.schema, note: text.optional() });
export const interestInput = z.object({ expressionId: Id.schema });
export const selectInput = interestInput.extend({ reason: text, notSelected: z.boolean().optional() });
export const completeInput = z.object({ participationId: Id.schema, statement: text, disagreement: z.boolean().optional() });
const opportunityWhere = (ctx: OperationContext, id: Id) => and(inOrganization(ctx, o), eq(o.id, id));
const expressionWhere = (ctx: OperationContext, id: Id) => and(inOrganization(ctx, e), eq(e.id, id));
const participationWhere = (ctx: OperationContext, id: Id) => and(inOrganization(ctx, p), eq(p.id, id));
type Opportunity = typeof o.$inferSelect;
type Participation = typeof p.$inferSelect;

async function lockOpportunity(ctx: CommandContext, id: Id) {
  const [row] = await ctx.tx.select().from(o).where(opportunityWhere(ctx, id)).for('update');
  if (!row) throw careerMissing('career_opportunity');
  return row;
}

async function requireHost(ctx: OperationContext, row: Opportunity) {
  if (!ctx.can(opportunityHost) || await linkedPersonOf(ctx) !== row.hostPersonId) throw careerDenied();
}

async function auditOpportunity(ctx: CommandContext, row: Opportunity, action: string) {
  await recordAuditEvent(ctx, { action: `career.opportunity.${action}`, subject: { kind: opportunityKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: o, id: row.id, fields: [o.hostPersonId, o.state, o.title, o.share, o.seats, o.startsOn, o.endsOn, o.closesOn, o.release, o.confidential, o.competencyVersionIds] }] });
}

async function auditExpression(ctx: CommandContext, row: typeof e.$inferSelect, action: string) {
  await recordAuditEvent(ctx, { action: `career.expression.${action}`, subject: { kind: expressionKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    changes: [{ table: e, id: row.id, fields: [e.personId, e.state, e.note, e.reason] }] });
}

async function retainExpression(ctx: CommandContext, row: typeof e.$inferSelect, opportunity: Opportunity) {
  await trackItem(ctx, { clock: expressionRetention, item: { kind: expressionKind, id: row.id }, legalEntityId: row.legalEntityId, personIds: [row.personId],
    fields: { dispose_on: LocalDate.addMonths(opportunity.closesOn, 12) } });
}

async function selectionNotice(ctx: CommandContext, row: typeof e.$inferSelect, manager?: Id) {
  await emit(ctx, { type: opportunitySelectionNotice, key: `${row.id}:${row.state}`, subject: { kind: expressionKind, id: row.id, personId: row.personId,
    relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, recipients: [{ personId: row.personId }, ...(manager ? [{ personId: manager }] : [])], params: {} });
}

async function auditParticipation(ctx: CommandContext, row: Participation, action: string) {
  await recordAuditEvent(ctx, { action: `career.participation.${action}`, subject: { kind: participationKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    changes: [{ table: p, id: row.id, fields: [p.personId, p.state, p.releaseCaseId, p.movementId, p.hostStatement, p.personStatement, p.disagreement] }] });
  await publish(ctx, participationChanged, { subject: { kind: participationKind, id: row.id }, legalEntityId: row.legalEntityId, data: { participationId: row.id } });
}

export const saveOpportunity = defineCommand('career.saveOpportunity', async (ctx, raw: z.input<typeof opportunitySaveInput>) => {
  const { opportunityId, release, ...input } = opportunitySaveInput.parse(raw);
  const host = await activeAnchor(ctx, input.hostRelationshipId);
  if (!ctx.can(opportunityHost) || await linkedPersonOf(ctx) !== host.personId) throw careerDenied();
  if (input.closesOn > input.startsOn || input.startsOn > input.endsOn || input.closesOn < careerToday(ctx)) throw careerRefused('invalid_opportunity_dates');
  const prior = opportunityId ? await lockOpportunity(ctx, opportunityId) : null;
  if (prior) {
    await requireHost(ctx, prior);
    if (prior.state !== 'draft') throw careerRefused('opportunity_not_draft');
  }
  ctx.expectVersion(prior?.version ?? 0);
  const competencyVersionIds = [...new Set(input.competencyVersionIds)];
  if ((await competencyVersionsById(ctx, competencyVersionIds)).size !== competencyVersionIds.length) throw careerMissing('competency_version');
  const values = { ...input, competencyVersionIds, release: release ?? (input.kind === 'shadowing' ? 'notice' : 'approval') as 'notice' | 'approval', hostPersonId: host.personId, legalEntityId: host.legalEntityId };
  const [row] = prior
    ? await ctx.tx.update(o).set({ ...values, version: prior.version + 1 }).where(opportunityWhere(ctx, prior.id)).returning()
    : await ctx.tx.insert(o).values({ ...values, organizationId: ctx.organization.id, state: 'draft' }).returning();
  if (!row) throw careerRefused('opportunity_changed');
  await auditOpportunity(ctx, row, 'saved');
  return row;
});

export const publishOpportunity = defineCommand('career.publishOpportunity', async (ctx, raw: z.input<typeof idInput>) => {
  const row = await lockOpportunity(ctx, idInput.parse(raw).opportunityId);
  await requireHost(ctx, row);
  ctx.expectVersion(row.version);
  if (row.state !== 'draft' || row.closesOn < careerToday(ctx)) throw careerRefused('opportunity_not_draft');
  const [saved] = await ctx.tx.update(o).set({ state: 'published', version: row.version + 1 }).where(opportunityWhere(ctx, row.id)).returning();
  if (!saved) throw careerRefused('opportunity_changed');
  await auditOpportunity(ctx, saved, 'published');
  await publish(ctx, opportunityPublished, { subject: { kind: opportunityKind, id: row.id }, legalEntityId: row.legalEntityId, data: { opportunityId: row.id } });
  return saved;
});

function visibleTo(row: Opportunity, legalEntityId: Id) {
  return (row.legalEntityIds.length === 0 || row.legalEntityIds.includes(legalEntityId)) && (!row.confidential || row.legalEntityIds.includes(legalEntityId));
}

export const expressInterest = defineCommand('career.expressInterest', async (ctx, raw: z.input<typeof expressInput>) => {
  const { opportunityId, relationshipId, note } = expressInput.parse(raw);
  const subject = await activeAnchor(ctx, relationshipId);
  await authorizeSelf(ctx, subject);
  const opportunity = await lockOpportunity(ctx, opportunityId);
  if (!visibleTo(opportunity, subject.legalEntityId) || opportunity.hostPersonId === subject.personId) throw careerDenied();
  if (opportunity.state !== 'published' || opportunity.closesOn < careerToday(ctx)) throw careerRefused('opportunity_not_open');
  const [row] = await ctx.tx.insert(e).values({ organizationId: ctx.organization.id, opportunityId, ...subject, note, state: 'submitted' }).onConflictDoNothing().returning();
  if (!row) throw careerRefused('expression_already_recorded');
  await auditExpression(ctx, row, 'submitted');
  return row;
});

export const withdrawInterest = defineCommand('career.withdrawInterest', async (ctx, raw: z.input<typeof interestInput>) => {
  const { expressionId } = interestInput.parse(raw);
  const [row] = await ctx.tx.select().from(e).where(expressionWhere(ctx, expressionId)).for('update');
  if (!row) throw careerMissing('career_interest_expression');
  await authorizeSelf(ctx, row);
  ctx.expectVersion(row.version);
  if (row.state !== 'submitted') throw careerRefused('expression_not_open');
  const [saved] = await ctx.tx.update(e).set({ state: 'withdrawn', version: row.version + 1 }).where(expressionWhere(ctx, row.id)).returning();
  if (!saved) throw careerRefused('expression_changed');
  await auditExpression(ctx, saved, 'withdrawn');
  return saved;
});

async function draftOutbound(ctx: CommandContext, row: Participation, opportunity: Opportunity) {
  if (!row.movementType) return null;
  const anchor = await facts(ctx, { relationshipId: row.relationshipId, date: row.startsOn });
  const assignment = anchor.groups.assignment;
  if (assignment?.state !== 'known' || !assignment.value || typeof assignment.value !== 'object') throw careerRefused('placement_unknown');
  const draft = await proposeMovement(ctx, { relationshipId: row.relationshipId, type: row.movementType, effectiveDate: row.startsOn,
    changes: { assignment: { ...assignment.value, ...(opportunity.targetJobId ? { jobId: opportunity.targetJobId } : {}), ...(opportunity.targetUnitId ? { unitId: opportunity.targetUnitId } : {}) } },
    origin: { area: 'career', ref: row.id } });
  return draft.id;
}

async function settleParticipation(ctx: CommandContext, row: Participation, opportunity: Opportunity, approved: boolean) {
  const movementId = approved ? await draftOutbound(ctx, row, opportunity) : null;
  const state = approved ? movementId ? 'proposed' : 'active' : 'cancelled';
  const [saved] = await ctx.tx.update(p).set({ state, movementId, version: row.version + 1 }).where(participationWhere(ctx, row.id)).returning();
  if (!saved) throw careerRefused('participation_changed');
  if (approved && opportunity.release === 'approval') {
    const [expression] = await ctx.tx.select().from(e).where(expressionWhere(ctx, row.expressionId));
    if (expression) await selectionNotice(ctx, expression);
  }
  if (!approved) {
    const [expression] = await ctx.tx.update(e).set({ state: 'not_selected', version: sql`${e.version} + 1` }).where(expressionWhere(ctx, row.expressionId)).returning();
    if (expression) {
      await auditExpression(ctx, expression, 'not_selected');
      await retainExpression(ctx, expression, opportunity);
      await selectionNotice(ctx, expression);
    }
    await ctx.tx.update(o).set({ state: 'selecting', version: sql`${o.version} + 1` }).where(opportunityWhere(ctx, opportunity.id));
  }
  await auditParticipation(ctx, saved, approved ? 'released' : 'release_declined');
  return saved;
}

async function released(ctx: CommandContext, result: Resolution) {
  const [candidate] = await ctx.tx.select().from(p).where(participationWhere(ctx, result.subject.id));
  if (!candidate) return;
  const opportunity = await lockOpportunity(ctx, candidate.opportunityId);
  const [row] = await ctx.tx.select().from(p).where(participationWhere(ctx, candidate.id)).for('update');
  if (!row || row.state !== 'proposed' || row.releaseCaseId !== result.caseId || row.movementId) return;
  await settleParticipation(ctx, row, opportunity, result.state === 'approved');
}

export const opportunityRelease = defineRequestType({ key: 'career.opportunity_release', labelKey: 'huvela.career_opportunities.release', subjectKind: participationKind,
  facts: {}, soleAuthority: false, defaultRoute: { stages: [{ key: 'line_manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } }], fallback: { kind: 'line_manager', level: 1 } },
  onResolved: released });

export const select = defineCommand('career.selectOpportunityInterest', async (ctx, raw: z.input<typeof selectInput>) => {
  const input = selectInput.parse(raw);
  const [candidate] = await ctx.tx.select().from(e).where(expressionWhere(ctx, input.expressionId));
  if (!candidate) throw careerMissing('career_interest_expression');
  const opportunity = await lockOpportunity(ctx, candidate.opportunityId);
  await requireHost(ctx, opportunity);
  const [row] = await ctx.tx.select().from(e).where(expressionWhere(ctx, candidate.id)).for('update');
  if (!row || row.state !== 'submitted') throw careerRefused('expression_not_open');
  ctx.expectVersion(row.version);
  if (!['published', 'selecting', 'filled'].includes(opportunity.state)) throw careerRefused('opportunity_not_open');
  const occupied = await ctx.tx.select({ id: p.id }).from(p).where(and(inOrganization(ctx, p), eq(p.opportunityId, opportunity.id), inArray(p.state, ['proposed', 'active', 'completed', 'ended_early']))).limit(opportunity.seats);
  if (!input.notSelected && occupied.length >= opportunity.seats) throw careerRefused('opportunity_full');
  const [expression] = await ctx.tx.update(e).set({ state: input.notSelected ? 'not_selected' : 'selected', reason: input.reason, version: row.version + 1 }).where(expressionWhere(ctx, row.id)).returning();
  if (!expression) throw careerRefused('expression_changed');
  await auditExpression(ctx, expression, expression.state);
  if (input.notSelected) {
    await retainExpression(ctx, expression, opportunity);
    await selectionNotice(ctx, expression);
    return { id: expression.id, state: 'not_selected' as const, version: expression.version, releaseCaseId: null };
  }
  const movementType = opportunity.targetUnitId ? 'transfer' : opportunity.share === 100 || opportunity.kind === 'rotation' ? 'job_change' : null;
  if (movementType && row.legalEntityId !== opportunity.legalEntityId) throw careerRefused('cross_entity_participation');
  if (movementType === 'job_change' && !opportunity.targetJobId) throw careerRefused('target_job_required');
  const [participation] = await ctx.tx.insert(p).values({ organizationId: ctx.organization.id, opportunityId: opportunity.id, expressionId: row.id,
    personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, movementType, startsOn: opportunity.startsOn, endsOn: opportunity.endsOn, share: opportunity.share, state: 'proposed' }).returning();
  if (!participation) throw careerRefused('participation_changed');
  const [updated] = await ctx.tx.update(o).set({ state: occupied.length + 1 === opportunity.seats ? 'filled' : 'selecting', version: opportunity.version + 1 }).where(opportunityWhere(ctx, opportunity.id)).returning();
  if (updated) await auditOpportunity(ctx, updated, 'selection_recorded');
  if (opportunity.release === 'notice') {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: row.relationshipId, on: careerToday(ctx) });
    const owner = manager.relationshipId ? await people(ctx).employment(ctx, { relationshipId: manager.relationshipId }) : null;
    await selectionNotice(ctx, expression, owner?.personId);
    return settleParticipation(ctx, participation, opportunity, true);
  }
  const pending = await openCase(ctx, { requestType: opportunityRelease.key, subject: { ...participation, kind: participationKind }, revision: String(participation.version), facts: {} });
  if (pending.status === 'not_coverable') throw careerRefused('release_not_coverable');
  const [saved] = await ctx.tx.update(p).set({ releaseCaseId: pending.caseId }).where(participationWhere(ctx, participation.id)).returning();
  if (!saved) throw careerRefused('participation_changed');
  await auditParticipation(ctx, saved, 'selected');
  return saved;
});

export const completeParticipation = defineCommand('career.completeParticipation', async (ctx, raw: z.input<typeof completeInput>) => {
  const input = completeInput.parse(raw);
  const actor = await linkedPersonOf(ctx);
  const [candidate] = await ctx.tx.select().from(p).where(participationWhere(ctx, input.participationId));
  if (!candidate || !actor) throw careerDenied();
  const opportunity = await lockOpportunity(ctx, candidate.opportunityId);
  const [row] = await ctx.tx.select().from(p).where(participationWhere(ctx, candidate.id)).for('update');
  if (!row) throw careerDenied();
  const host = actor === opportunity.hostPersonId;
  if (host) await requireHost(ctx, opportunity);
  else await authorizeSelf(ctx, row);
  ctx.expectVersion(row.version);
  if (row.state !== 'active' || careerToday(ctx) < row.startsOn) throw careerRefused('participation_not_active');
  const hostStatement = host ? input.statement : row.hostStatement;
  const personStatement = host ? row.personStatement : input.statement;
  const disagreement = host ? row.disagreement : input.disagreement ?? false;
  const state = hostStatement && personStatement && !disagreement ? 'completed' : 'active';
  const [saved] = await ctx.tx.update(p).set({ hostStatement, personStatement, disagreement, state, version: row.version + 1 }).where(participationWhere(ctx, row.id)).returning();
  if (!saved) throw careerRefused('participation_changed');
  await auditParticipation(ctx, saved, state === 'completed' ? 'completed' : 'statement_recorded');
  if (state === 'completed') {
    await trackItem(ctx, { clock: participationRetention, item: { kind: participationKind, id: saved.id }, legalEntityId: saved.legalEntityId,
      personIds: [saved.personId, opportunity.hostPersonId], fields: { dispose_on: LocalDate.addMonths(careerToday(ctx), 24) } });
    for (const competencyVersionId of opportunity.competencyVersionIds) {
      await observe(ctx, { personId: saved.personId, competencyVersionId, source: 'experience', ref: { kind: participationKind, id: saved.id }, observedOn: careerToday(ctx) });
    }
  }
  return saved;
});

export function hostMembers(ctx: OperationContext, actor: Id) {
  return sql`select ${e.id}, 'opportunity_host'::text, '-infinity'::date, null::date from ${e}
    join ${o} on ${o.id} = ${e.opportunityId} and ${o.organizationId} = ${e.organizationId}
    where ${o.organizationId} = ${ctx.organization.id} and ${o.hostPersonId} = ${actor}`;
}

export const opportunitiesIHost = defineQuery('career.opportunitiesIHost', async (ctx, _input: Record<string, never>) => {
  const actor = await linkedPersonOf(ctx);
  if (!actor || !ctx.can(opportunityHost)) return [];
  const rows = await ctx.tx.select().from(o).where(and(inOrganization(ctx, o), eq(o.hostPersonId, actor))).orderBy(o.closesOn, o.title).limit(100);
  const expressions = await readWithAccess(ctx, { capability: opportunityHost, subjectKind: expressionKind, tables: e,
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId, record: e.id },
    query: ({ where, select }) => ctx.tx.select({ id: e.id, opportunityId: e.opportunityId, state: e.state, version: e.version, note: e.note, personId: e.personId, ...select })
      .from(e).where(and(inOrganization(ctx, e), where, inArray(e.opportunityId, rows.map(row => row.id)))),
  });
  return rows.map(row => ({ ...row, expressions: expressions.filter(entry => entry.opportunityId === row.id) }));
});

export const opportunities = defineQuery('career.opportunities', async (ctx, input: { relationshipId?: Id }) => {
  const actor = await linkedPersonOf(ctx);
  if (!actor || !ctx.can(careerSelf)) return [];
  const anchors = await relationshipFacts(ctx, { ...(input.relationshipId ? { relationshipIds: [input.relationshipId] } : { personIds: [actor] }), on: careerToday(ctx) });
  const on = careerToday(ctx);
  const entities = anchors.filter(record => record.personId === actor && record.start <= on && (!record.end || record.end >= on)).map(record => record.legalEntityId);
  if (!entities.length) return [];
  const rows = await ctx.tx.select().from(o).where(and(inOrganization(ctx, o), eq(o.state, 'published'), gte(o.closesOn, careerToday(ctx)))).orderBy(o.closesOn, o.title).limit(100);
  return rows.filter(row => entities.some(entity => visibleTo(row, entity))).map(({ hostPersonId: _, ...row }) => row);
});

export const myOpportunityActivity = defineQuery('career.myOpportunityActivity', async (ctx, input: { relationshipId: Id }) => {
  const anchor = await activeAnchor(ctx, input.relationshipId);
  await authorizeSelf(ctx, anchor);
  const expressions = await readWithAccess(ctx, {
    capability: careerSelf, subjectKind: expressionKind, tables: e,
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId, record: e.id },
    query: ({ where, select }) => ctx.tx.select({ id: e.id, opportunityId: e.opportunityId, state: e.state, version: e.version,
      title: o.title, note: e.note, ...select }).from(e).innerJoin(o, and(eq(o.organizationId, e.organizationId), eq(o.id, e.opportunityId)))
      .where(and(inOrganization(ctx, e), where, eq(e.personId, anchor.personId), eq(e.relationshipId, anchor.relationshipId))).limit(100),
  });
  const participations = await readWithAccess(ctx, {
    capability: careerSelf, subjectKind: participationKind, tables: p,
    subject: { person: p.personId, relationship: p.relationshipId, legalEntity: p.legalEntityId, record: p.id },
    query: ({ where, select }) => ctx.tx.select({ id: p.id, opportunityId: p.opportunityId, state: p.state, version: p.version, title: o.title,
      hostStatement: p.hostStatement, personStatement: p.personStatement, disagreement: p.disagreement, ...select }).from(p)
      .innerJoin(o, and(eq(o.organizationId, p.organizationId), eq(o.id, p.opportunityId)))
      .where(and(inOrganization(ctx, p), where, eq(p.personId, anchor.personId), eq(p.relationshipId, anchor.relationshipId))).limit(100),
  });
  return { expressions, participations };
});

export const suggestedFor = defineQuery('career.suggestedFor', async (ctx, input: { personId: Id }) => {
  if (await linkedPersonOf(ctx) !== input.personId) throw careerDenied();
  const [profile] = await ctx.tx.select({ content: careerProfile.content }).from(careerProfile).where(and(inOrganization(ctx, careerProfile), eq(careerProfile.personId, input.personId)));
  const interests = profile?.content.interests.filter(interest => interest.state === 'active' && interest.target.kind === 'job') ?? [];
  const targets = new Set(interests.map(interest => interest.target.ref));
  return (await opportunities(ctx, {})).filter(row => row.targetJobId && targets.has(row.targetJobId)).map(row => ({ opportunity: row, reason: 'saved_interest' as const }));
});

const discoverInput = z.object({ jobId: Id.schema.optional(), competencyId: Id.schema.optional(), certificationCode: z.string().trim().min(1).max(120).optional() });

export const discover = defineQuery('career.discover', async (ctx, input: z.input<typeof discoverInput>) => {
  const { jobId, competencyId, certificationCode } = discoverInput.parse(input);
  const capability = 'huvela.career.discover';
  const grants = await scopesOf(ctx, { capability });
  if (!grants.scopes.length) throw careerDenied();
  if (!jobId && !competencyId && !certificationCode) throw careerRefused('discovery_criteria_required');
  const rows = await readWithAccess(ctx, { capability, subjectKind: 'career_profile', tables: careerProfile, logAllClasses: true,
    reason: `career.discover ${JSON.stringify({ jobId, competencyId, certificationCode })}`, subject: { person: careerProfile.personId, relationship: careerProfile.relationshipId, legalEntity: careerProfile.legalEntityId, record: careerProfile.id },
    query: ({ where, select }) => ctx.tx.select({ id: careerProfile.id, personId: careerProfile.personId, relationshipId: careerProfile.relationshipId, ...select }).from(careerProfile).where(and(where, inOrganization(ctx, careerProfile),
      grants.where({ legalEntity: careerProfile.legalEntityId }), sql`${careerProfile.reviewedAt} >= ${careerToday(ctx)}::date - interval '12 months'`,
      sql`${careerProfile.content}->'mobility'->>'discoverable' = 'true'`,
      jobId ? sql`${careerProfile.content}->'interests' @> ${JSON.stringify([{ state: 'active', target: { kind: 'job', ref: jobId } }])}::jsonb` : undefined)),
  });
  const grantIds = new Set(grants.scopes.map(grant => grant.grantId));
  const peopleIds: Id[] = [];
  for (const row of rows) {
    if (!row.personId || !row.relationshipId || (row.allowedBy.rule !== 'grant' && row.allowedBy.rule !== 'break_glass')) continue;
    const grantId = Id.schema.safeParse(row.allowedBy.id);
    if (!grantId.success || !grantIds.has(grantId.data)) continue;
    if (competencyId && !(await observations(ctx, { personId: row.personId })).observations.some(entry => entry.competencyId === competencyId)) continue;
    if (certificationCode) {
      const statuses = await certificationStatus(ctx, { relationshipId: row.relationshipId, date: careerToday(ctx), certificationCodes: [certificationCode] });
      if (!statuses.some(({ status }) => status === 'met' || status === 'expiring')) continue;
    }
    peopleIds.push(row.personId);
  }
  const names = await people(ctx).displayNames(ctx, { personIds: peopleIds, purpose: 'everyday' });
  return peopleIds.flatMap((personId) => {
    const name = names.get(personId);
    return name ? [{ personId, name }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 100);
});

export async function participationHistory(ctx: OperationContext, input: { relationshipIds: readonly Id[] }) {
  const rows = await ctx.tx.select({ id: p.id, relationshipId: p.relationshipId, date: p.startsOn }).from(p)
    .where(and(inOrganization(ctx, p), inArray(p.relationshipId, [...input.relationshipIds]), inArray(p.state, ['active', 'completed', 'ended_early'])));
  return rows.map(row => ({ ...row, dataClass: 'development' as const, floor: 'self' as const, titleKey: 'huvela.career_opportunities.participation' }));
}

export const activateParticipation = defineCommand('career.activateParticipation', async (ctx, input: { movementId: Id }) => {
  const [row] = await ctx.tx.select().from(p).where(and(inOrganization(ctx, p), eq(p.movementId, input.movementId))).for('update');
  if (!row || row.state !== 'proposed') return;
  const [saved] = await ctx.tx.update(p).set({ state: 'active', version: row.version + 1 }).where(participationWhere(ctx, row.id)).returning();
  if (!saved) return;
  await auditParticipation(ctx, saved, 'movement_applied');
  const planned = LocalDate.addDays(saved.endsOn, -14);
  const due = planned <= careerToday(ctx) ? ctx.clock.now() : Instant.startOfDay(planned, TimeZone.utc);
  await schedule(ctx, participationReturnWork, { subject: { kind: participationKind, id: saved.id }, key: saved.id, due, payload: { participationId: saved.id } });
});

export async function requestParticipationReturn(ctx: CommandContext, { participationId }: { participationId: Id }) {
  const [row] = await ctx.tx.select().from(p).where(participationWhere(ctx, participationId)).for('update');
  if (!row?.movementId || !['active', 'completed', 'ended_early'].includes(row.state)) return;
  const subject = { kind: participationKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId };
  const key = 'career.participation_return';
  if (await openChecklistExists(ctx, { templateKey: key, subject })) return;
  const owner = { kind: 'profile_holders', profile: 'hr_generalist' } as const;
  const titleKey = 'huvela.career_opportunities.return_task';
  const title = 'Review the current placement and draft the return Movement';
  await openChecklist(ctx, { subject, origin: { area: 'career', ref: row.id }, anchors: { planned_end: row.endsOn },
    definition: { key, name: title, nameKey: titleKey, fallback: owner, items: [{ key: 'draft_return', title, titleKey, owner, evidence: { kind: 'confirmation' } }] } });
}
