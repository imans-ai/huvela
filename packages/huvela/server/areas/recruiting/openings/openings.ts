/**
 * Openings: one selection process drawing from exactly one authorised requisition, with its hiring
 * team, its own stages and its Selection Criteria.
 *
 * - `openOpening` copies a Pipeline Template's stages onto the Opening, names the requisition's
 *   hiring manager and the actor (the lead recruiter) as its team, and opens it. A requisition has
 *   one live Opening at a time; a confidential Opening needs a Grant for confidential Openings.
 * - `changeTeam` sends the whole team from an effective date (default today), superseding later
 *   edits. Membership and lead changes are dated. Nobody joins through the team rule itself: only
 *   a holder of `huvela.recruiting.manage` whose Grant reaches the Opening changes it.
 * - `saveStages` adds, renames, reorders and retires stages, never changing a stage's kind; each
 *   edit raises the pipeline revision. `saveCriteria` replaces the criteria, retiring the ones left
 *   out, after the Country Pack's requirement check (a `block` finding refuses them).
 * - `pauseOpening`, `resumeOpening`, `closeOpening`, `cancelOpening`, each with its reason where the
 *   log asks for one.
 *
 * Events `recruiting.opening.opened.v1` and `.closed.v1`, never for a confidential Opening.
 */
import { and, asc, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { nextNumber } from '../../../kernel/numbering';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { ensureDigest } from '../candidacies/digest';
import { STAGE_KINDS, type StageKind } from '../configuration/domain/model';
import { actorId, groupErrors, text } from '../configuration/errors';
import { CONFIDENTIAL_VIEW, RECRUITING_MANAGE, recruitingToday } from '../configuration/kinds';
import { settingsOf } from '../configuration/settings';
import { type TemplateStageInput, checkedStages, pipelineTemplate } from '../configuration/templates';
import { findRequisition } from '../requisitions/requisitions';
import { covers, grantScopes } from '../requisitions/scope';
import {
  CRITERION_KINDS, type CriterionKind, DECISION_RIGHTS, type DecisionRight, MAX_CRITERIA, type MemberLine, type OpeningState, TEAM_ROLES, canMove, isLive, stagePlan, teamChange, teamProblem,
} from './domain/model';
import { openingClosed, openingOpened } from './events';
import { openingKind, openingSeries } from './kinds';
import { type RequirementFinding, competencyCatalogue, selectionRulesPort } from './ports';
import { AFFIRMATIVE_MODES, recruitingOpening, recruitingOpeningMember, recruitingOpeningStage, recruitingSelectionCriterion } from './schema';

const { refuse, notFound, noPermission } = groupErrors('openings');

export type OpeningRow = typeof recruitingOpening.$inferSelect;
export type MemberRow = typeof recruitingOpeningMember.$inferSelect;
export type StageRow = typeof recruitingOpeningStage.$inferSelect;
export type CriterionRow = typeof recruitingSelectionCriterion.$inferSelect;

export interface OpeningResult {
  readonly id: Id;
  readonly number: string;
  readonly state: OpeningState;
  readonly pipelineRevision: number;
  readonly version: number;
}

const resultOf = (row: OpeningRow): OpeningResult => ({ id: row.id, number: row.number, state: row.state, pipelineRevision: row.pipelineRevision, version: row.version });
const subjectOf = (row: Pick<OpeningRow, 'id' | 'legalEntityId'>) => ({ kind: openingKind, id: row.id, legalEntityId: row.legalEntityId });

// ---------------------------------------------------------------------------------------------
// Rows

export async function findOpening(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<OpeningRow> {
  const query = ctx.tx.select().from(recruitingOpening).where(and(eq(recruitingOpening.organizationId, ctx.organization.id), eq(recruitingOpening.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('opening');
  return row;
}

/** The memberships in force on a date (default today), by Opening. */
export async function currentMembers(ctx: OperationContext, openingIds: readonly Id[], on: LocalDate = recruitingToday(ctx)): Promise<MemberRow[]> {
  if (openingIds.length === 0) return [];
  const rows = await ctx.tx.select().from(recruitingOpeningMember)
    .where(and(eq(recruitingOpeningMember.organizationId, ctx.organization.id), inArray(recruitingOpeningMember.openingId, [...openingIds])))
    .orderBy(asc(recruitingOpeningMember.validFrom));
  return rows.filter(row => !LocalDate.isAfter(row.validFrom, on) && (row.validTo === null || LocalDate.isAfter(row.validTo, on)));
}

export async function liveStages(ctx: OperationContext, openingIds: readonly Id[]): Promise<StageRow[]> {
  if (openingIds.length === 0) return [];
  return ctx.tx.select().from(recruitingOpeningStage)
    .where(and(eq(recruitingOpeningStage.organizationId, ctx.organization.id), inArray(recruitingOpeningStage.openingId, [...openingIds]), isNull(recruitingOpeningStage.retiredAt)))
    .orderBy(asc(recruitingOpeningStage.ordinal));
}

export async function liveCriteria(ctx: OperationContext, openingIds: readonly Id[]): Promise<CriterionRow[]> {
  if (openingIds.length === 0) return [];
  return ctx.tx.select().from(recruitingSelectionCriterion)
    .where(and(eq(recruitingSelectionCriterion.organizationId, ctx.organization.id), inArray(recruitingSelectionCriterion.openingId, [...openingIds]), isNull(recruitingSelectionCriterion.retiredAt)))
    .orderBy(asc(recruitingSelectionCriterion.ordinal));
}

async function update(ctx: CommandContext, row: OpeningRow, values: Partial<typeof recruitingOpening.$inferInsert>): Promise<OpeningRow> {
  const [updated] = await ctx.tx.update(recruitingOpening).set({ ...values, version: row.version + 1 })
    .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), eq(recruitingOpening.id, row.id))).returning();
  return updated!;
}

/** A stage setting changed, so advance the Opening version that guards its editing commands. */
export const touchOpening = (ctx: CommandContext, row: OpeningRow): Promise<OpeningRow> => update(ctx, row, {});

async function audit(ctx: CommandContext, row: OpeningRow, action: string, changes: readonly AuditChange[], reason?: string | null): Promise<void> {
  await recordAuditEvent(ctx, {
    action: `recruiting.opening.${action}`,
    subject: subjectOf(row),
    ...(reason ? { reason } : {}),
    changes,
  });
}

/** The actor manages Openings at this place: `huvela.recruiting.manage` inside a Grant (and the confidential capability for a confidential one). */
export async function requireOpeningManager(ctx: OperationContext, place: { legalEntityId: Id; unitId: Id; confidential: boolean }): Promise<void> {
  if (!ctx.can(RECRUITING_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  if (!covers(await grantScopes(ctx, RECRUITING_MANAGE), place)) throw refuse('no_access', 'outside_your_grants');
  if (place.confidential && !covers(await grantScopes(ctx, CONFIDENTIAL_VIEW), place)) throw refuse('no_access', 'confidential_needs_grant', ['confidential']);
}

/** An Opening the actor manages, locked; `not_found` when it is not theirs to manage, so a confidential one is never revealed. */
export async function managedOpening(ctx: CommandContext, id: Id): Promise<OpeningRow> {
  if (!ctx.can(RECRUITING_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  const row = await findOpening(ctx, id, { lock: true });
  ctx.expectVersion(row.version);
  try {
    await requireOpeningManager(ctx, row);
  }
  catch (error) {
    if (row.confidential) throw notFound('opening');
    throw error;
  }
  return row;
}

// ---------------------------------------------------------------------------------------------
// Team

async function checkMembers(ctx: OperationContext, members: readonly MemberLine[], on = recruitingToday(ctx)): Promise<void> {
  for (const [index, member] of members.entries()) {
    if (!(TEAM_ROLES as readonly string[]).includes(member.role)) throw refuse('invalid_input', 'role_invalid', ['members', String(index), 'role']);
  }
  const problem = teamProblem(members);
  if (problem) throw refuse('invalid_input', problem, ['members']);
  for (const [index, personId] of [...new Set(members.map(member => member.personId))].entries()) {
    if ((await people(ctx).relationshipsOf(ctx, { personId, on })).length === 0) throw refuse('invalid_input', 'member_not_working', ['members', String(index), 'personId']);
  }
}

async function startMembers(ctx: CommandContext, openingId: Id, members: readonly (MemberLine & { validTo?: LocalDate })[], on = recruitingToday(ctx)): Promise<MemberRow[]> {
  if (members.length === 0) return [];
  return ctx.tx.insert(recruitingOpeningMember).values(members.map(member => ({
    organizationId: ctx.organization.id,
    openingId,
    personId: member.personId,
    role: member.role,
    lead: member.lead,
    validFrom: on,
    validTo: member.validTo ?? null,
    addedBy: actorId(ctx),
  }))).returning();
}

/** Replaces the whole team from `on` onward, superseding any later changes. */
async function writeTeam(ctx: CommandContext, row: OpeningRow, members: readonly MemberLine[], on = recruitingToday(ctx)): Promise<OpeningRow> {
  if (!isLive(row.state)) throw refuse('domain_rule_violated', 'opening_ended');
  if (LocalDate.isBefore(on, recruitingToday(ctx))) throw refuse('invalid_input', 'effective_date_past', ['effectiveOn']);
  await checkMembers(ctx, members, on);
  const scope = and(eq(recruitingOpeningMember.organizationId, ctx.organization.id), eq(recruitingOpeningMember.openingId, row.id));
  const activeOrFuture = await ctx.tx.select().from(recruitingOpeningMember).where(and(scope,
    or(isNull(recruitingOpeningMember.validTo), gt(recruitingOpeningMember.validTo, on)),
  ));
  const current = activeOrFuture.filter(member => !LocalDate.isAfter(member.validFrom, on));
  const change = teamChange(current, members);
  const relead = new Map(change.relead.map(item => [item.id, item.lead]));
  const end = new Set([...change.end, ...relead.keys()]);
  const start = [...change.start];
  const changes: AuditChange[] = [];
  for (const member of activeOrFuture) {
    const { id } = member;
    const where = and(scope, eq(recruitingOpeningMember.id, id));
    const lead = relead.get(id);
    if (lead !== undefined) start.push({ personId: member.personId, role: member.role, lead });
    // Cancel later rows and drop empty intervals. An unchanged membership continues indefinitely.
    if (LocalDate.isAfter(member.validFrom, on) || (member.validFrom === on && end.has(id))) {
      await ctx.tx.delete(recruitingOpeningMember).where(where);
      changes.push({ table: recruitingOpeningMember, id, fields: [{ column: recruitingOpeningMember.validFrom, from: member.validFrom }] });
    }
    else {
      const validTo = end.has(id) ? on : null;
      if (validTo === member.validTo) continue;
      await ctx.tx.update(recruitingOpeningMember).set({ validTo }).where(where);
      changes.push({ table: recruitingOpeningMember, id, fields: [{ column: recruitingOpeningMember.validTo, to: validTo }] });
    }
  }
  for (const started of await startMembers(ctx, row.id, start, on)) {
    changes.push({ table: recruitingOpeningMember, id: started.id, fields: [
      recruitingOpeningMember.personId,
      { column: recruitingOpeningMember.role, to: started.role },
      { column: recruitingOpeningMember.lead, to: started.lead },
      { column: recruitingOpeningMember.validFrom, to: on },
    ] });
    if (started.lead) await ensureDigest(ctx, { personId: started.personId, legalEntityId: row.legalEntityId }, on);
  }
  const updated = await update(ctx, row, {});
  await audit(ctx, updated, 'team_changed', changes);
  return updated;
}

/** Names interviewers without replacing any scheduled team changes. The caller locks the Opening. */
export async function addInterviewers(ctx: CommandContext, row: OpeningRow, personIds: readonly Id[]): Promise<void> {
  const on = recruitingToday(ctx);
  const current = await currentMembers(ctx, [row.id], on);
  const added = [...new Set(personIds)]
    .filter(personId => !current.some(member => member.personId === personId))
    .map(personId => ({ personId, role: 'interviewer' as const, lead: false }));
  if (added.length === 0) return;
  if (!isLive(row.state)) throw refuse('domain_rule_violated', 'opening_ended');
  await checkMembers(ctx, [...current, ...added], on);
  const later = await ctx.tx.select().from(recruitingOpeningMember).where(and(
    eq(recruitingOpeningMember.organizationId, ctx.organization.id),
    eq(recruitingOpeningMember.openingId, row.id),
    eq(recruitingOpeningMember.role, 'interviewer'),
    inArray(recruitingOpeningMember.personId, added.map(member => member.personId)),
    gt(recruitingOpeningMember.validFrom, on),
  )).orderBy(asc(recruitingOpeningMember.validFrom));
  const started = await startMembers(ctx, row.id, added.map((member) => {
    const next = later.find(entry => entry.personId === member.personId);
    return next ? { ...member, validTo: next.validFrom } : member;
  }), on);
  const updated = await update(ctx, row, {});
  await audit(ctx, updated, 'team_changed', started.map(({ id }) => ({
    table: recruitingOpeningMember,
    id,
    fields: [recruitingOpeningMember.personId, { column: recruitingOpeningMember.role, to: 'interviewer' }],
  })));
}

// ---------------------------------------------------------------------------------------------
// Stages and criteria

export interface StageInput extends TemplateStageInput {
  /** An existing stage of the Opening; absent: a new one. */
  readonly id?: Id | null;
}

/** Applies an edited list of stages; the command and `openOpening` come here. */
export async function writeStages(ctx: CommandContext, row: OpeningRow, stages: readonly StageInput[]): Promise<OpeningRow> {
  if (!isLive(row.state)) throw refuse('domain_rule_violated', 'opening_ended');
  const lines = checkedStages(stages);
  const current = await liveStages(ctx, [row.id]);
  const plan = stagePlan(current, stages);
  if ('refused' in plan) throw refuse('invalid_input', plan.refused, ['stages', String(plan.index)]);
  const of = ctx.organization.id;
  const changes: AuditChange[] = [];
  const now = ctx.clock.now();
  for (const id of plan.retire) {
    await ctx.tx.update(recruitingOpeningStage).set({ retiredAt: now }).where(and(eq(recruitingOpeningStage.organizationId, of), eq(recruitingOpeningStage.id, id)));
    changes.push({ table: recruitingOpeningStage, id, fields: [{ column: recruitingOpeningStage.retiredAt }] });
  }
  for (const keep of plan.keep) {
    const line = lines[keep.index]!;
    await ctx.tx.update(recruitingOpeningStage).set({ name: line.name, ordinal: keep.index, expectedDays: line.expectedDays })
      .where(and(eq(recruitingOpeningStage.organizationId, of), eq(recruitingOpeningStage.id, keep.id)));
    changes.push({ table: recruitingOpeningStage, id: keep.id, fields: [{ column: recruitingOpeningStage.name, to: line.name }, { column: recruitingOpeningStage.ordinal, to: keep.index }] });
  }
  for (const index of plan.add) {
    const line = lines[index]!;
    const [added] = await ctx.tx.insert(recruitingOpeningStage).values({ organizationId: of, openingId: row.id, kind: line.kind, name: line.name, ordinal: index, expectedDays: line.expectedDays }).returning();
    changes.push({ table: recruitingOpeningStage, id: added!.id, fields: [{ column: recruitingOpeningStage.kind, to: line.kind }, { column: recruitingOpeningStage.name, to: line.name }] });
  }
  const updated = await update(ctx, row, { pipelineRevision: row.pipelineRevision + (current.length === 0 ? 0 : 1) });
  await audit(ctx, updated, 'stages_saved', [{ table: recruitingOpening, id: row.id, fields: [{ column: recruitingOpening.pipelineRevision, from: row.pipelineRevision, to: updated.pipelineRevision }] }, ...changes]);
  return updated;
}

export interface CriterionInput {
  readonly id?: Id | null;
  readonly name: string;
  readonly description?: string | null;
  readonly kind: CriterionKind;
  readonly monthsInActivity?: number | null;
  readonly competencyId?: Id | null;
}

export interface CriteriaResult extends OpeningResult {
  /** The Country Pack's findings that do not refuse the criteria. */
  readonly warnings: readonly RequirementFinding[];
}

/** Replaces the Opening's criteria; the command and the demo come here. */
export async function writeCriteria(ctx: CommandContext, row: OpeningRow, criteria: readonly CriterionInput[]): Promise<CriteriaResult> {
  if (!isLive(row.state)) throw refuse('domain_rule_violated', 'opening_ended');
  if (criteria.length > MAX_CRITERIA) throw refuse('invalid_input', 'criteria_too_many', ['criteria']);
  const lines = criteria.map((criterion, index) => {
    const name = text(criterion.name);
    if (name === null || name.length > 160) throw refuse('invalid_input', 'criterion_name_required', ['criteria', String(index), 'name']);
    if (!(CRITERION_KINDS as readonly string[]).includes(criterion.kind)) throw refuse('invalid_input', 'criterion_kind_invalid', ['criteria', String(index), 'kind']);
    const months = criterion.monthsInActivity ?? null;
    if (months !== null && (criterion.kind !== 'requirement' || !Number.isInteger(months) || months < 1 || months > 600)) {
      throw refuse('invalid_input', 'months_in_activity_invalid', ['criteria', String(index), 'monthsInActivity']);
    }
    return { ...criterion, name, description: text(criterion.description), monthsInActivity: months, competencyId: criterion.competencyId ?? null };
  });
  const country = (await getLegalEntity(ctx, { id: row.legalEntityId })).country;
  const findings = portFor({ country }, selectionRulesPort, recruitingToday(ctx)).validateRequirements(lines.map(line => ({ name: line.name, kind: line.kind, monthsInActivity: line.monthsInActivity })));
  const blocked = findings.find(finding => finding.severity === 'block');
  if (blocked) throw refuse('invalid_input', 'requirement_blocked', ['criteria', String(blocked.index), 'monthsInActivity'], { finding: blocked.code, reference: blocked.legalReference ?? '' });
  const wanted = lines.flatMap(line => (line.competencyId ? [line.competencyId] : []));
  const catalogue = wanted.length > 0 ? await competencyCatalogue(ctx) : [];
  if (catalogue === null) throw refuse('invalid_input', 'competencies_unavailable', ['criteria']);
  const byId = new Map(catalogue.map(item => [item.id, item]));
  const of = ctx.organization.id;
  const current = await liveCriteria(ctx, [row.id]);
  const kept = new Set(lines.flatMap(line => (line.id ? [line.id] : [])));
  const now = ctx.clock.now();
  const changes: AuditChange[] = [];
  for (const existing of current.filter(item => !kept.has(item.id))) {
    await ctx.tx.update(recruitingSelectionCriterion).set({ retiredAt: now }).where(and(eq(recruitingSelectionCriterion.organizationId, of), eq(recruitingSelectionCriterion.id, existing.id)));
    changes.push({ table: recruitingSelectionCriterion, id: existing.id, fields: [{ column: recruitingSelectionCriterion.retiredAt }] });
  }
  for (const [ordinal, line] of lines.entries()) {
    const competency = line.competencyId ? byId.get(line.competencyId) : undefined;
    if (line.competencyId && !competency) throw refuse('invalid_input', 'competency_unknown', ['criteria', String(ordinal), 'competencyId']);
    const values = {
      name: line.name,
      description: line.description,
      kind: line.kind,
      monthsInActivity: line.monthsInActivity,
      competencyId: competency?.id ?? null,
      competencyLabel: competency?.label ?? null,
      competencyVersion: competency?.version ?? null,
      ordinal,
    };
    if (line.id) {
      if (!current.some(item => item.id === line.id)) throw refuse('invalid_input', 'criterion_unknown', ['criteria', String(ordinal)]);
      await ctx.tx.update(recruitingSelectionCriterion).set(values).where(and(eq(recruitingSelectionCriterion.organizationId, of), eq(recruitingSelectionCriterion.id, line.id)));
      changes.push({ table: recruitingSelectionCriterion, id: line.id, fields: [{ column: recruitingSelectionCriterion.name, to: line.name }, { column: recruitingSelectionCriterion.kind, to: line.kind }] });
    }
    else {
      const [added] = await ctx.tx.insert(recruitingSelectionCriterion).values({ organizationId: of, openingId: row.id, ...values }).returning();
      changes.push({ table: recruitingSelectionCriterion, id: added!.id, fields: [{ column: recruitingSelectionCriterion.name, to: line.name }, { column: recruitingSelectionCriterion.kind, to: line.kind }] });
    }
  }
  const updated = await update(ctx, row, {});
  await audit(ctx, updated, 'criteria_saved', changes);
  return { ...resultOf(updated), warnings: findings };
}

// ---------------------------------------------------------------------------------------------
// Opening

export interface OpenOpeningInput {
  readonly requisitionId: Id;
  /** Default: the requisition's title. */
  readonly title?: string | null;
  readonly templateId: Id;
  readonly confidential?: boolean;
  readonly identityHiddenUntil?: StageKind | null;
  readonly affirmativeMode?: (typeof AFFIRMATIVE_MODES)[number];
  readonly targetGroups?: readonly string[];
  /** The team beyond the lead recruiter (the actor) and the requisition's hiring manager. */
  readonly members?: readonly MemberLine[];
}

/** Opens an Opening on an authorised requisition; the command (after its access check) and the demo come here. */
export async function writeOpening(ctx: CommandContext, input: OpenOpeningInput & { readonly newId?: Id; readonly leadPersonId?: Id | null }): Promise<OpeningRow> {
  const requisition = await findRequisition(ctx, input.requisitionId, { lock: true });
  const settings = await settingsOf(ctx);
  const confidential = input.confidential ?? settings.confidentialByDefault;
  const identityHiddenUntil = input.identityHiddenUntil === undefined ? settings.identityHiddenUntil : input.identityHiddenUntil;
  if (identityHiddenUntil !== null && !STAGE_KINDS.includes(identityHiddenUntil)) throw refuse('invalid_input', 'stage_kind_invalid', ['identityHiddenUntil']);
  const affirmativeMode = input.affirmativeMode ?? 'none';
  const targetGroups = [...new Set(input.targetGroups ?? [])];
  if (!AFFIRMATIVE_MODES.includes(affirmativeMode) || (affirmativeMode === 'none') !== (targetGroups.length === 0) || targetGroups.some(group => !/^[a-z][a-z0-9_]{0,63}$/.test(group))) {
    throw refuse('invalid_input', 'affirmative_groups_invalid', ['targetGroups']);
  }
  if (requisition.state !== 'authorised') throw refuse('domain_rule_violated', 'requisition_not_authorised', ['requisitionId']);
  const [live] = await ctx.tx.select({ id: recruitingOpening.id }).from(recruitingOpening).where(and(
    eq(recruitingOpening.organizationId, ctx.organization.id),
    eq(recruitingOpening.requisitionId, requisition.id),
    inArray(recruitingOpening.state, ['draft', 'open', 'paused']),
  ));
  if (live) throw refuse('domain_rule_violated', 'opening_already_live', ['requisitionId']);
  const template = await pipelineTemplate(ctx, input.templateId).catch(() => null);
  if (!template || !template.active) throw refuse('invalid_input', 'template_unknown', ['templateId']);
  const lead = input.leadPersonId !== undefined ? input.leadPersonId : await linkedPersonOf(ctx);
  const members: MemberLine[] = [...(input.members ?? [])];
  if (lead && !members.some(member => member.role === 'recruiter' && member.lead)) {
    members.unshift({ personId: lead, role: 'recruiter', lead: true });
  }
  if (requisition.hiringManagerPersonId && !members.some(member => member.role === 'hiring_manager')) {
    members.push({ personId: requisition.hiringManagerPersonId, role: 'hiring_manager', lead: false });
  }
  await checkMembers(ctx, members);
  const title = text(input.title) ?? requisition.title;
  const number = await nextNumber(ctx, openingSeries, { year: LocalDate.parts(recruitingToday(ctx)).year });
  const [row] = await ctx.tx.insert(recruitingOpening).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    number,
    requisitionId: requisition.id,
    title,
    legalEntityId: requisition.legalEntityId,
    unitId: requisition.unitId,
    state: 'open',
    confidential,
    identityHiddenUntil,
    affirmativeMode,
    targetGroups,
    templateId: template.id,
    openedAt: ctx.clock.now(),
    openedBy: actorId(ctx),
  }).returning();
  const team = await startMembers(ctx, row!.id, members);
  const opened = await writeStages(ctx, row!, template.stages.map(stage => ({ kind: stage.kind, name: stage.name, expectedDays: stage.expectedDays })));
  await audit(ctx, opened, 'opened', [
    { table: recruitingOpening, id: row!.id, fields: [recruitingOpening.number, recruitingOpening.confidential, recruitingOpening.identityHiddenUntil, recruitingOpening.affirmativeMode, recruitingOpening.targetGroups, recruitingOpening.title] },
    ...team.map(member => ({ table: recruitingOpeningMember, id: member.id, fields: [recruitingOpeningMember.personId, { column: recruitingOpeningMember.role, to: member.role }] })),
  ]);
  if (!confidential) {
    await publish(ctx, openingOpened, {
      subject: subjectOf(opened),
      legalEntityId: opened.legalEntityId,
      data: { openingId: opened.id, requisitionId: opened.requisitionId, legalEntityId: opened.legalEntityId, unitId: opened.unitId },
    });
  }
  return opened;
}

/** Moves an Opening to another state with its reason; the commands and the demo come here. */
export async function writeState(ctx: CommandContext, row: OpeningRow, to: OpeningState, reason: string | null): Promise<OpeningRow> {
  if (!canMove(row.state, to)) throw refuse('domain_rule_violated', `cannot_${to === 'open' ? 'resume' : to}`);
  if ((to === 'paused' || to === 'closed' || to === 'cancelled') && reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const values: Partial<typeof recruitingOpening.$inferInsert> = { state: to };
  if (to === 'paused') values.pausedReason = reason;
  if (to === 'open') values.pausedReason = null;
  if (to === 'closed' || to === 'cancelled') {
    values.closedAt = ctx.clock.now();
    values.closedReason = reason;
  }
  const updated = await update(ctx, row, values);
  const action = to === 'open' ? 'resumed' : to;
  await audit(ctx, updated, action, [{ table: recruitingOpening, id: row.id, fields: [{ column: recruitingOpening.state, from: row.state, to }] }], reason);
  if ((to === 'closed' || to === 'cancelled') && !row.confidential) {
    await publish(ctx, openingClosed, {
      subject: subjectOf(updated),
      legalEntityId: updated.legalEntityId,
      data: { openingId: updated.id, requisitionId: updated.requisitionId, legalEntityId: updated.legalEntityId, outcome: to },
    });
  }
  return updated;
}

// ---------------------------------------------------------------------------------------------
// Commands

export const openOpening = defineCommand('recruiting.openOpening', async (ctx, input: OpenOpeningInput): Promise<OpeningResult> => {
  if (!ctx.can(RECRUITING_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  const requisition = await findRequisition(ctx, input.requisitionId);
  const confidential = input.confidential ?? (await settingsOf(ctx)).confidentialByDefault;
  await requireOpeningManager(ctx, { legalEntityId: requisition.legalEntityId, unitId: requisition.unitId, confidential });
  return resultOf(await writeOpening(ctx, { ...input, confidential }));
});

export const changeTeam = defineCommand('recruiting.changeTeam', async (ctx, input: { id: Id; members: readonly MemberLine[]; effectiveOn?: LocalDate }): Promise<OpeningResult> =>
  resultOf(await writeTeam(ctx, await managedOpening(ctx, input.id), input.members, input.effectiveOn)));

export const saveStages = defineCommand('recruiting.saveStages', async (ctx, input: { id: Id; stages: readonly StageInput[] }): Promise<OpeningResult> =>
  resultOf(await writeStages(ctx, await managedOpening(ctx, input.id), input.stages)));

export const saveCriteria = defineCommand('recruiting.saveCriteria', async (ctx, input: { id: Id; criteria: readonly CriterionInput[] }): Promise<CriteriaResult> =>
  writeCriteria(ctx, await managedOpening(ctx, input.id), input.criteria));

/** Changing the right starts a new decision policy revision; old decisions remain evidence. */
export const saveDecisionRight = defineCommand('recruiting.saveDecisionRight', async (ctx, input: { id: Id; decisionRight: DecisionRight }): Promise<OpeningResult> => {
  const row = await managedOpening(ctx, input.id);
  if (!isLive(row.state)) throw refuse('domain_rule_violated', 'opening_not_live');
  if (!DECISION_RIGHTS.includes(input.decisionRight)) throw refuse('invalid_input', 'decision_right_invalid', ['decisionRight']);
  const updated = input.decisionRight === row.decisionRight
    ? row
    : await update(ctx, row, {
        decisionRight: input.decisionRight,
        decisionPolicyRevision: row.decisionPolicyRevision + 1,
      });
  await audit(ctx, updated, 'decision_right_changed', [{ table: recruitingOpening, id: row.id, fields: [
    { column: recruitingOpening.decisionRight, from: row.decisionRight, to: updated.decisionRight },
    { column: recruitingOpening.decisionPolicyRevision, to: updated.decisionPolicyRevision },
  ] }]);
  return resultOf(updated);
});

export const pauseOpening = defineCommand('recruiting.pauseOpening', async (ctx, input: { id: Id; reason: string }): Promise<OpeningResult> =>
  resultOf(await writeState(ctx, await managedOpening(ctx, input.id), 'paused', text(input.reason))));

export const resumeOpening = defineCommand('recruiting.resumeOpening', async (ctx, input: { id: Id }): Promise<OpeningResult> =>
  resultOf(await writeState(ctx, await managedOpening(ctx, input.id), 'open', null)));

/** Closes an Opening. Once Candidacies exist, every active one must be disposed of first. */
export const closeOpening = defineCommand('recruiting.closeOpening', async (ctx, input: { id: Id; reason: string }): Promise<OpeningResult> =>
  resultOf(await writeState(ctx, await managedOpening(ctx, input.id), 'closed', text(input.reason))));

export const cancelOpening = defineCommand('recruiting.cancelOpening', async (ctx, input: { id: Id; reason: string }): Promise<OpeningResult> =>
  resultOf(await writeState(ctx, await managedOpening(ctx, input.id), 'cancelled', text(input.reason))));
