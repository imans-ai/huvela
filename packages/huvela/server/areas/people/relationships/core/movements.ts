/**
 * The Movement core (ADR 0015 items 1 to 4): validating the values a Movement carries through the
 * fact-group registry, keeping the pack's review with what it used, and applying a Movement, which
 * writes every group in one transaction with the Movement as the origin of each row and makes the
 * Movement immutable. Internal to the `people` area: the lifecycle (propose, submit, approve,
 * cancel, correct) is `movements/engine`, built on the same functions.
 */
import { and, eq } from 'drizzle-orm';
import { OPEN_CASE_STATES, cancelCase, caseState } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { getEstablishment, getWorkLocation } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { optionalGroupsFor, refusedGroupsFor } from '../external/domain/guardrails';
import { CORE_FACT_GROUPS, type MovementOrigin, type MovementType, type TerminationFacts, allowedGroups, reasonClassOf, reasonOf, requiredGroups } from './domain/movement-types';
import { type RelationshipKind, type RelationshipTraits, resolveTraits } from './domain/traits';
import { refuse } from './errors';
import { movementApplied } from './events';
import { CONTRACT_TERMS_GROUP, type ContractTermsFact, STATUS_GROUP } from './fact-groups';
import { movementKind, relationshipToday } from './kinds';
import { type FactGroup, type FactGroupContext, type FactGroupWrite, type MovementReview, type PlaceOfWork, type WorkerCategory, factGroup, registeredFactGroups } from './ports';
import { peopleMovement, peopleRelationship } from './schema';
import { categoryFor, relationshipPortFor } from './serving';

/** One finding of a Movement's validation: a fact group's issue, a missing group, or the pack's review. */
export interface MovementFinding {
  readonly severity: 'error' | 'warning';
  /** The fact-group code, or `review` for the pack's findings. */
  readonly group: string;
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

/** The relationship as a Movement's validation needs it. */
export interface MovementSubject {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly country: string;
  readonly kind: RelationshipKind;
}

export interface ValidatedMovement {
  /** The values by fact-group code, as the groups shaped them. */
  readonly values: Readonly<Record<string, unknown>>;
  /** The row each group was in force with on the effective date (`null`: none). */
  readonly basedOn: Readonly<Record<string, Id | null>>;
  readonly findings: readonly MovementFinding[];
  readonly review: MovementReview;
  readonly category: WorkerCategory;
  readonly traits: RelationshipTraits;
  readonly pack: string;
  readonly recordsOnly: boolean;
}

/** The placement group's work setting code, read only to tell the pack's review where work is done. */
const WORK_SETTING = 'work_setting';

/** The place of work of a work setting value on a date: the Work Location's own jurisdiction and address, else the Establishment's. */
async function placeOf(ctx: OperationContext, value: unknown, on: LocalDate): Promise<PlaceOfWork | null> {
  const setting = value && typeof value === 'object' ? value as { establishmentId?: unknown; workLocationId?: unknown } : null;
  if (!setting || typeof setting.establishmentId !== 'string') return null;
  const establishment = await getEstablishment(ctx, { id: setting.establishmentId as Id, on });
  let place: PlaceOfWork = {
    establishmentId: establishment.id,
    municipalityCode: establishment.jurisdiction?.municipalityCode ?? null,
    subdivision: establishment.jurisdiction?.subdivision ?? null,
    city: establishment.attributes?.address?.city ?? null,
  };
  if (typeof setting.workLocationId === 'string') {
    const location = await getWorkLocation(ctx, { id: setting.workLocationId as Id });
    if (location.jurisdiction || location.address) {
      place = {
        ...place,
        municipalityCode: location.jurisdiction?.municipalityCode ?? null,
        subdivision: location.jurisdiction?.subdivision ?? place.subdivision,
        city: location.address?.city ?? null,
      };
    }
  }
  return place;
}

/** The first day of a relationship, or `null` before it is recorded. */
async function startOf(ctx: OperationContext, relationshipId: Id): Promise<LocalDate | null> {
  const [row] = await ctx.tx.select({ startDate: peopleRelationship.startDate }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId)))
    .limit(1);
  return row?.startDate ?? null;
}

/** The groups in the order a Movement writes them: the core six, then the others as registered. */
export function ordered(groups: readonly FactGroup[]): FactGroup[] {
  const rank = (code: string) => {
    const index = (CORE_FACT_GROUPS as readonly string[]).indexOf(code);
    return index === -1 ? CORE_FACT_GROUPS.length : index;
  };
  return [...groups].sort((a, b) => rank(a.id) - rank(b.id));
}

