/**
 * The reads of Openings:
 *
 * - `openings(ctx, filter)`: the Openings inside the actor's Grants (`scopesOf`; confidential ones
 *   only under a Grant for them) and those whose hiring team the actor is on.
 * - `myOpenings(ctx)`: the hiring team's lens: the Openings the actor works on today, in their role.
 * - `opening(ctx, { id })`: one Opening with its requisition's headcount, team, stages, criteria and
 *   the actions the actor may take; `not_found` for anyone it does not reach, so a confidential
 *   Opening is never revealed.
 * - `recruitingWorklist(ctx)`: the recruiter's worklist: the Openings they lead or
 *   recruit for with their age, the filled ones waiting to be closed, the requisitions waiting for
 *   direct authorisation and the standing requisitions whose validity ends soon.
 * - `teamCandidates(ctx, { search })`: Persons in force today whose names match, for the team and
 *   hiring-manager pickers (names only).
 */
import { type SQL, and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import type { StageKind } from '../configuration/domain/model';
import { groupErrors } from '../configuration/errors';
import { PARTICIPATE, RECRUITING_MANAGE, RECRUITING_VIEW, REQUISITIONS_MANAGE, recruitingToday } from '../configuration/kinds';
import { settingsOf } from '../configuration/settings';
import { type SlotCounts, isFilled, slotCounts } from '../requisitions/domain/slots';
import { type Labelled, labelsFor } from '../requisitions/labels';
import { slotsOf } from '../requisitions/requisitions';
import { recruitingRequisition } from '../requisitions/schema';
import { covers, grantScopes } from '../requisitions/scope';
import type { CriterionKind, OpeningState, TeamRole } from './domain/model';
import { type OpeningRow, type StageRow, currentMembers, findOpening, liveCriteria, liveStages } from './openings';
import { recruitingOpening } from './schema';
import { grantWhere, inGrants, involvedOpenings } from './visibility';

const { notFound, noPermission } = groupErrors('openings');

/** Days after which an open Opening counts as ageing on the worklist. */
const AGEING_DAYS = 30;
/** Days before the end of a standing requisition's validity the worklist warns. */
const VALIDITY_WARNING_DAYS = 10;

export interface OpeningSummary {
  readonly id: Id;
  readonly number: string;
  readonly title: string;
  readonly state: OpeningState;
  readonly confidential: boolean;
  readonly legalEntity: Labelled;
  readonly unit: Labelled;
  readonly requisition: { readonly id: Id; readonly number: string; readonly slots: SlotCounts & { readonly filled: boolean } };
  /** The actor's roles on its team today. */
  readonly myRoles: readonly TeamRole[];
  readonly lead: Labelled | null;
  readonly openedAt: Instant | null;
  /** Whole days since it opened, for an open or paused Opening. */
  readonly ageDays: number | null;
  readonly version: number;
}

export interface TeamMemberView {
  readonly id: Id;
  readonly person: Labelled;
  readonly role: TeamRole;
  readonly lead: boolean;
  readonly validFrom: LocalDate;
}

export interface OpeningStageView {
  readonly kitBinding: StageRow['kitBinding'];
  readonly id: Id;
  readonly kind: StageKind;
  readonly name: string;
  readonly expectedDays: number | null;
}

export interface CriterionView {
  readonly id: Id;
  readonly name: string;
  readonly description: string | null;
  readonly kind: CriterionKind;
  readonly monthsInActivity: number | null;
  readonly competency: { readonly id: Id; readonly label: string; readonly version: string | null } | null;
}

export type OpeningAction = 'change_team' | 'save_stages' | 'save_criteria' | 'pause' | 'resume' | 'close' | 'cancel';

export interface OpeningDetail extends OpeningSummary {
  readonly decisionRight: OpeningRow['decisionRight'];
  readonly pipelineRevision: number;
  readonly pausedReason: string | null;
  readonly closedReason: string | null;
  readonly team: readonly TeamMemberView[];
  readonly stages: readonly OpeningStageView[];
  readonly criteria: readonly CriterionView[];
  readonly actions: readonly OpeningAction[];
}

const daysSince = (instant: Instant | null, today: LocalDate): number | null => (instant === null ? null : LocalDate.daysBetween(Instant.inZone(instant, TimeZone.utc).date, today));

async function summaries(ctx: OperationContext, rows: readonly OpeningRow[]): Promise<OpeningSummary[]> {
  if (rows.length === 0) return [];
  const today = recruitingToday(ctx);
  const requisitionIds = [...new Set(rows.map(row => row.requisitionId))];
  const requisitions = await ctx.tx.select({ id: recruitingRequisition.id, number: recruitingRequisition.number }).from(recruitingRequisition)
    .where(and(eq(recruitingRequisition.organizationId, ctx.organization.id), inArray(recruitingRequisition.id, requisitionIds)));
  const slots = await slotsOf(ctx, requisitionIds);
  const members = await currentMembers(ctx, rows.map(row => row.id));
  const me = await linkedPersonOf(ctx);
  const labels = await labelsFor(ctx, { on: today, unitIds: rows.map(row => row.unitId), personIds: members.filter(member => member.lead).map(member => member.personId) });
  return rows.map((row) => {
    const own = slots.filter(slot => slot.requisitionId === row.requisitionId);
    const team = members.filter(member => member.openingId === row.id);
    const lead = team.find(member => member.lead);
    return {
      id: row.id,
      number: row.number,
      title: row.title,
      state: row.state,
      confidential: row.confidential,
      legalEntity: labels.legalEntity(row.legalEntityId),
      unit: labels.unit(row.unitId)!,
      requisition: { id: row.requisitionId, number: requisitions.find(item => item.id === row.requisitionId)?.number ?? '', slots: { ...slotCounts(own), filled: isFilled(own) } },
      myRoles: me === null ? [] : [...new Set(team.filter(member => member.personId === me).map(member => member.role))],
      lead: lead ? labels.person(lead.personId) : null,
      openedAt: row.openedAt,
      ageDays: row.state === 'open' || row.state === 'paused' ? daysSince(row.openedAt, today) : null,
      version: row.version,
    };
  });
}

/** The condition over Opening rows the actor reaches: inside their Grants, or on the team. */
async function visibleWhere(ctx: OperationContext): Promise<SQL | null> {
  const parts: SQL[] = [];
  const scope = await grantWhere(ctx);
  if (scope) parts.push(scope);
  const involved = [...(await involvedOpenings(ctx)).keys()];
  if (involved.length > 0) parts.push(inArray(recruitingOpening.id, involved));
  return parts.length > 0 ? or(...parts)! : null;
}

export interface OpeningFilter {
  readonly state?: OpeningState | null;
  readonly search?: string | null;
}

/** The Openings the actor reaches, newest first. */
export const openings = defineQuery('recruiting.openings', async (ctx, input: OpeningFilter): Promise<OpeningSummary[]> => {
  if (!ctx.can(RECRUITING_VIEW)) throw noPermission(RECRUITING_VIEW);
  const visible = await visibleWhere(ctx);
  if (visible === null) return [];
  const search = input.search?.trim();
  const rows = await ctx.tx.select().from(recruitingOpening).where(and(
    eq(recruitingOpening.organizationId, ctx.organization.id),
    visible,
    input.state ? eq(recruitingOpening.state, input.state) : undefined,
    search ? or(ilike(recruitingOpening.title, `%${search}%`), ilike(recruitingOpening.number, `%${search}%`)) : undefined,
  )).orderBy(desc(recruitingOpening.createdAt)).limit(500);
  return summaries(ctx, rows);
});

/** The Openings the actor works on today, in their roles (the hiring team's lens). */
export const myOpenings = defineQuery('recruiting.myOpenings', async (ctx, _input: Record<string, never>): Promise<OpeningSummary[]> => {
  if (!ctx.can(PARTICIPATE)) throw noPermission(PARTICIPATE);
  const involved = [...(await involvedOpenings(ctx)).keys()];
  if (involved.length === 0) return [];
  const rows = await ctx.tx.select().from(recruitingOpening)
    .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), inArray(recruitingOpening.id, involved)))
    .orderBy(desc(recruitingOpening.createdAt));
  return summaries(ctx, rows);
});

