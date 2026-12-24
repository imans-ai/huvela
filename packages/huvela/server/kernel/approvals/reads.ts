/**
 * What the approvals module shows (ADR 0007):
 *
 * - `pendingApprovals`: the steps waiting for the current person, as approver or as their
 *   Substitute today: a source of the Inbox, which merges it with Tasks and Acceptances. A step of
 *   a case that excludes the viewer, or the approver they stand in for, is left out.
 * - `caseTrail`: one case with its stages, who was asked (each step with its due date and whether
 *   it is overdue), every decision (earlier rounds marked superseded), whether the case excludes persons from deciding (never who) and what the viewer
 *   may do. Readable by the people on the case (the requester, its
 *   approvers and their Substitutes) and by whoever's population for `huvela.approvals.decide`
 *   reaches the case's subject (a Host Permission alone opens nothing); to anyone else it does not
 *   exist.
 * - `listCases`: one page of the Organization's cases by state or by segment (open, blocked,
 *   overdue, closed this month), Request Type, day opened and requester, for a manager of
 *   approvals, with blocked stages surfaced; `caseCounts` counts the segments for the cases page's
 *   bar.
 */
import { type SQL, and, count, desc, eq, exists, gte, inArray, isNotNull, lt, lte, not, notInArray, or, sql } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess, seenUserNames } from '../access';
import { HuvelaError } from '../errors';
import { type ListPage, type OperationContext, defineQuery, pageWindow, searchWords } from '../http';
import type { Id } from '../ids';
import { type PersonMatch, people } from '../people-port';
import { Instant, LocalDate, TimeZone } from '../time';
import type { Outcome } from './domain/cases';
import type { Facts, RouteDefinition } from './domain/routes';
import { ESCALATION_SEAT, FALLBACK_SEAT, approvalUserId, findCase, notFound, requesterOf, routeOf, subjectOf } from './engine';
import { approvalCaseKind, approvalsToday } from './kinds';
import { casePage } from './notices';
import { type CaseSubject, requestType } from './ports';
import { excludedPersonsOf } from './resolve';
import { type ActedAs, CASE_SEGMENTS, type CaseSegment, type CaseState, OPEN_CASE_STATES, type StepKind, type StepState, approvalCase, approvalDecision, approvalStep } from './schema';
import { substitutionsOf } from './substitutes';

const MANAGE = 'huvela.approvals.manage';
const CAPABILITY = 'huvela.approvals.decide';

/** Who the viewer is, as the module matches them against steps. */
async function viewer(ctx: OperationContext): Promise<{ userId: string | null; personId: Id | null }> {
  return { userId: await approvalUserId(ctx), personId: await linkedPersonOf(ctx) };
}

async function namesOf(ctx: OperationContext, personIds: readonly (Id | null)[]): Promise<ReadonlyMap<Id, string>> {
  const ids = [...new Set(personIds.filter((id): id is Id => id !== null))];
  if (ids.length === 0) return new Map();
  return people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
}

export interface PendingApprovalView {
  readonly requesterPersonId: Id | null;
  readonly stepId: Id;
  readonly caseId: Id;
  readonly requestType: string;
  readonly requestLabelKey: string;
  readonly subject: { readonly kind: string; readonly id: Id };
  readonly stageKey: string;
  readonly stageLabel: string | null;
  readonly kind: StepKind;
  /** The approver the viewer stands in for, as their Substitute. */
  readonly onBehalfOf: { readonly personId: Id; readonly name: string | null } | null;
  readonly requesterName: string | null;
  readonly activatedAt: Instant;
  readonly dueOn: LocalDate | null;
  readonly overdue: boolean;
  /** The decision panel. */
  readonly link: string;
  /** The case's version, to send when deciding. */
  readonly version: number;
}