/** What each registered group holds on a date, for `before` and the rows a Movement is based on. */
export async function inForce(ctx: OperationContext, groups: readonly FactGroup[], relationshipId: Id, date: LocalDate): Promise<Map<string, { value: unknown; rowId: Id | null }>> {
  const out = new Map<string, { value: unknown; rowId: Id | null }>();
  for (const group of groups) {
    const reading = (await group.read(ctx, { relationshipIds: [relationshipId], date })).get(relationshipId);
    out.set(group.id, reading?.state === 'known' ? { value: reading.value, rowId: reading.id } : { value: null, rowId: null });
  }
  return out;
}

/** The ids of what a fact group wrote, as the Movement records them. */
export const writtenRowIds = (write: FactGroupWrite): readonly Id[] => ('rowIds' in write ? [...write.rowIds] : [write.rowId]);

/**
 * Validates the values proposed for a Movement: the contract terms first (they carry the Worker
 * Category, which narrows the traits), then every other group the type allows. A group the type
 * requires (registered, and called for by the traits) and not proposed is a finding; so is a group
 * the type does not allow, and so is a group the kind may never carry (a Reporting Line for a
 * contractor or an external worker), which is then never required either; nor is a group the kind
 * may leave out (their Assignment). The status of a hire is implied. Then the pack serving the
 * Legal Entity reviews the whole proposal. Every group sees the Movement's reason (a code of the
 * `people.movement_reason` Catalog, checked by the caller), with its class and the serving pack's
 * `compensable_at_data_base` flag.
 */
export async function validateMovement(
  ctx: OperationContext,
  input: { subject: MovementSubject; type: MovementType; effectiveDate: LocalDate; proposed: Readonly<Record<string, unknown>>; reasonCode?: string | null },
): Promise<ValidatedMovement> {
  const { subject, type, effectiveDate, proposed } = input;
  const serving = relationshipPortFor(subject.country, effectiveDate);
  const registered = registeredFactGroups();
  const before = await inForce(ctx, registered, subject.id, effectiveDate);
  const findings: MovementFinding[] = [];
  const values: Record<string, unknown> = {};

  let category: WorkerCategory = categoryFor(serving.port, subject.kind, (before.get(CONTRACT_TERMS_GROUP)?.value as ContractTermsFact | null)?.workerCategory ?? null, effectiveDate);
  const reason = reasonOf(input.reasonCode ?? null, serving.port.compensableAtDataBase ?? []);
  const base = { relationshipId: subject.id, personId: subject.personId, legalEntityId: subject.legalEntityId, country: subject.country, kind: subject.kind, movementType: type, effectiveDate, reason };
  const terms = factGroup(CONTRACT_TERMS_GROUP);
  const table = registered.map(group => ({ code: group.id, ...(group.calledFor ? { calledFor: (traits: RelationshipTraits) => group.calledFor!(traits) } : {}) }));
  const refused = refusedGroupsFor(subject.kind);
  const allowed = allowedGroups(type, table).filter(code => !refused.includes(code));
  if (terms && allowed.includes(CONTRACT_TERMS_GROUP) && proposed[CONTRACT_TERMS_GROUP] !== undefined) {
    const context: FactGroupContext = { ...base, traits: resolveTraits(subject.kind, category.narrows) };
    const result = await terms.validate(ctx, { before: before.get(CONTRACT_TERMS_GROUP)?.value ?? null, proposed: proposed[CONTRACT_TERMS_GROUP], context });
    values[CONTRACT_TERMS_GROUP] = result.value;
    for (const issue of result.issues) findings.push({ severity: 'error', group: CONTRACT_TERMS_GROUP, ...issue });
    category = categoryFor(serving.port, subject.kind, (result.value as ContractTermsFact).workerCategory, effectiveDate);
  }
  const traits = resolveTraits(subject.kind, category.narrows);
  const context: FactGroupContext = { ...base, traits };
  const optional = optionalGroupsFor(subject.kind);
  const required = requiredGroups(type, table, traits).filter(code => !refused.includes(code) && !optional.includes(code));

  for (const code of Object.keys(proposed)) {
    if (refused.includes(code)) findings.push({ severity: 'error', group: code, field: [code], labelKey: 'huvela.people.relationships_external.errors.group_refused_for_kind', params: { group: code } });
    else if (!allowed.includes(code)) findings.push({ severity: 'error', group: code, field: [code], labelKey: 'huvela.people.relationships_core.errors.group_not_allowed', params: { group: code } });
  }
  for (const group of ordered(registered)) {
    if (group.id === CONTRACT_TERMS_GROUP || !allowed.includes(group.id)) continue;
    const implied = group.id === STATUS_GROUP && required.includes(STATUS_GROUP);
    if (proposed[group.id] === undefined && !implied) {
      if (required.includes(group.id)) findings.push({ severity: 'error', group: group.id, field: [group.id], labelKey: 'huvela.people.relationships_core.errors.group_required', params: { group: group.id } });
      continue;
    }
    const result = await group.validate(ctx, { before: before.get(group.id)?.value ?? null, proposed: proposed[group.id], context: { ...context, earlier: { ...values } } });
    values[group.id] = result.value;
    for (const issue of result.issues) findings.push({ severity: 'error', group: group.id, ...issue });
  }
  if (required.includes(CONTRACT_TERMS_GROUP) && values[CONTRACT_TERMS_GROUP] === undefined) {
    findings.push({ severity: 'error', group: CONTRACT_TERMS_GROUP, field: [CONTRACT_TERMS_GROUP], labelKey: 'huvela.people.relationships_core.errors.group_required', params: { group: CONTRACT_TERMS_GROUP } });
  }

  const inForceBefore = Object.fromEntries([...before].filter(([, item]) => item.rowId !== null).map(([code, item]) => [code, item.value]));
  const placeOfWork = type !== 'hire' && values[WORK_SETTING] !== undefined
    ? { before: await placeOf(ctx, inForceBefore[WORK_SETTING], LocalDate.addDays(effectiveDate, -1)), after: await placeOf(ctx, values[WORK_SETTING], effectiveDate) }
    : null;
  const review = serving.port.reviewMovement(
    {
      proposal: 'movement',
      type,
      kind: subject.kind,
      category: category.code,
      effectiveDate,
      changes: values,
      before: inForceBefore,
      reasonClass: reason?.reasonClass ?? null,
      ...(placeOfWork ? { placeOfWork } : {}),
    },
    {
      legalEntityId: subject.legalEntityId,
      country: subject.country,
      relationshipId: subject.id,
      personId: subject.personId,
      start: type === 'hire' ? effectiveDate : await startOf(ctx, subject.id),
      today: relationshipToday(ctx),
    },
    effectiveDate,
  );
  for (const error of review.errors) findings.push({ severity: 'error', group: 'review', field: error.field ?? [], labelKey: error.labelKey, ...(error.params ? { params: error.params } : {}) });
  for (const warning of review.warnings) findings.push({ severity: 'warning', group: 'review', field: warning.field ?? [], labelKey: warning.labelKey, ...(warning.params ? { params: warning.params } : {}) });
  const basedOn = Object.fromEntries(Object.keys(values).map(code => [code, before.get(code)?.rowId ?? null]));
  return { values, basedOn, findings, review, category, traits, pack: serving.pack, recordsOnly: serving.recordsOnly };
}

