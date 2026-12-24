/**
 * Leave Policies as the Organization edits them (ADR 0031): a policy for one Absence Type whose
 * entitlement source is a policy, with immutable versions built from the closed method set and an
 * audience.
 *
 * - `savePolicy`: creates a policy or adds a version from a date (`If-Match` on the policy). A new
 *   version applies to the open cycle only; closed cycles are never rewritten and a manual
 *   adjustment is never regenerated. Saving schedules a reconciliation of every Legal Entity the
 *   audience reaches, so assignments and postings follow at once.
 * - `simulatePolicy`: before saving, what the rules would post in the open cycle for real people of
 *   the audience (up to 25, inside the viewer's population), against what they hold now.
 * - `listPolicies`, `policyDetail`: the settings screen, with the "records and your own policies
 *   only" notice on a Legal Entity whose pack has no regime.
 */
import { and, asc, desc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability } from '../../../kernel/country';
import { defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { schedule } from '../../../kernel/scheduler';
import { getLegalEntity, listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { relationshipsIn } from '../../people';
import { type TypeName, typeFacts } from './absence-core';
import { actorName } from './actor';
import { VIEW } from './access';
import { inAudience } from './assignments';
import { figuresOf } from './domain/ledger';
import { type PlannedCycle, type PolicyRules, cycleContaining, planCycle, policyProblems } from './domain/policy';
import { Quantity } from './domain/quantity';
import { notFound, refuse } from './errors';
import { entitlementsToday, policyKind } from './kinds';
import { lotsWithEntries } from './lots';
import { entitlementRegimesPort } from './ports';
import type { POLICY_STATES, PolicyAudience } from './schema';
import { timeOffPolicy, timeOffPolicyVersion } from './schema';
import { reconcileWork } from './work';

export type PolicyState = (typeof POLICY_STATES)[number];

export interface SavePolicyInput {
  /** Absent for a new policy. */
  readonly id?: Id | null;
  readonly name: string;
  readonly absenceTypeCode: string;
  readonly rules: PolicyRules;
  readonly audience: PolicyAudience;
  /** The version applies from this date (to the cycle open on it). */
  readonly validFrom: LocalDate;
  readonly state: PolicyState;
  readonly note?: string | null;
}

export interface PolicyView {
  readonly id: Id;
  readonly name: string;
  readonly absenceTypeCode: string;
  readonly absenceTypeName: TypeName | null;
  readonly state: PolicyState;
  readonly currentVersion: number;
  readonly version: number;
  readonly rules: PolicyRules | null;
  readonly audience: PolicyAudience | null;
  readonly validFrom: LocalDate | null;
}

async function checkPolicy(ctx: Parameters<typeof typeFacts>[0], input: SavePolicyInput): Promise<void> {
  if (!input.name.trim()) throw refuse('invalid_input', 'name_required', ['name']);
  const type = await typeFacts(ctx, { code: input.absenceTypeCode, legalEntityId: await someEntity(ctx, input.audience), on: input.validFrom });
  if (!type) throw refuse('invalid_input', 'unknown_type', ['absenceTypeCode']);
  if (type.entitlementSource.kind !== 'policy') throw refuse('invalid_input', 'type_not_policy', ['absenceTypeCode']);
  if (type.unit !== input.rules.unit) throw refuse('invalid_input', 'unit_mismatch', ['rules', 'unit'], { unit: type.unit });
  const problem = policyProblems(input.rules)[0];
  if (problem) throw refuse('invalid_input', problem.code, ['rules', ...problem.field.split('.')]);
  for (const legalEntityId of input.audience.legalEntityIds) {
    const entity = await getLegalEntity(ctx, { id: legalEntityId });
    if (!entity) throw refuse('invalid_input', 'unknown_legal_entity', ['audience', 'legalEntityIds']);
  }
}

/** The Legal Entities a policy's audience reaches (every one when it names none). */
async function entitiesOf(ctx: Parameters<typeof listLegalEntities>[0], audience: PolicyAudience): Promise<Id[]> {
  if (audience.legalEntityIds.length > 0) return [...audience.legalEntityIds];
  return (await listLegalEntities(ctx, { includeInactive: false })).map(entity => entity.id);
}

/** A Legal Entity to resolve the policy's type for: the audience's first, else the Organization's first. */
async function someEntity(ctx: Parameters<typeof listLegalEntities>[0], audience: PolicyAudience): Promise<Id> {
  const first = audience.legalEntityIds[0] ?? (await listLegalEntities(ctx, { includeInactive: false }))[0]?.id;
  if (!first) throw refuse('invalid_input', 'unknown_legal_entity', ['audience', 'legalEntityIds']);
  return first;
}

/** Creates a policy or adds a version; schedules the reconciliation of every entity it reaches. */
export const savePolicy = defineCommand('time-off.savePolicy', async (ctx, input: SavePolicyInput): Promise<{ readonly id: Id; readonly versionNumber: number; readonly version: number }> => {
  await checkPolicy(ctx, input);
  let policy: typeof timeOffPolicy.$inferSelect;
  if (input.id) {
    const [existing] = await ctx.tx.select().from(timeOffPolicy)
      .where(and(eq(timeOffPolicy.organizationId, ctx.organization.id), eq(timeOffPolicy.id, input.id)))
      .for('update');
    if (!existing) throw notFound('time_off_policy');
    ctx.expectVersion(existing.version);
    if (existing.absenceTypeCode !== input.absenceTypeCode) throw refuse('invalid_input', 'type_is_fixed', ['absenceTypeCode']);
    const [latest] = await ctx.tx.select().from(timeOffPolicyVersion)
      .where(and(eq(timeOffPolicyVersion.organizationId, ctx.organization.id), eq(timeOffPolicyVersion.policyId, existing.id)))
      .orderBy(desc(timeOffPolicyVersion.number))
      .limit(1);
    if (latest && LocalDate.compare(input.validFrom, latest.validFrom) < 0) throw refuse('invalid_input', 'version_before_previous', ['validFrom'], { previous: latest.validFrom });
    const [updated] = await ctx.tx.update(timeOffPolicy)
      .set({ name: input.name.trim(), state: input.state, currentVersion: existing.currentVersion + 1, version: existing.version + 1 })
      .where(and(eq(timeOffPolicy.organizationId, ctx.organization.id), eq(timeOffPolicy.id, existing.id)))
      .returning();
    policy = updated!;
  }
  else {
    const [inserted] = await ctx.tx.insert(timeOffPolicy).values({
      organizationId: ctx.organization.id,
      name: input.name.trim(),
      absenceTypeCode: input.absenceTypeCode,
      state: input.state,
      currentVersion: 1,
    }).returning();
    policy = inserted!;
  }
  const [version] = await ctx.tx.insert(timeOffPolicyVersion).values({
    organizationId: ctx.organization.id,
    policyId: policy.id,
    number: policy.currentVersion,
    validFrom: input.validFrom,
    rules: input.rules,
    audience: input.audience,
    note: input.note?.trim() || null,
    createdBy: actorName(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: input.id ? 'time-off.policy.versioned' : 'time-off.policy.created',
    subject: { kind: policyKind, id: policy.id },
    ...(input.note ? { reason: input.note } : {}),
    changes: [
      { table: timeOffPolicy, id: policy.id, fields: [timeOffPolicy.name, timeOffPolicy.state, timeOffPolicy.currentVersion] },
      { table: timeOffPolicyVersion, id: version!.id, fields: [timeOffPolicyVersion.validFrom, timeOffPolicyVersion.rules, timeOffPolicyVersion.audience] },
    ],
  });
  if (input.state === 'active') {
    for (const legalEntityId of await entitiesOf(ctx, input.audience)) {
      await schedule(ctx, reconcileWork, {
        subject: { kind: policyKind, id: policy.id },
        key: `entity:${legalEntityId}`,
        due: ctx.clock.now(),
        payload: { legalEntityId },
      });
    }
  }
  return { id: policy.id, versionNumber: policy.currentVersion, version: policy.version };
});

export interface SimulatedPerson {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly cycle: { readonly from: LocalDate; readonly to: LocalDate } | null;
  /** What the rules would have posted in the open cycle by today. */
  readonly planned: string;
  /** The whole cycle's entitlement under the rules (for a front-loaded or periodic policy). */
  readonly cycleTotal: string;
  /** What the person's lots of the type hold now. */
  readonly current: string;
  readonly delta: string;
  readonly unknownHours: number;
}

export interface SimulationView {
  readonly people: readonly SimulatedPerson[];
  readonly total: number;
  readonly asOf: LocalDate;
}

export interface SimulatePolicyInput {
  readonly absenceTypeCode: string;
  readonly rules: PolicyRules;
  readonly audience: PolicyAudience;
  readonly validFrom: LocalDate;
}

const SAMPLE = 25;

/** What a policy's rules would post for real people of its audience, before it is saved. */
export const simulatePolicy = defineQuery('time-off.simulatePolicy', async (ctx, input: SimulatePolicyInput): Promise<SimulationView> => {
  const problem = policyProblems(input.rules)[0];
  if (problem) throw refuse('invalid_input', problem.code, ['rules', ...problem.field.split('.')]);
  const asOf = LocalDate.max(entitlementsToday(ctx), input.validFrom);
  const listed = await relationshipsIn(ctx, { legalEntityIds: await entitiesOf(ctx, input.audience), on: asOf, reader: { capability: VIEW } });
  const found: SimulatedPerson[] = [];
  let total = 0;
  for (const row of listed) {
    const relationship = { id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, start: row.start, end: row.end };
    if (!(await inAudience(ctx, input.audience, relationship, asOf))) continue;
    total += 1;
    if (found.length >= SAMPLE) continue;
    const cycle = cycleContaining(input.rules, relationship.start, asOf);
    const plan: PlannedCycle | null = planCycle(input.rules, cycle, {
      start: relationship.start,
      end: relationship.end,
      asOf,
      pausedDays: () => 0,
      hoursWorked: () => null,
    });
    const planned = Quantity.sum(plan?.entries.map(entry => entry.quantity) ?? []);
    const cycleTotal = planCycle(input.rules, cycle, { start: relationship.start, end: relationship.end, asOf: cycle.to, pausedDays: () => 0, hoursWorked: () => null });
    const { facts } = await lotsWithEntries(ctx, { relationshipId: relationship.id, absenceTypeCodes: [input.absenceTypeCode] });
    const current = Quantity.sum(facts.map(lot => figuresOf(lot, asOf).balance));
    found.push({
      relationshipId: relationship.id,
      personId: relationship.personId,
      cycle: plan ? { from: plan.cycle.from, to: plan.cycle.to } : null,
      planned,
      cycleTotal: Quantity.sum(cycleTotal?.entries.map(entry => entry.quantity) ?? []),
      current,
      delta: Quantity.minus(planned, current),
      unknownHours: plan?.unknownHours.length ?? 0,
    });
  }
  return { people: found, total, asOf };
});

/** Every policy of the Organization with its current version, for the settings screen. */
export const listPolicies = defineQuery('time-off.listPolicies', async (ctx, _input: Record<string, never>): Promise<readonly PolicyView[]> => {
  const policies = await ctx.tx.select().from(timeOffPolicy).where(eq(timeOffPolicy.organizationId, ctx.organization.id)).orderBy(asc(timeOffPolicy.name));
  const views: PolicyView[] = [];
  for (const policy of policies) {
    const [version] = await ctx.tx.select().from(timeOffPolicyVersion)
      .where(and(eq(timeOffPolicyVersion.organizationId, ctx.organization.id), eq(timeOffPolicyVersion.policyId, policy.id)))
      .orderBy(desc(timeOffPolicyVersion.number))
      .limit(1);
    const type = version ? await typeFacts(ctx, { code: policy.absenceTypeCode, legalEntityId: await someEntity(ctx, version.audience), on: entitlementsToday(ctx) }) : null;
    views.push({
      id: policy.id,
      name: policy.name,
      absenceTypeCode: policy.absenceTypeCode,
      absenceTypeName: type?.name ?? null,
      state: policy.state,
      currentVersion: policy.currentVersion,
      version: policy.version,
      rules: version?.rules ?? null,
      audience: version?.audience ?? null,
      validFrom: version?.validFrom ?? null,
    });
  }
  return views;
});

export interface PolicyDetail extends PolicyView {
  readonly versions: readonly { readonly number: number; readonly validFrom: LocalDate; readonly note: string | null; readonly createdAt: string }[];
  /** Legal Entities of the audience on a pack with no regime: the screen shows "records and your own policies only". */
  readonly recordsOnlyEntities: readonly Id[];
}

export const policyDetail = defineQuery('time-off.policyDetail', async (ctx, input: { policyId: Id }): Promise<PolicyDetail> => {
  const views = await listPolicies(ctx, {});
  const view = views.find(item => item.id === input.policyId);
  if (!view) throw notFound('time_off_policy');
  const versions = await ctx.tx.select().from(timeOffPolicyVersion)
    .where(and(eq(timeOffPolicyVersion.organizationId, ctx.organization.id), eq(timeOffPolicyVersion.policyId, input.policyId)))
    .orderBy(desc(timeOffPolicyVersion.number));
  const today = entitlementsToday(ctx);
  const recordsOnlyEntities: Id[] = [];
  for (const legalEntityId of await entitiesOf(ctx, view.audience ?? { legalEntityIds: [], establishmentIds: [], relationshipKinds: [], workerCategories: [], unitIds: [] })) {
    const entity = await getLegalEntity(ctx, { id: legalEntityId });
    if (entity && capability(entity, entitlementRegimesPort, today).level === 'unsupported') recordsOnlyEntities.push(legalEntityId);
  }
  return {
    ...view,
    versions: versions.map(version => ({ number: version.number, validFrom: version.validFrom, note: version.note, createdAt: version.createdAt })),
    recordsOnlyEntities,
  };
});
