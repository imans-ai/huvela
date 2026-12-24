/**
 * The commands on Approval Cases (ADR 0007): open (and amend), decide, withdraw, cancel and
 * reassign. An area calls `openCase` inside its own command, in its transaction, with the subject,
 * its revision and its typed facts; it hears back through its Request Type's `onResolved`.
 *
 * Hidden: route selection, the batch coverage check, approver resolution, exclusions, fallback,
 * the sole-authority exception, quorum, Substitutes, the authority re-check at decision, due
 * dates, reminders, escalation and expiry. A decision is evidence: who, when, in what capacity, on
 * which revision and version, with what reason.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf, profileHolders } from '../access';
import { type AuditSubject, exemptFromAudit, recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, defineCommand, defineQuery } from '../http';
import { type Id, subjectKinds } from '../ids';
import { people } from '../people-port';
import { isDemoOrganization } from '../seeding';
import { type Outcome, amendmentOf, exclusionOf, partitionBatch } from './domain/cases';
import { type Facts, type RouteDefinition, checkFacts, factsRead, matches } from './domain/routes';
import {
  type CaseRow, FALLBACK_SEAT, activateFrom, advance, approvalUserId, closeCase, findCase, insertSteps, lockCase, notFound, refuse, requesterOf, restart,
  routeOf, scheduleExpiry, scopeFor, stageSteps, stillAuthorized, typeOf, update,
} from './engine';
import { approvalCaseKind, approvalsToday } from './kinds';
import { type CaseSubject, type RequestType, requestType } from './ports';
import { excludedPersonsOf, exclusionsOf, holdersPerMember } from './resolve';
import { type ActedAs, OPEN_CASE_STATES, approvalCase, approvalDecision, approvalStep } from './schema';
import { substitutedFor } from './substitutes';
import { routeFor } from './variants';

const MANAGE = 'huvela.approvals.manage';

/** A case as a command leaves it. */
export interface CaseStatus {
  readonly caseId: Id;
  readonly state: CaseRow['state'];
  readonly round: number;
  /** The active stage's index in the route, or `null` once closed. */
  readonly stageIndex: number | null;
  readonly blocked: boolean;
  readonly version: number;
}

const statusOf = (row: CaseRow): CaseStatus => ({
  caseId: row.id, state: row.state, round: row.round, stageIndex: row.stageIndex, blocked: row.blocked, version: row.version,
});

/** The audit subject of a case, with its anchors. */
export function auditSubjectOf(row: CaseRow): AuditSubject {
  return {
    kind: approvalCaseKind,
    id: row.id,
    ...(row.legalEntityId ? { legalEntityId: row.legalEntityId } : {}),
    ...(row.personId ? { personId: row.personId } : {}),
    ...(row.employmentRelationshipId ? { employmentRelationshipId: row.employmentRelationshipId } : {}),
  };
}

export interface OpenCaseInput {
  readonly requestType: string;
  readonly subject: CaseSubject;
  /** The Employment Relationships of a batch Request Type. */
  readonly members?: readonly Id[] | null;
  /** The area's revision of its record. A new revision of a subject with an open case amends that case. */
  readonly revision: string;
  readonly facts?: Facts;
  /**
   * Persons who may never decide this case (the preparers of what is decided), on top of the
   * requester and the Persons the request is about. Joined with those the Request Type computes;
   * a new revision replaces them, and a change of who is excluded restarts the route.
   */
  readonly excludedPersons?: readonly Id[];
  /** Who asked, when it is not the actor's linked Person (a request a job opens on someone's behalf). */
  readonly requesterPersonId?: Id | null;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

export type OpenCaseResult
  = | (CaseStatus & { readonly status: 'opened' | 'amended' | 'restarted' | 'unchanged' })
    | { readonly status: 'not_coverable'; readonly groups: readonly (readonly Id[])[] };

/**
 * For a batch: whether every "holders of a profile" seat of the route has someone whose one Grant
 * covers every member; when one has nobody, the groups of members single routes can cover.
 */
async function batchCoverage(ctx: CommandContext, route: RouteDefinition, facts: Facts, members: readonly Id[]): Promise<readonly (readonly Id[])[] | null> {
  const subjects = [];
  for (const relationshipId of members) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (!facts) throw refuse('invalid_input', 'unknown_member', 'members');
    subjects.push({ legalEntityId: facts.legalEntityId, relationshipId });
  }
  for (const stage of route.stages.filter(item => matches(item.conditions, facts))) {
    for (const rule of stage.approvers) {
      if (rule.kind !== 'profile_holders' || rule.scopeFact) continue;
      const whole = await profileHolders(ctx, { profile: rule.profile, subjects, dataClass: rule.dataClass ?? null });
      if (whole.length > 0) continue;
      const partition = partitionBatch(await holdersPerMember(ctx, rule, members));
      if (!partition.coverable) return partition.groups;
    }
  }
  return null;
}