export type MovementRow = typeof peopleMovement.$inferSelect;

/** Who asked: the Host User, or the machine principal and the user it acts for. */
export const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** Records a Movement in `draft` with its validated values, the rows it was based on and the pack's review (and, given, its origin and a termination's route facts). */
export async function insertMovement(
  ctx: CommandContext,
  input: {
    id?: Id | null;
    subject: MovementSubject;
    type: MovementType;
    reasonCode: string | null;
    effectiveDate: LocalDate;
    validated: ValidatedMovement;
    origin?: MovementOrigin | null;
    termination?: TerminationFacts | null;
  },
): Promise<MovementRow> {
  const id = input.id ?? newId();
  const [row] = await ctx.tx.insert(peopleMovement).values({
    id,
    organizationId: ctx.organization.id,
    relationshipId: input.subject.id,
    type: input.type,
    reasonCode: input.reasonCode,
    effectiveDate: input.effectiveDate,
    state: 'draft',
    changes: input.validated.values,
    basedOn: input.validated.basedOn,
    review: input.validated.review,
    pins: [...input.validated.review.used],
    originArea: input.origin?.area ?? null,
    originRef: input.origin?.ref ?? null,
    termination: input.termination ?? null,
    requestedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'people.movement.drafted',
    subject: { kind: movementKind, id, personId: input.subject.personId, legalEntityId: input.subject.legalEntityId, employmentRelationshipId: input.subject.id },
    changes: [{
      table: peopleMovement,
      id,
      fields: [
        peopleMovement.type,
        peopleMovement.effectiveDate,
        peopleMovement.state,
        peopleMovement.changes,
        ...(input.origin ? [peopleMovement.originArea, peopleMovement.originRef] : []),
        ...(input.termination ? [peopleMovement.termination] : []),
      ],
    }],
  });
  return row!;
}

