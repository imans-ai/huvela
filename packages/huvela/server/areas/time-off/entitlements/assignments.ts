/**
 * Which Leave Policy applies to a relationship for an Absence Type. A policy's audience names Legal
 * Entities, Establishments, relationship kinds, Worker Categories and units (with their
 * descendants), each list empty meaning "anyone". The resolved answer is stored per relationship
 * and type on a Timeline (`time_off_policy_assignment` over an assignment slot):
 *
 * - one matching active policy: `assigned`;
 * - two or more: `conflict`, which assigns nothing and appears on HR's worklist until a person
 *   chooses (`resolveAssignmentConflict`);
 * - none, or a relationship whose traits do not accrue leave: `unassigned`;
 * - an individual override (`assignPolicy`) is kept by later re-resolutions.
 *
 * Re-resolution runs when a relationship is confirmed, when a Movement changes a matching fact and
 * in every reconciliation; it writes a Change only when the answer differs.
 */
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { RELATIONSHIP_KINDS, type RelationshipKind, type RelationshipPredicate, relationshipFacts, relationshipMatches } from '../../../kernel/people-port';
import { type TimelineReading, defineTimeline } from '../../../kernel/timeline';
import { LocalDate } from '../../../kernel/time';
import { traits } from '../../people';
import { authorizeAbout, readAnchored } from './access';
import type { PolicyRules } from './domain/policy';
import { Quantity } from './domain/quantity';
import { refuse } from './errors';
import { entitlementsToday } from './kinds';
import { type RelationshipAnchors, anchorsOf } from './lots';
import { type PolicyAudience, timeOffAssignmentSlot, timeOffPolicy, timeOffPolicyAssignment, timeOffPolicyVersion } from './schema';

export const assignmentSlotKind = defineSubjectKind('time_off_assignment_slot');

export const assignmentTimeline = defineTimeline({
  name: 'time-off.policy_assignment',
  table: timeOffPolicyAssignment,
  subject: assignmentSlotKind,
  async anchors(ctx, subjectId) {
    const [slot] = await ctx.tx.select().from(timeOffAssignmentSlot)
      .where(and(eq(timeOffAssignmentSlot.organizationId, ctx.organization.id), eq(timeOffAssignmentSlot.id, subjectId)))
      .limit(1);
    return slot ? { legalEntityId: slot.legalEntityId, personId: slot.personId, employmentRelationshipId: slot.relationshipId } : {};
  },
});

export type PolicyRow = typeof timeOffPolicy.$inferSelect;
export type PolicyVersionRow = typeof timeOffPolicyVersion.$inferSelect;

/** An active policy with the version in force on a date. */
export interface PolicyInForce {
  readonly policy: PolicyRow;
  readonly version: PolicyVersionRow;
}

/** The version of a policy in force on a date: the latest whose `valid_from` is on or before it. */
export async function versionOn(ctx: OperationContext, policyId: Id, on: LocalDate): Promise<PolicyVersionRow | null> {
  const [row] = await ctx.tx.select().from(timeOffPolicyVersion)
    .where(and(eq(timeOffPolicyVersion.organizationId, ctx.organization.id), eq(timeOffPolicyVersion.policyId, policyId), lte(timeOffPolicyVersion.validFrom, on)))
    .orderBy(desc(timeOffPolicyVersion.number))
    .limit(1);
  return row ?? null;
}

/** Every active policy of a type, with its version on a date. */
export async function activePolicies(ctx: OperationContext, input: { absenceTypeCode?: string; on: LocalDate }): Promise<PolicyInForce[]> {
  const conditions = [eq(timeOffPolicy.organizationId, ctx.organization.id), eq(timeOffPolicy.state, 'active')];
  if (input.absenceTypeCode) conditions.push(eq(timeOffPolicy.absenceTypeCode, input.absenceTypeCode));
  const policies = await ctx.tx.select().from(timeOffPolicy).where(and(...conditions));
  const found: PolicyInForce[] = [];
  for (const policy of policies) {
    const version = await versionOn(ctx, policy.id, input.on);
    if (version) found.push({ policy, version });
  }
  return found;
}