/** A batch nobody covers whole: nothing is opened (or amended), so nothing is audited here. */
function notCoverable(ctx: CommandContext, groups: readonly (readonly Id[])[]): OpenCaseResult {
  nothingChanged(ctx, 'No route covers the whole batch; nothing was opened');
  return { status: 'not_coverable', groups };
}

/**
 * Lets an `openCase` that changed nothing commit without an audit event, when it is called on its
 * own; inside an area's command, the area's own event stands and nothing is exempted.
 */
function nothingChanged(ctx: CommandContext, reason: string): void {
  if (ctx.operation === 'approvals.openCase') exemptFromAudit(ctx, { reason });
}

function checkOpen(type: RequestType | undefined, input: OpenCaseInput): asserts type is RequestType {
  if (!type) throw refuse('invalid_input', 'unknown_request_type', 'requestType');
  if (input.subject.kind !== type.subjectKind) throw refuse('invalid_input', 'subject_kind', 'subject.kind');
  if (!input.revision.trim()) throw refuse('invalid_input', 'revision_required', 'revision');
  const problem = checkFacts(input.facts ?? {}, type.facts)[0];
  if (problem) throw refuse('invalid_input', problem.rule, problem.path.join('.'));
  if (type.batch && !(input.members && input.members.length > 0)) throw refuse('invalid_input', 'members_required', 'members');
  if (!type.batch && input.members) throw refuse('invalid_input', 'members_not_batch', 'members');
}

/**
 * The `relationship` facts of a case: each one given names an Employment Relationship `people`
 * knows, and each one an approver rule of the route reads (in a stage that applies to these facts,
 * or the fallback) is given, so "the line manager of the relationship in a fact" never silently
 * resolves to nobody because the area forgot the fact.
 */
async function checkRelationshipFacts(ctx: CommandContext, type: RequestType, route: RouteDefinition, facts: Facts): Promise<void> {
  for (const [name, factType] of Object.entries(type.facts)) {
    const value = facts[name];
    if (factType !== 'relationship' || typeof value !== 'string') continue;
    if (!(await people(ctx).employment(ctx, { relationshipId: value as Id }))) throw refuse('invalid_input', 'fact_not_relationship', `facts.${name}`);
  }
  for (const fact of factsRead(route.stages.filter(stage => matches(stage.conditions, facts)), route.fallback)) {
    const value = facts[fact];
    if (value === undefined || value === null || value === '') throw refuse('invalid_input', 'fact_required', `facts.${fact}`);
  }
}

/**
 * Opens an Approval Case for a revision of an area's record, in the caller's transaction, and
 * activates its first stage. A new revision of a subject that has an open case amends it: removing
 * members of a batch keeps the decisions; anything else restarts the route, keeping earlier
 * decisions as superseded. A batch nobody covers whole opens nothing and answers `not_coverable`
 * with the groups single routes can cover, so the area can split it. The persons the area excludes
 * and those its Request Type computes are stored on the case and never decide it. A `relationship`
 * fact must name a known Employment Relationship (`fact_not_relationship`), and one an approver rule
 * of the route reads must be given (`fact_required`).
 */