/** The Movements of a relationship of a type, newest first. */
export async function movementsOf(ctx: OperationContext, relationshipId: Id, type?: MovementType): Promise<MovementRow[]> {
  const rows = await ctx.tx.select().from(peopleMovement)
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.relationshipId, relationshipId), ...(type ? [eq(peopleMovement.type, type)] : [])));
  return rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * Applies a Movement: checks that the rows it was based on are still the ones in force (otherwise
 * it is stale and nothing is written), writes every group's value from the effective date with the
 * Movement as origin, all in the caller's transaction, records the rows each group wrote on the
 * Movement (`written`, one or several per group), marks it applied (immutable from then on,
 * by trigger) and publishes `people.movement.applied.v1`. A retroactive Movement raises Period
 * Impacts through the Timeline writes themselves.
 */
export async function applyMovement(ctx: CommandContext, movement: MovementRow, subject: MovementSubject): Promise<MovementRow> {
  if (movement.state !== 'draft' && movement.state !== 'pending' && movement.state !== 'authorized') throw refuse('domain_rule_violated', 'movement_not_applicable', null, { state: movement.state });
  const changes = movement.changes as Readonly<Record<string, unknown>>;
  const groups = ordered(Object.keys(changes).map((code) => {
    const group = factGroup(code);
    if (!group) throw refuse('domain_rule_violated', 'group_not_registered', null, { group: code });
    return group;
  }));
  const current = await inForce(ctx, groups, subject.id, movement.effectiveDate);
  const basedOn = movement.basedOn as Readonly<Record<string, Id | null>>;
  const changed = groups.filter(group => (basedOn[group.id] ?? null) !== (current.get(group.id)?.rowId ?? null));
  if (changed.length > 0) throw refuse('domain_rule_violated', 'movement_stale', null, { groups: changed.map(group => group.id).join(', ') });
  const written: Record<string, readonly Id[]> = {};
  for (const group of groups) {
    written[group.id] = writtenRowIds(await group.apply(ctx, { relationshipId: subject.id, value: changes[group.id], effectiveDate: movement.effectiveDate, origin: { movementId: movement.id } }));
  }
  const [row] = await ctx.tx.update(peopleMovement)
    .set({ state: 'applied', appliedAt: ctx.clock.now(), written, version: movement.version + 1 })
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, movement.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'people.movement.applied',
    subject: { kind: movementKind, id: movement.id, personId: subject.personId, legalEntityId: subject.legalEntityId, employmentRelationshipId: subject.id },
    changes: [{ table: peopleMovement, id: movement.id, fields: [{ column: peopleMovement.state, from: movement.state, to: 'applied' }, peopleMovement.written] }],
  });
  await publish(ctx, movementApplied, {
    subject: { kind: movementKind, id: movement.id },
    data: {
      movementId: movement.id,
      relationshipId: subject.id,
      personId: subject.personId,
      legalEntityId: subject.legalEntityId,
      type: movement.type,
      reasonClass: reasonClassOf(movement.reasonCode),
      effectiveDate: movement.effectiveDate,
      factGroups: groups.map(group => group.id),
      correctsMovementId: movement.correctsMovementId,
      batchId: movement.batchId,
      ...(movement.originArea ? { originArea: movement.originArea } : {}),
    },
  });
  return row!;
}

/** Whether a Movement's Approval Case still waits for a decision (an approved one may wait for an Acceptance). */
export async function caseIsOpen(ctx: OperationContext, caseId: Id): Promise<boolean> {
  const found = await caseState(ctx, { caseId });
  return found !== null && (OPEN_CASE_STATES as readonly string[]).includes(found.state);
}

/**
 * Ends a Movement that will never be applied: a draft is withdrawn, an applied one cancelled (its
 * relationship was cancelled before it started). A pending one has its Approval Case cancelled,
 * whose resolution withdraws it.
 */
export async function closeMovement(ctx: CommandContext, movement: MovementRow, subject: MovementSubject, reason: string): Promise<void> {
  if (movement.state === 'pending' && movement.approvalCaseId !== null && await caseIsOpen(ctx, movement.approvalCaseId)) {
    await cancelCase(ctx, { caseId: movement.approvalCaseId, reason });
    return;
  }
  if (movement.state !== 'draft' && movement.state !== 'pending' && movement.state !== 'authorized' && movement.state !== 'stale' && movement.state !== 'applied') return;
  const to = movement.state === 'applied' ? 'cancelled' : 'withdrawn';
  await ctx.tx.update(peopleMovement).set({ state: to, version: movement.version + 1 }).where(eq(peopleMovement.id, movement.id));
  await recordAuditEvent(ctx, {
    action: to === 'cancelled' ? 'people.movement.cancelled' : 'people.movement.withdrawn',
    subject: { kind: movementKind, id: movement.id, personId: subject.personId, legalEntityId: subject.legalEntityId, employmentRelationshipId: subject.id },
    reason,
    changes: [{ table: peopleMovement, id: movement.id, fields: [{ column: peopleMovement.state, from: movement.state, to }] }],
  });
}
