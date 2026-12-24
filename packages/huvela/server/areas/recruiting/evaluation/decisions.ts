/**
 * Decisions: an immutable record on a Candidacy at a `decision` stage, taken by the holder of the
 * Opening's decision right (the hiring manager by default, the lead recruiter, or both concurring),
 * with the people present, a rationale (required to advance or to reject), an optional sitting date
 * shared by Decisions taken together and the scorecards that existed. The decider is never the
 * candidate; a hiring manager who manages the candidate today records a conflict note. A later
 * Decision of the same capacity supersedes an earlier one.
 *
 * The current Decision answers the candidacies group's guard 2: a Candidacy enters the `offer`
 * stage only with a current Decision to advance (`advancedByDecision`).
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { reachedCandidacy } from '../candidacies/access';
import { recruitingCandidacy } from '../candidacies/schema';
import { actorId, groupErrors, text } from '../configuration/errors';
import { recruitingToday } from '../configuration/kinds';
import { type OpeningRow, findOpening, liveStages } from '../openings/openings';
import { recruitingOpening } from '../openings/schema';
import { type TeamCapacities, capacitiesOn } from './access';
import { DECISION_OUTCOMES, type DecisionOutcome, type DecisionStatus, MAX_TEXT, deciderRole, decisionStatus, latestDecision, rationaleRequired } from './domain/model';
import { decisionKind } from './kinds';
import { effectiveStates, roundsOf, scorecardsOf } from './scorecards';
import { recruitingDecision } from './schema';

const { refuse } = groupErrors('evaluation');

export type DecisionRow = typeof recruitingDecision.$inferSelect;

export interface DecideInput {
  readonly candidacyId: Id;
  readonly outcome: DecisionOutcome;
  readonly rationale?: string | null;
  readonly presentPersonIds?: readonly Id[];
  readonly sittingOn?: string | null;
  /** Required when the decider manages the candidate today (an internal candidate). */
  readonly conflictNote?: string | null;
}

export interface DecisionResult {
  readonly id: Id;
  readonly outcome: DecisionOutcome;
  readonly status: DecisionStatus;
}

export async function decisionsOf(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<DecisionRow[]> {
  if (candidacyIds.length === 0) return [];
  return ctx.tx.select().from(recruitingDecision)
    .where(and(eq(recruitingDecision.organizationId, ctx.organization.id), inArray(recruitingDecision.candidacyId, [...candidacyIds])))
    .orderBy(asc(recruitingDecision.serial), asc(recruitingDecision.at), asc(recruitingDecision.createdAt));
}

type Policy = Pick<OpeningRow, 'decisionRight' | 'decisionPolicyRevision'>;
const underPolicy = (policy: Policy, rows: readonly DecisionRow[]) => rows.filter(row => row.policyRevision === policy.decisionPolicyRevision);

export const statusUnderPolicy = (policy: Policy, rows: readonly DecisionRow[]): DecisionStatus =>
  decisionStatus(policy.decisionRight, underPolicy(policy, rows));

export function decisionCapacity(policy: Policy, capacities: TeamCapacities, rows: readonly DecisionRow[]) {
  if (policy.decisionRight !== 'both') return deciderRole(policy.decisionRight, capacities);
  const current = underPolicy(policy, rows);
  return deciderRole('both', {
    hiringManager: capacities.hiringManager && latestDecision(current, 'lead_recruiter')?.deciderPersonId !== capacities.personId,
    leadRecruiter: capacities.leadRecruiter && latestDecision(current, 'hiring_manager')?.deciderPersonId !== capacities.personId,
  });
}

/** The current Decision of each Candidacy, under its Opening's right. */
export async function statusesOf(ctx: OperationContext, candidacies: readonly { readonly id: Id; readonly openingId: Id }[]): Promise<ReadonlyMap<Id, DecisionStatus>> {
  if (candidacies.length === 0) return new Map();
  const rows = await decisionsOf(ctx, candidacies.map(item => item.id));
  const openings = await ctx.tx.select().from(recruitingOpening).where(and(eq(recruitingOpening.organizationId, ctx.organization.id),
    inArray(recruitingOpening.id, [...new Set(candidacies.map(item => item.openingId))])));
  const policies = new Map(openings.map(row => [row.id, row]));
  return new Map(candidacies.map(item => [item.id, statusUnderPolicy(policies.get(item.openingId)!, rows.filter(row => row.candidacyId === item.id))]));
}

/** Whether the actor manages the candidate in one of their current relationships. */
async function managesCandidate(ctx: OperationContext, deciderPersonId: Id, candidatePersonId: Id): Promise<boolean> {
  const on = recruitingToday(ctx);
  for (const relationship of await people(ctx).relationshipsOf(ctx, { personId: candidatePersonId, on })) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: relationship.relationshipId, on });
    if (manager.relationshipId === null) continue;
    if ((await people(ctx).employment(ctx, { relationshipId: manager.relationshipId }))?.personId === deciderPersonId) return true;
  }
  return false;
}