export const openCase = defineCommand('approvals.openCase', async (ctx, input: OpenCaseInput): Promise<OpenCaseResult> => {
  const type = requestType(input.requestType);
  checkOpen(type, input);
  if (type.demoOnly && !(await isDemoOrganization(ctx))) throw refuse('invalid_input', 'unknown_request_type', 'requestType');
  const facts = input.facts ?? {};
  const members = input.members ? [...new Set(input.members)] : null;
  const subjectKind = subjectKinds.parse(input.subject.kind);
  const excludedPersons = await excludedPersonsOf(ctx, type, { subject: input.subject, revision: input.revision, named: input.excludedPersons ?? [] });
  const [existing] = await ctx.tx.select().from(approvalCase)
    .where(and(
      eq(approvalCase.organizationId, ctx.organization.id),
      eq(approvalCase.requestType, type.key),
      eq(approvalCase.subjectKind, subjectKind),
      eq(approvalCase.subjectId, input.subject.id),
      inArray(approvalCase.state, [...OPEN_CASE_STATES]),
    ))
    .for('update');

  if (existing) {
    const next = { revision: input.revision, facts, members, excludedPersons };
    const amendment = amendmentOf(existing, next);
    if (amendment === 'same') {
      // The area submitted the revision already being decided: nothing changes, so nothing is audited here.
      nothingChanged(ctx, 'The revision is already the one being decided');
      return { status: 'unchanged', ...statusOf(existing) };
    }
    const existingRoute = await routeOf(ctx, existing);
    await checkRelationshipFacts(ctx, type, existingRoute, facts);
    if (members && amendment === 'material') {
      const groups = await batchCoverage(ctx, existingRoute, facts, members);
      if (groups) return notCoverable(ctx, groups);
    }
    const row = amendment === 'members_removed' ? await update(ctx, existing, { revision: input.revision, members }) : await restart(ctx, existing, next);
    await recordAuditEvent(ctx, {
      action: amendment === 'members_removed' ? 'approvals.approval_case.amended' : 'approvals.approval_case.restarted',
      subject: auditSubjectOf(row),
      changes: [{ table: approvalCase, id: row.id, fields: [approvalCase.revision, approvalCase.members, approvalCase.round, approvalCase.excludedPersons] }],
    });
    return { status: amendment === 'members_removed' ? 'amended' : 'restarted', ...statusOf(row) };
  }

  const route = await routeFor(ctx, type, facts);
  await checkRelationshipFacts(ctx, type, route.definition, facts);
  if (members) {
    const groups = await batchCoverage(ctx, route.definition, facts, members);
    if (groups) return notCoverable(ctx, groups);
  }
  const linked = await linkedPersonOf(ctx);
  const requesterPersonId = input.requesterPersonId ?? linked;
  const [inserted] = await ctx.tx.insert(approvalCase).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    requestType: type.key,
    subjectKind,
    subjectId: input.subject.id,
    legalEntityId: input.subject.legalEntityId ?? null,
    personId: input.subject.personId ?? null,
    employmentRelationshipId: input.subject.relationshipId ?? null,
    members,
    revision: input.revision,
    facts,
    excludedPersons,
    routeVersionId: route.id,
    state: 'pending',
    requesterUserId: requesterPersonId === linked ? await approvalUserId(ctx) : null,
    requesterPersonId,
    openedAt: ctx.clock.now(),
  }).returning();
  const row = await scheduleExpiry(ctx, await activateFrom(ctx, inserted!, null));
  await recordAuditEvent(ctx, {
    action: 'approvals.approval_case.opened',
    subject: auditSubjectOf(row),
    changes: [{ table: approvalCase, id: row.id, fields: [approvalCase.requestType, approvalCase.revision, approvalCase.routeVersionId, approvalCase.state, approvalCase.excludedPersons] }],
  });
  return { status: 'opened', ...statusOf(row) };
});

export interface DecideInput {
  readonly caseId: Id;
  readonly outcome: Outcome;
  /** Required to reject or return. */
  readonly comment?: string | null;
  /** The requester's explicit statement, required for a sole-authority decision. */
  readonly statement?: string | null;
}

/**
 * Decides the actor's step of the active stage (send the case's version). The actor must be the
 * step's approver, or their Substitute today for this Request Type, and still hold the authority
 * the step came from; nobody decides their own request but under the recorded sole-authority
 * exception, and a person the case excludes never decides it, nor does a Substitute for them (the
 * exclusions are evaluated again here, so one added after the step was resolved still holds).
 * Rejecting or returning needs a reason. When the case closes, the Request Type's
 * `onResolved` runs in this transaction: if it throws, the decision is not recorded.
 */
export const decideCase = defineCommand('approvals.decide', async (ctx, input: DecideInput): Promise<CaseStatus> =>
  decideStep(ctx, input, { userId: await approvalUserId(ctx), personId: await linkedPersonOf(ctx) }),
);

/** Who decides: the Host User and the Person linked to them. */
export interface Decider {
  readonly userId: string | null;
  readonly personId: Id | null;
}