/** The steps waiting for the current person (as approver, or as Substitute today), oldest first. */
export const pendingApprovals = defineQuery('approvals.pending', async (ctx, _input: Record<string, never>): Promise<PendingApprovalView[]> => {
  const me = await viewer(ctx);
  const substitutions = me.personId ? await substitutionsOf(ctx, me.personId) : [];
  const own = [
    ...(me.userId ? [eq(approvalStep.approverUserId, me.userId)] : []),
    ...(me.personId ? [eq(approvalStep.approverPersonId, me.personId)] : []),
  ];
  const stoodFor = substitutions.map(item => item.approverPersonId);
  const whose = [...own, ...(stoodFor.length > 0 ? [inArray(approvalStep.approverPersonId, stoodFor)] : [])];
  if (whose.length === 0) return [];
  const rows = await ctx.tx.select({ step: approvalStep, case: approvalCase }).from(approvalStep)
    .innerJoin(approvalCase, and(eq(approvalCase.organizationId, approvalStep.organizationId), eq(approvalCase.id, approvalStep.caseId)))
    .where(and(
      eq(approvalStep.organizationId, ctx.organization.id),
      eq(approvalStep.state, 'pending'),
      eq(approvalCase.state, 'pending'),
      eq(approvalCase.round, approvalStep.round),
      eq(approvalCase.stageIndex, approvalStep.stageIndex),
      or(...whose),
    ))
    .orderBy(approvalStep.activatedAt);
  const today = approvalsToday(ctx);
  const items = rows.flatMap(({ step, case: row }) => {
    const mine = (me.userId !== null && step.approverUserId === me.userId) || (me.personId !== null && step.approverPersonId === me.personId);
    const substitution = mine ? null : substitutions.find(item => item.approverPersonId === step.approverPersonId && (item.requestTypes === null || item.requestTypes.includes(row.requestType)));
    if (!mine && (!substitution || step.kind === 'sole_authority')) return [];
    const excluded = (me.personId !== null && row.excludedPersons.includes(me.personId))
      || (step.approverPersonId !== null && row.excludedPersons.includes(step.approverPersonId));
    if (excluded && step.kind !== 'sole_authority') return [];
    return [{ step, row, onBehalfOf: mine ? null : step.approverPersonId }];
  });
  const names = await namesOf(ctx, items.flatMap(item => [item.onBehalfOf, item.row.requesterPersonId]));
  const views: PendingApprovalView[] = [];
  const seen = new Set<Id>();
  for (const { step, row, onBehalfOf } of items) {
    if (seen.has(step.id)) continue;
    seen.add(step.id);
    const route = await routeOf(ctx, row);
    views.push({
      stepId: step.id,
      caseId: row.id,
      requestType: row.requestType,
      requestLabelKey: requestType(row.requestType)?.labelKey ?? 'huvela.approvals.request_types.unknown',
      subject: { kind: row.subjectKind, id: row.subjectId },
      stageKey: step.stageKey,
      stageLabel: route.stages[step.stageIndex]?.label ?? null,
      kind: step.kind,
      onBehalfOf: onBehalfOf ? { personId: onBehalfOf, name: names.get(onBehalfOf) ?? null } : null,
      requesterName: row.requesterPersonId ? names.get(row.requesterPersonId) ?? null : null,
      requesterPersonId: row.requesterPersonId,
      activatedAt: step.activatedAt,
      dueOn: step.dueOn,
      overdue: step.dueOn !== null && step.dueOn < today,
      link: casePage(row.id),
      version: row.version,
    });
  }
  return views;
});

export interface TrailStep {
  readonly id: Id;
  readonly round: number;
  readonly stageIndex: number;
  readonly stageKey: string;
  readonly seat: number;
  /** `fallback`, `escalation` or a stage's own seat. */
  readonly seatKind: 'seat' | 'fallback' | 'escalation';
  readonly kind: StepKind;
  readonly state: StepState;
  readonly approver: { readonly personId: Id | null; readonly userId: string | null; readonly name: string | null };
  readonly activatedAt: Instant;
  readonly dueOn: LocalDate | null;
  /** Still pending after its due date (the Organization's today). */
  readonly overdue: boolean;
}