/** Records a Decision on a Candidacy at a decision stage, by the holder of its Opening's decision right. */
export const decide = defineCommand('recruiting.decide', async (ctx, input: DecideInput): Promise<DecisionResult> => {
  await reachedCandidacy(ctx, input.candidacyId);
  const [locked] = await ctx.tx.select({ openingId: recruitingCandidacy.openingId }).from(recruitingCandidacy)
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, input.candidacyId))).for('update');
  if (locked) await findOpening(ctx, locked.openingId, { lock: true });
  const { row } = await reachedCandidacy(ctx, input.candidacyId);
  if (row.state !== 'active') throw refuse('domain_rule_violated', 'candidacy_closed');
  const stage = (await liveStages(ctx, [row.openingId])).find(item => item.id === row.stageId);
  if (!stage || stage.kind !== 'decision') throw refuse('domain_rule_violated', 'not_at_decision_stage');
  const capacities = await capacitiesOn(ctx, row.openingId);
  const policy = await findOpening(ctx, row.openingId);
  const prior = await decisionsOf(ctx, [row.id]);
  const decidedAs = capacities.personId === null ? null : decisionCapacity(policy, capacities, prior);
  if (decidedAs === null || capacities.personId === null || capacities.personId === row.personId) throw refuse('no_access', 'no_decision_right');
  if (!(DECISION_OUTCOMES as readonly string[]).includes(input.outcome)) throw refuse('invalid_input', 'outcome_invalid', ['outcome']);
  const rationale = text(input.rationale);
  if (rationaleRequired(input.outcome) && rationale === null) throw refuse('invalid_input', 'rationale_required', ['rationale']);
  if (rationale !== null && rationale.length > MAX_TEXT) throw refuse('invalid_input', 'text_too_long', ['rationale']);
  const conflictNote = text(input.conflictNote);
  if (conflictNote !== null && conflictNote.length > MAX_TEXT) throw refuse('invalid_input', 'text_too_long', ['conflictNote']);
  if (decidedAs === 'hiring_manager' && conflictNote === null && await managesCandidate(ctx, capacities.personId, row.personId)) {
    throw refuse('invalid_input', 'conflict_note_required', ['conflictNote']);
  }
  let sittingOn: LocalDate | null = null;
  if (input.sittingOn) {
    if (!LocalDate.is(input.sittingOn)) throw refuse('invalid_input', 'sitting_on_invalid', ['sittingOn']);
    sittingOn = input.sittingOn;
  }
  const present = [...new Set(input.presentPersonIds ?? [])];
  if (present.length > 20 || present.includes(row.personId)) throw refuse('invalid_input', 'present_invalid', ['presentPersonIds']);
  const scorecards = await scorecardsOf(ctx, (await roundsOf(ctx, [row.id])).map(round => round.id));
  const states = await effectiveStates(ctx, scorecards);
  const existing = scorecards.filter(item => states.get(item.id) === 'submitted').map(item => item.id);
  const [decision] = await ctx.tx.insert(recruitingDecision).values({
    organizationId: ctx.organization.id,
    candidacyId: row.id,
    stageId: stage.id,
    outcome: input.outcome,
    decidedAs,
    policyRevision: policy.decisionPolicyRevision,
    serial: (prior.at(-1)?.serial ?? 0) + 1,
    deciderPersonId: capacities.personId,
    present,
    rationale,
    conflictNote,
    scorecardIds: existing,
    sittingOn,
    at: ctx.clock.now(),
    recordedBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.decision.recorded',
    subject: { kind: decisionKind, id: decision!.id, personId: row.personId, legalEntityId: row.legalEntityId },
    changes: [{ table: recruitingDecision, id: decision!.id, fields: [{ column: recruitingDecision.outcome, to: input.outcome }, { column: recruitingDecision.decidedAs, to: decidedAs }, { column: recruitingDecision.policyRevision, to: policy.decisionPolicyRevision }, recruitingDecision.rationale, recruitingDecision.conflictNote] }],
  });
  const status = statusUnderPolicy(policy, [...prior, decision!]);
  return { id: decision!.id, outcome: decision!.outcome, status };
});

/** The Candidacies of `candidacyIds` whose current Decision is to advance to the offer (guard 2). */
export async function advancedByDecision(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<ReadonlySet<Id>> {
  if (candidacyIds.length === 0) return new Set();
  const candidacies = await ctx.tx.select({ id: recruitingCandidacy.id, openingId: recruitingCandidacy.openingId }).from(recruitingCandidacy)
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), inArray(recruitingCandidacy.id, [...candidacyIds])));
  const statuses = await statusesOf(ctx, candidacies);
  return new Set(candidacies.filter((item) => {
    const status = statuses.get(item.id);
    return status?.state === 'decided' && status.outcome === 'advance_to_offer';
  }).map(item => item.id));
}