/** An audience as Relationship Predicates: every list that names something is one predicate. */
export function audiencePredicates(audience: PolicyAudience): RelationshipPredicate[] {
  const predicates: RelationshipPredicate[] = [];
  if (audience.legalEntityIds.length > 0) predicates.push({ kind: 'legal_entity', values: [...audience.legalEntityIds] });
  if (audience.establishmentIds.length > 0) predicates.push({ kind: 'establishment', values: [...audience.establishmentIds] });
  if (audience.relationshipKinds.length > 0) predicates.push({ kind: 'relationship_kind', values: audience.relationshipKinds.filter(isRelationshipKind) });
  if (audience.workerCategories.length > 0) predicates.push({ kind: 'worker_category', values: [...audience.workerCategories] });
  if (audience.unitIds.length > 0) predicates.push({ kind: 'unit', values: [...audience.unitIds], descendants: true });
  return predicates;
}

const isRelationshipKind = (value: string): value is RelationshipKind => (RELATIONSHIP_KINDS as readonly string[]).includes(value);

/** Whether a relationship falls inside an audience on a date (units include their descendants). */
export async function inAudience(ctx: OperationContext, audience: PolicyAudience, relationship: RelationshipAnchors, on: LocalDate): Promise<boolean> {
  const predicates = audiencePredicates(audience);
  if (predicates.length === 0) return true;
  const [facts] = await relationshipFacts(ctx, { on, relationshipIds: [relationship.id] });
  return facts !== undefined && relationshipMatches(predicates, facts, on);
}

/** What the resolution answers before it is stored. */
export interface ResolvedAssignment {
  readonly state: 'assigned' | 'conflict' | 'unassigned';
  readonly policyId: Id | null;
  readonly conflictPolicyIds: readonly Id[];
}

/** Resolves the policy for a relationship and type on a date from the audiences, ignoring overrides. */
export async function resolveFromAudiences(ctx: OperationContext, relationship: RelationshipAnchors, absenceTypeCode: string, on: LocalDate): Promise<ResolvedAssignment> {
  const facts = await traits(ctx, { relationshipId: relationship.id, date: on });
  if (!facts.accruesLeave) return { state: 'unassigned', policyId: null, conflictPolicyIds: [] };
  const matching: Id[] = [];
  for (const item of await activePolicies(ctx, { absenceTypeCode, on })) {
    if (await inAudience(ctx, item.version.audience, relationship, on)) matching.push(item.policy.id);
  }
  if (matching.length === 1) return { state: 'assigned', policyId: matching[0]!, conflictPolicyIds: [] };
  if (matching.length > 1) return { state: 'conflict', policyId: null, conflictPolicyIds: matching };
  return { state: 'unassigned', policyId: null, conflictPolicyIds: [] };
}

async function slotFor(ctx: CommandContext, relationship: RelationshipAnchors, absenceTypeCode: string): Promise<Id> {
  const [existing] = await ctx.tx.select({ id: timeOffAssignmentSlot.id }).from(timeOffAssignmentSlot)
    .where(and(eq(timeOffAssignmentSlot.organizationId, ctx.organization.id), eq(timeOffAssignmentSlot.relationshipId, relationship.id), eq(timeOffAssignmentSlot.absenceTypeCode, absenceTypeCode)))
    .limit(1);
  if (existing) return existing.id;
  const [inserted] = await ctx.tx.insert(timeOffAssignmentSlot).values({
    organizationId: ctx.organization.id,
    relationshipId: relationship.id,
    personId: relationship.personId,
    legalEntityId: relationship.legalEntityId,
    absenceTypeCode,
  }).returning({ id: timeOffAssignmentSlot.id });
  return inserted!.id;
}

type AssignmentValue = typeof timeOffPolicyAssignment.$inferSelect;

async function slotId(ctx: OperationContext, relationshipId: Id, absenceTypeCode: string): Promise<Id | null> {
  const [row] = await ctx.tx.select({ id: timeOffAssignmentSlot.id }).from(timeOffAssignmentSlot)
    .where(and(eq(timeOffAssignmentSlot.organizationId, ctx.organization.id), eq(timeOffAssignmentSlot.relationshipId, relationshipId), eq(timeOffAssignmentSlot.absenceTypeCode, absenceTypeCode)))
    .limit(1);
  return row?.id ?? null;
}

/** The stored assignment of a relationship and type on a date, or `unknown` before the first resolution. */
export async function assignmentAt(ctx: OperationContext, input: { relationshipId: Id; absenceTypeCode: string; on: LocalDate }): Promise<TimelineReading<Omit<AssignmentValue, 'id'>> | { state: 'unknown'; knownFrom: null }> {
  const slot = await slotId(ctx, input.relationshipId, input.absenceTypeCode);
  if (!slot) return { state: 'unknown', knownFrom: null };
  return assignmentTimeline.at(ctx, { subjectId: slot, date: input.on }) as Promise<TimelineReading<Omit<AssignmentValue, 'id'>>>;
}