export interface TrailDecision {
  readonly id: Id;
  readonly stepId: Id;
  readonly round: number;
  readonly outcome: Outcome;
  readonly comment: string | null;
  readonly actedAs: ActedAs;
  readonly actor: { readonly personId: Id | null; readonly userId: string | null; readonly name: string | null };
  readonly onBehalfOf: { readonly personId: Id; readonly name: string | null } | null;
  readonly revision: string;
  readonly caseVersion: number;
  readonly decidedAt: Instant;
  /** Made in an earlier round, before a material amendment restarted the route. */
  readonly superseded: boolean;
}

export interface CaseTrailView {
  readonly id: Id;
  readonly requestType: string;
  readonly requestLabelKey: string;
  readonly subject: CaseSubject;
  /** The area's page for the request, when it has one. */
  readonly requestLink: string | null;
  readonly members: readonly Id[] | null;
  readonly revision: string;
  readonly facts: Facts;
  readonly presentedFacts?: Readonly<Record<string, string | readonly string[] | null>>;
  readonly state: CaseState;
  readonly round: number;
  readonly stageIndex: number | null;
  readonly blocked: boolean;
  readonly route: RouteDefinition;
  readonly requester: { readonly personId: Id | null; readonly name: string | null };
  /** Whether the case keeps some persons from deciding it, besides the requester and the Persons it is about. Who they are is not shown. */
  readonly personsExcluded: boolean;
  readonly openedAt: Instant;
  readonly resolvedAt: Instant | null;
  readonly expiresOn: LocalDate | null;
  readonly version: number;
  readonly steps: readonly TrailStep[];
  readonly decisions: readonly TrailDecision[];
  /** What the viewer may do now. */
  readonly viewer: {
    readonly decide: null | { readonly stepId: Id; readonly actedAs: ActedAs; readonly onBehalfOfName: string | null };
    readonly withdraw: boolean;
    readonly reassign: boolean;
  };
}

/** Whether the viewer is on the case: its requester, one of its approvers or a Substitute of one. */
async function onTheCase(ctx: OperationContext, me: { userId: string | null; personId: Id | null }, row: typeof approvalCase.$inferSelect, steps: readonly (typeof approvalStep.$inferSelect)[]): Promise<boolean> {
  const requester = requesterOf(row);
  if (requester && ((me.userId !== null && requester.userId === me.userId) || (me.personId !== null && requester.personId === me.personId))) return true;
  if (steps.some(step => (me.userId !== null && step.approverUserId === me.userId) || (me.personId !== null && step.approverPersonId === me.personId))) return true;
  if (!me.personId) return false;
  const stoodFor = (await substitutionsOf(ctx, me.personId)).map(item => item.approverPersonId);
  return steps.some(step => step.approverPersonId !== null && stoodFor.includes(step.approverPersonId));
}

/** Whether the viewer's population for deciding approvals reaches the case's subject. */
async function inPopulation(ctx: OperationContext, row: typeof approvalCase.$inferSelect): Promise<boolean> {
  if (!row.personId) return false;
  const found = await readWithAccess(ctx, {
    capability: CAPABILITY,
    subjectKind: approvalCaseKind,
    subject: { person: approvalCase.personId, relationship: approvalCase.employmentRelationshipId, legalEntity: approvalCase.legalEntityId },
    tables: approvalCase,
    query: ({ where, select }) => ctx.tx.select({ id: approvalCase.id, ...select }).from(approvalCase)
      .where(and(eq(approvalCase.organizationId, ctx.organization.id), eq(approvalCase.id, row.id), where)),
  });
  return found.length > 0;
}