function actionsOf(row: OpeningRow, manager: boolean): OpeningAction[] {
  if (!manager) return [];
  const actions: OpeningAction[] = [];
  const live = row.state === 'open' || row.state === 'paused' || row.state === 'draft';
  if (live) actions.push('change_team', 'save_stages', 'save_criteria');
  if (row.state === 'open') actions.push('pause');
  if (row.state === 'paused') actions.push('resume');
  if (row.state === 'open' || row.state === 'paused') actions.push('close');
  if (live) actions.push('cancel');
  return actions;
}

/** One Opening, for anyone inside a Grant reaching it or on its team today. */
export const opening = defineQuery('recruiting.opening', async (ctx, input: { id: Id }): Promise<OpeningDetail> => {
  if (!ctx.can(RECRUITING_VIEW) && !ctx.can(PARTICIPATE)) throw noPermission(PARTICIPATE);
  const granted = await inGrants(ctx, input.id);
  if (!granted && !(await involvedOpenings(ctx, [input.id])).has(input.id)) throw notFound('opening');
  const row = await findOpening(ctx, input.id);
  const [summary] = await summaries(ctx, [row]);
  const team = await currentMembers(ctx, [row.id]);
  const stages = await liveStages(ctx, [row.id]);
  const criteria = await liveCriteria(ctx, [row.id]);
  const labels = await labelsFor(ctx, { on: recruitingToday(ctx), personIds: team.map(member => member.personId) });
  const manager = granted && covers(await grantScopes(ctx, RECRUITING_MANAGE), row);
  return {
    ...summary!,
    pipelineRevision: row.pipelineRevision,
    decisionRight: row.decisionRight,
    pausedReason: row.pausedReason,
    closedReason: row.closedReason,
    team: team.map(member => ({ id: member.id, person: labels.person(member.personId)!, role: member.role, lead: member.lead, validFrom: member.validFrom })),
    stages: stages.map(stage => ({ id: stage.id, kind: stage.kind, name: stage.name, expectedDays: stage.expectedDays, kitBinding: stage.kitBinding })),
    criteria: criteria.map(criterion => ({
      id: criterion.id,
      name: criterion.name,
      description: criterion.description,
      kind: criterion.kind,
      monthsInActivity: criterion.monthsInActivity,
      competency: criterion.competencyId && criterion.competencyLabel ? { id: criterion.competencyId, label: criterion.competencyLabel, version: criterion.competencyVersion } : null,
    })),
    actions: actionsOf(row, manager),
  };
});