/** The policy (with its version on the date) assigned to a relationship for a type, or `null`. */
export async function policyFor(ctx: OperationContext, input: { relationshipId: Id; absenceTypeCode: string; on: LocalDate }): Promise<PolicyInForce | null> {
  const reading = await assignmentAt(ctx, input);
  if (reading.state !== 'known' || reading.value.state !== 'assigned' || !reading.value.policyId) return null;
  const policyId = reading.value.policyId;
  const [policy] = await ctx.tx.select().from(timeOffPolicy).where(and(eq(timeOffPolicy.organizationId, ctx.organization.id), eq(timeOffPolicy.id, policyId))).limit(1);
  const version = policy ? await versionOn(ctx, policy.id, input.on) : null;
  return policy && version ? { policy, version } : null;
}

/** How far below zero a request may take the balance: the assigned policy's limit, else nothing. */
export async function negativeLimitFor(ctx: OperationContext, input: { relationshipId: Id; absenceTypeCode: string; on: LocalDate }): Promise<Quantity> {
  const found = await policyFor(ctx, input);
  const rules = found?.version.rules as PolicyRules | undefined;
  return rules && Quantity.is(rules.negativeLimit) ? rules.negativeLimit : Quantity.zero;
}

/**
 * Brings a relationship's stored assignment for a type in line with the audiences on a date. An
 * individual override is kept. Writes a Change only when the answer differs; returns the answer.
 */
export async function reassign(ctx: CommandContext, relationship: RelationshipAnchors, absenceTypeCode: string, on: LocalDate): Promise<ResolvedAssignment> {
  const slot = await slotFor(ctx, relationship, absenceTypeCode);
  const current = await assignmentTimeline.at(ctx, { subjectId: slot, date: on });
  if (current.state === 'known' && current.value.override === 'individual') {
    return { state: current.value.state, policyId: current.value.policyId, conflictPolicyIds: current.value.conflictPolicyIds };
  }
  const resolved = await resolveFromAudiences(ctx, relationship, absenceTypeCode, on);
  const same = current.state === 'known' && current.value.state === resolved.state && current.value.policyId === resolved.policyId
    && current.value.conflictPolicyIds.join(',') === resolved.conflictPolicyIds.join(',');
  if (same) return resolved;
  if (current.state === 'unknown' && resolved.state === 'unassigned') return resolved;
  const from = LocalDate.max(on, relationship.start);
  await assignmentTimeline.change(ctx, {
    subjectId: slot,
    from,
    value: { state: resolved.state, policyId: resolved.policyId, override: 'resolved', conflictPolicyIds: [...resolved.conflictPolicyIds] },
    reason: 'time-off.assignment.resolved',
  });
  return resolved;
}

export interface AssignPolicyInput {
  readonly relationshipId: Id;
  readonly absenceTypeCode: string;
  /** `null` takes the relationship out of every policy for the type. */
  readonly policyId: Id | null;
  readonly from: LocalDate;
  readonly reason: string;
}

/**
 * An individual assignment by HR: the policy chosen for one relationship and type from a date, kept
 * by later re-resolutions. Also how a conflict is resolved.
 */