/** One case with its trail; `not_found` for a viewer who may not see it. */
export const caseTrail = defineQuery('approvals.caseTrail', async (ctx, input: { caseId: Id }): Promise<CaseTrailView> => {
  const row = await findCase(ctx, input.caseId);
  if (!row) throw notFound();
  const me = await viewer(ctx);
  const steps = await ctx.tx.select().from(approvalStep)
    .where(and(eq(approvalStep.organizationId, ctx.organization.id), eq(approvalStep.caseId, row.id)))
    .orderBy(approvalStep.round, approvalStep.stageIndex, approvalStep.seat, approvalStep.createdAt);
  if (!(await onTheCase(ctx, me, row, steps)) && !(await inPopulation(ctx, row))) throw notFound();
  const manager = ctx.can(MANAGE);
  const decisions = await ctx.tx.select().from(approvalDecision)
    .where(and(eq(approvalDecision.organizationId, ctx.organization.id), eq(approvalDecision.caseId, row.id)))
    .orderBy(approvalDecision.decidedAt, approvalDecision.createdAt);
  const names = await namesOf(ctx, [
    row.requesterPersonId,
    ...steps.map(step => step.approverPersonId),
    ...decisions.flatMap(item => [item.actorPersonId, item.onBehalfOfPersonId]),
  ]);
  const type = requestType(row.requestType);
  const userNames = await seenUserNames(ctx, [row.requesterUserId, ...steps.map(step => step.approverUserId), ...decisions.map(decision => decision.actorUserId)].filter((id): id is string => id !== null));
  const nameOf = (personId: Id | null, userId: string | null) => (personId ? names.get(personId) : undefined) ?? (userId ? userNames.get(userId) : undefined) ?? null;
  const subject = subjectOf(row);
  const excluded = type ? await excludedPersonsOf(ctx, type, { subject, revision: row.revision, named: row.excludedPersons }) : row.excludedPersons;
  const isExcluded = (personId: Id | null) => personId !== null && excluded.includes(personId);

  let decide: CaseTrailView['viewer']['decide'] = null;
  if (row.state === 'pending' && !row.blocked && row.stageIndex !== null) {
    const pending = steps.filter(step => step.state === 'pending' && step.round === row.round && step.stageIndex === row.stageIndex);
    const own = pending.find(step => (me.userId !== null && step.approverUserId === me.userId) || (me.personId !== null && step.approverPersonId === me.personId));
    if (own) {
      // The sole-authority step is the requester's, who is excluded by definition; any other step of an excluded person is not theirs to decide.
      if (own.kind === 'sole_authority' || !isExcluded(me.personId)) decide = { stepId: own.id, actedAs: own.kind === 'sole_authority' ? 'sole_authority' : 'approver', onBehalfOfName: null };
    }
    else if (me.personId && !isExcluded(me.personId)) {
      const substitutions = await substitutionsOf(ctx, me.personId);
      const covered = pending.find(step => step.kind !== 'sole_authority' && !isExcluded(step.approverPersonId) && substitutions.some(item => item.approverPersonId === step.approverPersonId && (item.requestTypes === null || item.requestTypes.includes(row.requestType))));
      if (covered) decide = { stepId: covered.id, actedAs: 'substitute', onBehalfOfName: covered.approverPersonId ? names.get(covered.approverPersonId) ?? null : null };
    }
  }
  const open = row.state === 'pending' || row.state === 'returned';
  const today = approvalsToday(ctx);
  const requester = requesterOf(row);
  const isRequester = requester !== null && ((me.userId !== null && requester.userId === me.userId) || (me.personId !== null && requester.personId === me.personId));

  return {
    id: row.id,
    requestType: row.requestType,
    requestLabelKey: type?.labelKey ?? 'huvela.approvals.request_types.unknown',
    subject,
    requestLink: type?.link?.(subject) ?? null,
    members: row.members,
    revision: row.revision,
    facts: row.facts,
    ...(type?.presentFacts ? { presentedFacts: await type.presentFacts(ctx, row.facts) } : {}),
    state: row.state,
    round: row.round,
    stageIndex: row.stageIndex,
    blocked: row.blocked,
    route: await routeOf(ctx, row),
    requester: { personId: row.requesterPersonId, name: nameOf(row.requesterPersonId, row.requesterUserId) },
    personsExcluded: excluded.length > 0,
    openedAt: row.openedAt,
    resolvedAt: row.resolvedAt,
    expiresOn: row.expiresOn,
    version: row.version,
    steps: steps.map(step => ({
      id: step.id,
      round: step.round,
      stageIndex: step.stageIndex,
      stageKey: step.stageKey,
      seat: step.seat,
      seatKind: step.seat === FALLBACK_SEAT ? 'fallback' : step.seat === ESCALATION_SEAT ? 'escalation' : 'seat',
      kind: step.kind,
      state: step.state,
      approver: { personId: step.approverPersonId, userId: step.approverUserId, name: nameOf(step.approverPersonId, step.approverUserId) },
      activatedAt: step.activatedAt,
      dueOn: step.dueOn,
      overdue: step.state === 'pending' && step.dueOn !== null && step.dueOn < today,
    })),
    decisions: decisions.map(item => ({
      id: item.id,
      stepId: item.stepId,
      round: item.round,
      outcome: item.outcome,
      comment: item.comment,
      actedAs: item.actedAs,
      actor: { personId: item.actorPersonId, userId: item.actorUserId, name: nameOf(item.actorPersonId, item.actorUserId) },
      onBehalfOf: item.onBehalfOfPersonId ? { personId: item.onBehalfOfPersonId, name: names.get(item.onBehalfOfPersonId) ?? null } : null,
      revision: item.caseRevision,
      caseVersion: item.caseVersion,
      decidedAt: item.decidedAt,
      superseded: item.round < row.round,
    })),
    viewer: { decide, withdraw: open && (isRequester || manager), reassign: manager && row.state === 'pending' },
  };
});