/** The decision itself, for `decideCase` and for the demo seed, which decides as the story's people. */
export async function decideStep(ctx: CommandContext, input: DecideInput, decider: Decider): Promise<CaseStatus> {
  const row = await lockCase(ctx, input.caseId);
  ctx.expectVersion(row.version);
  if (row.state !== 'pending') throw refuse('domain_rule_violated', 'case_not_open');
  if (row.stageIndex === null || row.blocked) throw refuse('domain_rule_violated', 'stage_blocked');
  const type = typeOf(row);
  const { userId, personId } = decider;
  const pending = (await stageSteps(ctx, row, row.stageIndex)).filter(step => step.state === 'pending');
  let step = pending.find(item => (userId !== null && item.approverUserId === userId) || (personId !== null && item.approverPersonId === personId));
  let actedAs: ActedAs = 'approver';
  if (!step && personId) {
    const standsFor = await substitutedFor(ctx, { substitutePersonId: personId, requestType: row.requestType });
    step = pending.find(item => item.kind !== 'sole_authority' && item.approverPersonId !== null && standsFor.includes(item.approverPersonId));
    if (step) actedAs = 'substitute';
  }
  if (!step) throw refuse('no_access', 'not_an_approver');
  const exclusions = await exclusionsOf(ctx, scopeFor(row, type, approvalsToday(ctx)), requesterOf(row));
  // A Substitute stands in for an approver the case does not exclude: an exclusion is never decided around.
  if (actedAs === 'substitute' && exclusionOf({ personId: step.approverPersonId, userId: step.approverUserId }, exclusions)) throw refuse('domain_rule_violated', 'excluded_person');
  const comment = input.comment?.trim() || null;
  const statement = input.statement?.trim() || null;
  if (step.kind === 'sole_authority') {
    if (!statement) throw refuse('invalid_input', 'statement_required', 'statement');
    actedAs = 'sole_authority';
  }
  else {
    const excluded = exclusionOf({ personId, userId }, exclusions);
    if (excluded) throw refuse('domain_rule_violated', excluded);
  }
  if (input.outcome !== 'approved' && !comment) throw refuse('invalid_input', 'comment_required', 'comment');
  if (!(await stillAuthorized(ctx, row, step))) throw refuse('no_access', 'authority_lost');

  const now = ctx.clock.now();
  const [decision] = await ctx.tx.insert(approvalDecision).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    stepId: step.id,
    round: row.round,
    caseRevision: row.revision,
    caseVersion: row.version,
    outcome: input.outcome,
    comment: actedAs === 'sole_authority' ? statement : comment,
    actorUserId: userId,
    actorPersonId: personId,
    actedAs,
    onBehalfOfPersonId: actedAs === 'substitute' ? step.approverPersonId : null,
    decidedAt: now,
  }).returning();
  await ctx.tx.update(approvalStep).set({ state: input.outcome, settledAt: now })
    .where(and(eq(approvalStep.organizationId, ctx.organization.id), eq(approvalStep.id, step.id)));
  const advanced = await advance(ctx, row, step.seat);
  const after = advanced.version === row.version ? await update(ctx, advanced, {}) : advanced;
  await recordAuditEvent(ctx, {
    action: 'approvals.approval_case.decided',
    subject: auditSubjectOf(after),
    changes: [
      { table: approvalDecision, id: decision!.id, fields: [{ column: approvalDecision.outcome, to: input.outcome }, { column: approvalDecision.actedAs, to: actedAs }] },
      { table: approvalCase, id: row.id, fields: [{ column: approvalCase.state, from: row.state, to: after.state }] },
    ],
  });
  return statusOf(after);
}

/** Withdraws an open case: by its requester, or by a manager of approvals (send the version). */
export const withdrawCase = defineCommand('approvals.withdraw', async (ctx, input: { caseId: Id; reason?: string | null }): Promise<CaseStatus> => {
  const row = await lockCase(ctx, input.caseId);
  const userId = await approvalUserId(ctx);
  const personId = await linkedPersonOf(ctx);
  const requester = (userId !== null && row.requesterUserId === userId) || (personId !== null && row.requesterPersonId === personId);
  if (!requester && !ctx.can(MANAGE)) throw notFound();
  ctx.expectVersion(row.version);
  if (!(OPEN_CASE_STATES as readonly string[]).includes(row.state)) throw refuse('domain_rule_violated', 'case_not_open');
  const closed = await closeCase(ctx, row, 'withdrawn');
  await recordAuditEvent(ctx, {
    action: 'approvals.approval_case.withdrawn',
    subject: auditSubjectOf(closed),
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    changes: [{ table: approvalCase, id: row.id, fields: [{ column: approvalCase.state, from: row.state, to: 'withdrawn' }] }],
  });
  return statusOf(closed);
});