export const assignPolicy = defineCommand('time-off.assignPolicy', async (ctx, input: AssignPolicyInput): Promise<{ readonly slotId: Id }> => {
  const relationship = await anchorsOf(ctx, input.relationshipId);
  await authorizeAbout(ctx, { capability: 'huvela.time_off.manage', relationship });
  if (!input.reason.trim()) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (input.policyId) {
    const [policy] = await ctx.tx.select().from(timeOffPolicy)
      .where(and(eq(timeOffPolicy.organizationId, ctx.organization.id), eq(timeOffPolicy.id, input.policyId)))
      .limit(1);
    if (!policy || policy.state !== 'active' || policy.absenceTypeCode !== input.absenceTypeCode) throw refuse('invalid_input', 'policy_not_for_type', ['policyId']);
  }
  const slot = await slotFor(ctx, relationship, input.absenceTypeCode);
  const from = LocalDate.max(input.from, relationship.start);
  const value = { state: input.policyId ? 'assigned' as const : 'unassigned' as const, policyId: input.policyId, override: 'individual' as const, conflictPolicyIds: [] };
  // The person's choice holds from its date on, over whatever the audiences resolved later.
  const at = await assignmentTimeline.at(ctx, { subjectId: slot, date: from });
  if (at.state === 'known') {
    await assignmentTimeline.correct(ctx, { subjectId: slot, from, to: null, value, reason: input.reason });
  }
  else {
    await assignmentTimeline.change(ctx, { subjectId: slot, from, value, reason: input.reason });
    if (at.knownFrom !== null && LocalDate.compare(at.knownFrom, from) > 0) {
      await assignmentTimeline.correct(ctx, { subjectId: slot, from: at.knownFrom, to: null, value, reason: input.reason });
    }
  }
  await recordAuditEvent(ctx, {
    action: 'time-off.assignment.set',
    subject: { kind: assignmentSlotKind, id: slot, personId: relationship.personId, legalEntityId: relationship.legalEntityId, employmentRelationshipId: relationship.id },
    reason: input.reason,
    changes: [{ table: timeOffAssignmentSlot, id: slot, fields: [timeOffAssignmentSlot.absenceTypeCode] }],
  });
  return { slotId: slot };
});

/** A conflict resolved by choosing one of the matching policies: an individual assignment. */
export const resolveAssignmentConflict = defineCommand('time-off.resolveAssignmentConflict', async (ctx, input: AssignPolicyInput): Promise<{ readonly slotId: Id }> =>
  assignPolicy(ctx, input));

export interface AssignmentConflictView {
  readonly slotId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly absenceTypeCode: string;
  readonly since: LocalDate;
  readonly policies: readonly { readonly id: Id; readonly name: string }[];
}

/** HR's worklist of relationships two policies matched, in the viewer's population. */
export const assignmentConflicts = defineQuery('time-off.assignmentConflicts', async (ctx, _input: Record<string, never>): Promise<readonly AssignmentConflictView[]> => {
  const today = entitlementsToday(ctx);
  const rows = await readAnchored<{ id: Id; relationshipId: Id; personId: Id; absenceTypeCode: string; since: LocalDate; conflictPolicyIds: readonly Id[] }>(ctx, {
    lens: 'hr',
    subjectKind: assignmentSlotKind,
    table: timeOffAssignmentSlot,
    tables: [timeOffAssignmentSlot, timeOffPolicyAssignment],
    query: (where, select) => ctx.tx.select({
      ...select,
      id: timeOffAssignmentSlot.id,
      relationshipId: timeOffAssignmentSlot.relationshipId,
      personId: timeOffAssignmentSlot.personId,
      absenceTypeCode: timeOffAssignmentSlot.absenceTypeCode,
      since: timeOffPolicyAssignment.validFrom,
      conflictPolicyIds: timeOffPolicyAssignment.conflictPolicyIds,
    }).from(timeOffAssignmentSlot)
      .innerJoin(timeOffPolicyAssignment, and(
        eq(timeOffPolicyAssignment.organizationId, timeOffAssignmentSlot.organizationId),
        eq(timeOffPolicyAssignment.subjectId, timeOffAssignmentSlot.id),
      ))
      .where(and(
        eq(timeOffAssignmentSlot.organizationId, ctx.organization.id),
        eq(timeOffPolicyAssignment.state, 'conflict'),
        sql`${timeOffPolicyAssignment.supersededAt} is null`,
        lte(timeOffPolicyAssignment.validFrom, today),
        sql`(${timeOffPolicyAssignment.validTo} is null or ${timeOffPolicyAssignment.validTo} > ${today})`,
        where,
      )),
  });
  const policyIds = [...new Set(rows.flatMap(row => row.conflictPolicyIds ?? []))];
  const names = policyIds.length === 0
    ? []
    : await ctx.tx.select({ id: timeOffPolicy.id, name: timeOffPolicy.name }).from(timeOffPolicy)
        .where(and(eq(timeOffPolicy.organizationId, ctx.organization.id), inArray(timeOffPolicy.id, policyIds)));
  return rows.flatMap(row => (row.relationshipId && row.personId && row.absenceTypeCode && row.since
    ? [{
        slotId: row.id,
        relationshipId: row.relationshipId,
        personId: row.personId,
        absenceTypeCode: row.absenceTypeCode,
        since: row.since,
        policies: (row.conflictPolicyIds ?? []).map(id => ({ id, name: names.find(item => item.id === id)?.name ?? '' })),
      }]
    : []));
});