export interface CaseListItem {
  readonly id: Id;
  readonly requestType: string;
  readonly requestLabelKey: string;
  readonly state: CaseState;
  readonly blocked: boolean;
  readonly stageKey: string | null;
  readonly round: number;
  readonly requesterName: string | null;
  readonly openedAt: Instant;
  readonly resolvedAt: Instant | null;
}

/** What the cases list may be filtered by: a state, or a segment. */
export type CaseFilter = CaseState | CaseSegment;

/** The condition of a segment over `approval_case`. */
function segmentWhere(ctx: OperationContext, segment: CaseSegment): SQL {
  const today = approvalsToday(ctx);
  const open = inArray(approvalCase.state, [...OPEN_CASE_STATES]);
  const overdue = exists(ctx.tx.select({ id: approvalStep.id }).from(approvalStep).where(and(
    eq(approvalStep.organizationId, approvalCase.organizationId),
    eq(approvalStep.caseId, approvalCase.id),
    eq(approvalStep.round, approvalCase.round),
    eq(approvalStep.state, 'pending'),
    isNotNull(approvalStep.dueOn),
    lt(approvalStep.dueOn, today),
  )));
  switch (segment) {
    case 'open':
      return and(open, eq(approvalCase.blocked, false), not(overdue))!;
    case 'blocked':
      return and(open, eq(approvalCase.blocked, true))!;
    case 'overdue':
      return and(open, eq(approvalCase.blocked, false), overdue)!;
    case 'closed_this_month':
      return and(notInArray(approvalCase.state, [...OPEN_CASE_STATES]), gte(approvalCase.resolvedAt, Instant.startOfDay(LocalDate.startOfMonth(today), TimeZone.utc)))!;
  }
}

const isSegment = (filter: CaseFilter): filter is CaseSegment => (CASE_SEGMENTS as readonly string[]).includes(filter);