/**
 * Cancels an open case because the area's record no longer needs a decision (it was deleted or
 * superseded by another request). For areas, inside their own command; no route offers it.
 */
export const cancelCase = defineCommand('approvals.cancel', async (ctx, input: { caseId: Id; reason: string }): Promise<CaseStatus> => {
  const row = await lockCase(ctx, input.caseId);
  if (!(OPEN_CASE_STATES as readonly string[]).includes(row.state)) throw refuse('domain_rule_violated', 'case_not_open');
  const closed = await closeCase(ctx, row, 'cancelled');
  await recordAuditEvent(ctx, {
    action: 'approvals.approval_case.cancelled',
    subject: auditSubjectOf(closed),
    reason: input.reason,
    changes: [{ table: approvalCase, id: row.id, fields: [{ column: approvalCase.state, from: row.state, to: 'cancelled' }] }],
  });
  return statusOf(closed);
});

export interface ReassignInput {
  readonly caseId: Id;
  /** The pending step to hand over; absent for a blocked stage, which gets a decider. */
  readonly stepId?: Id | null;
  readonly personId: Id;
  readonly reason: string;
}

/**
 * Hands a pending step of the active stage, or a blocked stage, to a named person (a manager of
 * approvals; send the case's version). Never to the requester, a Person the request is about or a
 * person the case excludes.
 */
export const reassignStep = defineCommand('approvals.reassign', async (ctx, input: ReassignInput): Promise<CaseStatus> => {
  if (!ctx.can(MANAGE)) throw new HuvelaError('no_permission', { params: { permission: MANAGE }, message: 'approvals: reassign' });
  const row = await lockCase(ctx, input.caseId);
  ctx.expectVersion(row.version);
  if (row.state !== 'pending' || row.stageIndex === null) throw refuse('domain_rule_violated', 'case_not_open');
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', 'reason');
  const type = typeOf(row);
  const exclusions = await exclusionsOf(ctx, scopeFor(row, type, approvalsToday(ctx)), requesterOf(row));
  const excluded = exclusionOf({ personId: input.personId, userId: null }, exclusions);
  if (excluded) throw refuse('domain_rule_violated', excluded, 'personId');
  const names = await people(ctx).displayNames(ctx, { personIds: [input.personId], purpose: 'everyday' });
  if (!names.has(input.personId)) throw refuse('invalid_input', 'unknown_person', 'personId');
  const route = await routeOf(ctx, row);
  const stage = route.stages[row.stageIndex]!;
  let seat = FALLBACK_SEAT;
  if (input.stepId) {
    const step = (await stageSteps(ctx, row, row.stageIndex)).find(item => item.id === input.stepId && item.state === 'pending');
    if (!step) throw refuse('invalid_input', 'step_not_pending', 'stepId');
    seat = step.seat;
    await ctx.tx.update(approvalStep).set({ state: 'removed', settledAt: ctx.clock.now() })
      .where(and(eq(approvalStep.organizationId, ctx.organization.id), eq(approvalStep.id, step.id)));
  }
  else if (!row.blocked) {
    throw refuse('invalid_input', 'step_required', 'stepId');
  }
  const [added] = await insertSteps(ctx, row, { index: row.stageIndex, key: stage.key }, [
    { seat, rule: { kind: 'person', personId: input.personId }, kind: 'reassigned', candidate: { personId: input.personId, userId: null } },
  ], null);
  const after = await update(ctx, row, { blocked: false });
  await recordAuditEvent(ctx, {
    action: 'approvals.approval_step.reassigned',
    subject: auditSubjectOf(after),
    reason,
    changes: [{ table: approvalStep, id: added!.id, fields: [approvalStep.approverPersonId, approvalStep.kind] }],
  });
  return statusOf(after);
});

/**
 * The state of a case, for the area that owns its subject (the area decides who may see its own
 * record; the trail stays behind `caseTrail`). `null` when the Organization has no such case.
 */
export const caseState = defineQuery('approvals.caseState', async (ctx, input: { caseId: Id }): Promise<CaseStatus | null> => {
  const row = await findCase(ctx, input.caseId);
  return row ? statusOf(row) : null;
});