export interface WorklistRequisition {
  readonly id: Id;
  readonly number: string;
  readonly title: string;
  readonly unit: Labelled;
  readonly validUntil: LocalDate | null;
}

export interface RecruitingWorklist {
  /** The Openings the actor recruits for, oldest first, with those open longer than the ageing threshold flagged. */
  readonly myOpenings: readonly (OpeningSummary & { readonly ageing: boolean })[];
  /** Open Openings whose requisition has no free Slot left: the system proposes closing them. */
  readonly filled: readonly OpeningSummary[];
  /** Requisitions inside the actor's Grants waiting for direct authorisation. */
  readonly toAuthorise: readonly WorklistRequisition[];
  /** Standing requisitions inside the actor's Grants whose validity ends within ten days. */
  readonly validityEnding: readonly WorklistRequisition[];
  readonly ageingDays: number;
}

/** The recruiter's worklist. */
export const recruitingWorklist = defineQuery('recruiting.worklist', async (ctx, _input: Record<string, never>): Promise<RecruitingWorklist> => {
  if (!ctx.can(RECRUITING_VIEW)) throw noPermission(RECRUITING_VIEW);
  const today = recruitingToday(ctx);
  const involved = [...(await involvedOpenings(ctx)).keys()];
  const involvedRows = involved.length === 0
    ? []
    : await ctx.tx.select().from(recruitingOpening).where(and(
        eq(recruitingOpening.organizationId, ctx.organization.id),
        inArray(recruitingOpening.id, involved),
        inArray(recruitingOpening.state, ['open', 'paused']),
      )).orderBy(asc(recruitingOpening.openedAt));
  // The team rule reads each Opening under one role; the actor's own roles come from the team itself.
  const mine = (await summaries(ctx, involvedRows))
    .filter(item => item.myRoles.includes('recruiter'))
    .map(item => ({ ...item, ageing: (item.ageDays ?? 0) > AGEING_DAYS }));
  const recruiting = mine.map(item => item.id);
  const scope = await grantWhere(ctx);
  const visible = [scope, recruiting.length > 0 ? inArray(recruitingOpening.id, recruiting) : null].filter((item): item is SQL => item !== null);
  const openRows = visible.length === 0
    ? []
    : await ctx.tx.select().from(recruitingOpening)
        .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), eq(recruitingOpening.state, 'open'), or(...visible)))
        .orderBy(asc(recruitingOpening.openedAt)).limit(200);
  const filled = (await summaries(ctx, openRows)).filter(item => item.requisition.slots.filled);
  const requisitionScopes = [await grantScopes(ctx, RECRUITING_VIEW), await grantScopes(ctx, REQUISITIONS_MANAGE)]
    .flatMap(item => (item && item.scopes.length > 0 ? [item.where({ legalEntity: recruitingRequisition.legalEntityId, unit: recruitingRequisition.unitId })] : []));
  const approvalRequired = (await settingsOf(ctx)).requisitionApproval === 'required';
  const requisitionRows = requisitionScopes.length === 0
    ? []
    : await ctx.tx.select().from(recruitingRequisition).where(and(
        eq(recruitingRequisition.organizationId, ctx.organization.id),
        or(...requisitionScopes),
        or(
          approvalRequired ? undefined : and(eq(recruitingRequisition.state, 'pending_approval'), isNull(recruitingRequisition.approvalCaseId)),
          and(eq(recruitingRequisition.state, 'authorised'), eq(recruitingRequisition.standing, true), gte(recruitingRequisition.validUntil, today), lte(recruitingRequisition.validUntil, LocalDate.addDays(today, VALIDITY_WARNING_DAYS))),
        ),
      )).orderBy(asc(recruitingRequisition.createdAt)).limit(200);
  const labels = await labelsFor(ctx, { on: today, unitIds: requisitionRows.map(row => row.unitId) });
  const line = (row: typeof recruitingRequisition.$inferSelect): WorklistRequisition => ({ id: row.id, number: row.number, title: row.title, unit: labels.unit(row.unitId)!, validUntil: row.validUntil });
  return {
    myOpenings: mine,
    filled,
    toAuthorise: requisitionRows.filter(row => row.state === 'pending_approval').map(line),
    validityEnding: requisitionRows.filter(row => row.state === 'authorised').map(line),
    ageingDays: AGEING_DAYS,
  };
});

/** Persons in force today whose names match, for the team and hiring-manager pickers. */
export const teamCandidates = defineQuery('recruiting.teamCandidates', async (ctx, input: { search: string }): Promise<readonly { readonly personId: Id; readonly name: string }[]> => {
  if (!ctx.can(RECRUITING_MANAGE) && !ctx.can(REQUISITIONS_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  const search = input.search.trim();
  if (search.length < 2) return [];
  const found = await people(ctx).search(ctx, { text: search, on: recruitingToday(ctx), limit: 20 });
  const seen = new Set<Id>();
  return found.flatMap((match) => {
    if (seen.has(match.personId)) return [];
    seen.add(match.personId);
    return [{ personId: match.personId, name: match.displayName }];
  });
});