/** What the cases list takes: any of the filters, the request types, the requester's name, the day opened and the page. */
export interface CaseListInput {
  /** States or segments, any of them (none: every case). */
  readonly state?: CaseFilter | readonly CaseFilter[] | null;
  readonly requestType?: readonly string[] | null;
  /** Words of the requester's name, or of the Request Type's key. */
  readonly q?: string | null;
  /** The first and the last day opened, inclusive. */
  readonly from?: LocalDate | null;
  readonly to?: LocalDate | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

/**
 * The Organization's cases, newest first, one page at a time, by state or by segment (`blocked`
 * lists the open cases whose stage resolved to nobody; `overdue` those waiting past a due day),
 * by Request Type, by the day opened and by the requester's name.
 */
export const listCases = defineQuery('approvals.cases', async (ctx, input: CaseListInput): Promise<ListPage<CaseListItem>> => {
  const { page, pageSize } = pageWindow(input);
  const filters = input.state === null || input.state === undefined ? [] : typeof input.state === 'string' ? [input.state] : input.state;
  const words = searchWords(input.q);
  let requesters: Id[] = [];
  if (words.length > 0) {
    try {
      requesters = (await people(ctx).search(ctx, { text: input.q ?? '', on: approvalsToday(ctx), limit: 50 })).map(match => match.personId);
    }
    catch (error) {
      if (!HuvelaError.is(error, 'unsupported')) throw error;
    }
  }
  const byRequester = requesters.length > 0 ? inArray(approvalCase.requesterPersonId, requesters) : undefined;
  const byType = and(...words.map(word => sql`position(${word} in lower(${approvalCase.requestType})) > 0`));
  const where = and(
    eq(approvalCase.organizationId, ctx.organization.id),
    filters.length > 0 ? or(...filters.map(filter => (isSegment(filter) ? segmentWhere(ctx, filter) : eq(approvalCase.state, filter)))) : undefined,
    input.requestType && input.requestType.length > 0 ? inArray(approvalCase.requestType, [...input.requestType]) : undefined,
    input.from ? gte(approvalCase.openedAt, Instant.startOfDay(input.from, TimeZone.utc)) : undefined,
    input.to ? lt(approvalCase.openedAt, Instant.startOfDay(LocalDate.addDays(input.to, 1), TimeZone.utc)) : undefined,
    words.length > 0 ? or(byRequester, byType) : undefined,
  );
  const [counted] = await ctx.tx.select({ total: count() }).from(approvalCase).where(where);
  const rows = await ctx.tx.select().from(approvalCase)
    .where(where)
    .orderBy(desc(approvalCase.openedAt), desc(approvalCase.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const names = await namesOf(ctx, rows.map(row => row.requesterPersonId));
  const items: CaseListItem[] = [];
  for (const row of rows) {
    const route = row.stageIndex === null ? null : await routeOf(ctx, row);
    items.push({
      id: row.id,
      requestType: row.requestType,
      requestLabelKey: requestType(row.requestType)?.labelKey ?? 'huvela.approvals.request_types.unknown',
      state: row.state,
      blocked: row.blocked,
      stageKey: route && row.stageIndex !== null ? route.stages[row.stageIndex]?.key ?? null : null,
      round: row.round,
      requesterName: row.requesterPersonId ? names.get(row.requesterPersonId) ?? null : null,
      openedAt: row.openedAt,
      resolvedAt: row.resolvedAt,
    });
  }
  return { items, total: Number(counted?.total ?? 0), page, pageSize };
});

/** How many of the Organization's cases are in each segment, for the cases page's bar. */
export type CaseCounts = Readonly<Record<CaseSegment, number>>;

const countOf = (ctx: OperationContext, segment: CaseSegment) => sql<number>`count(*) filter (where ${segmentWhere(ctx, segment)})`.mapWith(Number);

/** The Organization's cases counted by segment (a manager of approvals). */
export const caseCounts = defineQuery('approvals.caseCounts', async (ctx, _input: Record<string, never>): Promise<CaseCounts> => {
  const [row] = await ctx.tx.select({
    open: countOf(ctx, 'open'),
    blocked: countOf(ctx, 'blocked'),
    overdue: countOf(ctx, 'overdue'),
    closedThisMonth: countOf(ctx, 'closed_this_month'),
  }).from(approvalCase).where(eq(approvalCase.organizationId, ctx.organization.id));
  return { open: row?.open ?? 0, blocked: row?.blocked ?? 0, overdue: row?.overdue ?? 0, closed_this_month: row?.closedThisMonth ?? 0 };
});

/** How many steps wait for the current person: the Inbox badge's share. */
export const pendingApprovalCount = defineQuery('approvals.pendingCount', async (ctx, _input: Record<string, never>): Promise<number> =>
  (await pendingApprovals(ctx, {})).length,
);

/** People matching a name, for naming a Substitute or reassigning a step (two letters at least). */
export const searchApprovers = defineQuery('approvals.people', async (ctx, input: { text: string }): Promise<readonly PersonMatch[]> => {
  const text = input.text.trim();
  if (text.length < 2) return [];
  try {
    return await people(ctx).search(ctx, { text, on: approvalsToday(ctx), limit: 20 });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return [];
    throw error;
  }
});

/** One decision the current person took, for the Inbox's history. */
export interface DecidedApprovalView {
  readonly requesterPersonId: Id | null;
  readonly decisionId: Id;
  readonly stepId: Id;
  readonly caseId: Id;
  readonly requestType: string;
  readonly requestLabelKey: string;
  readonly outcome: Outcome;
  readonly actedAs: ActedAs;
  /** The approver the viewer decided for, as their Substitute. */
  readonly onBehalfOf: { readonly personId: Id; readonly name: string | null } | null;
  readonly requesterName: string | null;
  readonly decidedAt: Instant;
  /** The case page. */
  readonly link: string;
}

/**
 * The decisions the current person took, newest first: a history source of the Inbox. `before`
 * (inclusive) and `limit` page it: every decision at the last instant returned is returned, so a
 * caller paging by instant never loses one.
 */
export const decidedApprovals = defineQuery('approvals.decided', async (ctx, input: { before?: Instant | null; limit: number }): Promise<DecidedApprovalView[]> => {
  const me = await viewer(ctx);
  const own = [
    ...(me.userId ? [eq(approvalDecision.actorUserId, me.userId)] : []),
    ...(me.personId ? [eq(approvalDecision.actorPersonId, me.personId)] : []),
  ];
  if (own.length === 0) return [];
  const select = (bound: SQL | undefined, limit: number | null) => {
    const query = ctx.tx.select({ decision: approvalDecision, case: approvalCase }).from(approvalDecision)
      .innerJoin(approvalCase, and(eq(approvalCase.organizationId, approvalDecision.organizationId), eq(approvalCase.id, approvalDecision.caseId)))
      .where(and(eq(approvalDecision.organizationId, ctx.organization.id), or(...own), bound))
      .orderBy(desc(approvalDecision.decidedAt), desc(approvalDecision.id));
    return limit === null ? query : query.limit(limit);
  };
  const rows = await select(input.before ? lte(approvalDecision.decidedAt, input.before) : undefined, Math.max(1, input.limit));
  const last = rows[rows.length - 1];
  const ties = last && rows.length >= input.limit ? await select(eq(approvalDecision.decidedAt, last.decision.decidedAt), null) : [];
  const byId = new Map([...rows, ...ties].map(row => [row.decision.id, row]));
  const names = await namesOf(ctx, [...byId.values()].flatMap(({ decision, case: row }) => [decision.onBehalfOfPersonId, row.requesterPersonId]));
  return [...byId.values()].map(({ decision, case: row }) => ({
    decisionId: decision.id,
    stepId: decision.stepId,
    caseId: row.id,
    requestType: row.requestType,
    requestLabelKey: requestType(row.requestType)?.labelKey ?? 'huvela.approvals.request_types.unknown',
    outcome: decision.outcome,
    actedAs: decision.actedAs,
    onBehalfOf: decision.onBehalfOfPersonId ? { personId: decision.onBehalfOfPersonId, name: names.get(decision.onBehalfOfPersonId) ?? null } : null,
    requesterName: row.requesterPersonId ? names.get(row.requesterPersonId) ?? null : null,
    requesterPersonId: row.requesterPersonId,
    decidedAt: decision.decidedAt,
    link: casePage(row.id),
  }));
});
