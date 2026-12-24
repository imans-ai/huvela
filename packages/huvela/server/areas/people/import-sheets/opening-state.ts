/**
 * The Opening State write (ADR 0018 item 2), internal to the `people` area: an imported Employment
 * Relationship, written without a Movement.
 *
 * - The relationship is recorded `confirmed` with its real admission date, its imported
 *   Registration Number (the Legal Entity's series continues above the highest one) and, for one
 *   that ended, its last day, predecessor and recognised service.
 * - The status Timeline starts on the admission date (`ended` from the day after the last day, with
 *   the end reason on that row). Every other fact group gets one row from the cutover date or the
 *   "since" date the customer vouches for, written through the fact-group registry with the Import
 *   Run as origin: before it the group reads `unknown`.
 * - Nothing else happens: no Movement, Approval Case, document, notification to the person or
 *   statutory event (`people.relationship.confirmed.v1` is not published). For a relationship that
 *   ended, the personnel record's purpose ends after its last day, so its retention runs (ADR 0011),
 *   as after a termination. The `management` group's projection is rebuilt, so `managerOf` answers.
 *
 * Every value is validated by the group that owns it, against what is in force, exactly as a hire's
 * values are (the movement type is `hire` for the groups' rules; no Movement is recorded).
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, type SubjectRef, newId } from '../../../kernel/ids';
import type { RowIssue } from '../../../kernel/import';
import { LocalDate } from '../../../kernel/time';
import { lockOrganisationDesign } from '../../org';
import { afterManagementChange } from '../management/changes';
import { afterEnd } from '../relationships/chains/purpose';
import { CONTRACT_TERMS_GROUP, type ContractTermsFact, STATUS_GROUP } from '../relationships/core/fact-groups';
import { type RelationshipKind, resolveTraits } from '../relationships/core/domain/traits';
import { relationshipKind } from '../relationships/core/kinds';
import { allocateRegistration } from '../relationships/core/numbers';
import { type FactGroupContext, type FactOrigin, factGroup } from '../relationships/core/ports';
import { type RelationshipRow, findRelationship, updateRelationship } from '../relationships/core/rows';
import { type SuccessionKind, peopleRelationship } from '../relationships/core/schema';
import { categoryFor, relationshipPortFor } from '../relationships/core/serving';
import { issueOf } from './cells';
import { OPENING_GROUPS, type OpeningGroup, type OpeningPlan } from './domain/opening-state';

/** The relationship an Opening State is about. */
export interface OpeningSubject {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly country: string;
  readonly kind: RelationshipKind;
}

/** The column a fact group's issues are shown against in the preview. */
const GROUP_COLUMN: Readonly<Record<OpeningGroup, string>> = {
  contract_terms: 'contract_type',
  work_setting: 'establishment_registration_number',
  assignment: 'unit_path',
  cost_allocation: 'cost_allocation',
};

/** The values each group holds on its row's first day, as validated by the group. */
export interface ValidatedOpening {
  readonly values: Readonly<Partial<Record<OpeningGroup, unknown>>>;
  readonly issues: readonly RowIssue[];
  /** What each group holds before the row is written (`null`: nothing), for an update's diff. */
  readonly before: Readonly<Partial<Record<OpeningGroup, unknown>>>;
}

/**
 * Validates the proposed values of an Opening State group by group, each on its own first day:
 * the contract terms first (their Worker Category narrows the traits), then the others in order,
 * each seeing the values validated before it. Groups in `skip` refer to a record an earlier sheet of
 * the run will create: they are checked at commit, when it exists.
 */
export async function validateOpening(
  ctx: OperationContext,
  input: { subject: OpeningSubject; plan: OpeningPlan; proposed: Readonly<Partial<Record<OpeningGroup, unknown>>>; skip?: ReadonlySet<OpeningGroup>; existing: boolean },
): Promise<ValidatedOpening> {
  const { subject, plan, proposed } = input;
  const values: Partial<Record<OpeningGroup, unknown>> = {};
  const before: Partial<Record<OpeningGroup, unknown>> = {};
  const issues: RowIssue[] = [];
  const termsFrom = plan.facts.find(fact => fact.group === CONTRACT_TERMS_GROUP)?.from ?? plan.status[0]!.from;
  const serving = relationshipPortFor(subject.country, termsFrom);
  let category = categoryFor(serving.port, subject.kind, null, termsFrom);
  for (const { group: code, from } of plan.facts) {
    if (proposed[code] === undefined || input.skip?.has(code)) continue;
    const group = factGroup(code);
    if (!group) {
      issues.push(issueOf(GROUP_COLUMN[code], 'group_not_registered', { group: code }));
      continue;
    }
    const current = input.existing ? (await group.read(ctx, { relationshipIds: [subject.id], date: from })).get(subject.id) : undefined;
    const held = current?.state === 'known' ? current.value : null;
    before[code] = held;
    const context: FactGroupContext = {
      relationshipId: subject.id,
      personId: subject.personId,
      legalEntityId: subject.legalEntityId,
      country: subject.country,
      kind: subject.kind,
      traits: resolveTraits(subject.kind, category.narrows),
      movementType: 'hire',
      effectiveDate: from,
      reason: null,
      earlier: { ...values },
    };
    const result = await group.validate(ctx, { before: held, proposed: proposed[code], context });
    values[code] = result.value;
    for (const found of result.issues) {
      issues.push({ column: GROUP_COLUMN[code], code: found.labelKey, severity: 'error', ...(found.params ? { params: found.params } : {}) });
    }
    if (code === CONTRACT_TERMS_GROUP) category = categoryFor(serving.port, subject.kind, (result.value as ContractTermsFact).workerCategory, from);
  }
  return { values, issues, before };
}

/** JSON with sorted keys: a value read back from the database compares equal to the one validated. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item));
}

/**
 * The fields of a group that differ between what it holds and the validated value: the group's own
 * preview, without the entries that differ only in the order of their keys.
 */
export function groupChanges(code: OpeningGroup, before: unknown, after: unknown): readonly { field: string; before: unknown; after: unknown }[] {
  const group = factGroup(code);
  if (!group) return [];
  return group.preview(before ?? null, after).filter(entry => canonical(entry.before ?? null) !== canonical(entry.after ?? null));
}

/**
 * Rebuilds the `management` group's projection from a date, as its own commands do after a write,
 * so `managerOf` and `reports` answer for imported people. Managers are told only of changes from
 * today on: a past cutover tells nobody.
 */
export async function followManagement(ctx: CommandContext, from: LocalDate, subject: SubjectRef, unitIds?: readonly Id[]): Promise<void> {
  await lockOrganisationDesign(ctx);
  await afterManagementChange(ctx, { from, subject, ...(unitIds ? { unitIds } : {}) });
}

export interface OpeningWrite {
  readonly subject: Omit<OpeningSubject, 'id'> & { readonly id?: Id };
  readonly registrationNumber: string | null;
  readonly admission: LocalDate;
  readonly lastDay: LocalDate | null;
  /** A code of the `people.movement_reason` Catalog, kept on the `ended` status row. */
  readonly endReason: string | null;
  readonly predecessor: { readonly relationshipId: Id } | { readonly text: string } | null;
  readonly successionKind: SuccessionKind | null;
  readonly recognisedServiceFrom: LocalDate | null;
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly plan: OpeningPlan;
  readonly values: Readonly<Partial<Record<OpeningGroup, unknown>>>;
  readonly origin: FactOrigin;
}

/**
 * Writes a new imported relationship and its Opening State in the caller's transaction (the
 * caller is the import's command, which the run authorized). Returns the relationship as stored.
 */
export async function writeOpeningState(ctx: CommandContext, input: OpeningWrite): Promise<RelationshipRow> {
  const id = input.subject.id ?? newId();
  const { subject } = input;
  const serving = relationshipPortFor(subject.country, input.admission);
  const registrationNumber = await allocateRegistration(ctx, {
    relationshipId: id,
    legalEntityId: subject.legalEntityId,
    kind: subject.kind,
    typed: serving.port.numbering[subject.kind] === 'series' ? input.registrationNumber : null,
    port: serving.port,
  });
  await ctx.tx.insert(peopleRelationship).values({
    id,
    organizationId: ctx.organization.id,
    personId: subject.personId,
    legalEntityId: subject.legalEntityId,
    kind: subject.kind,
    recordState: 'confirmed',
    registrationNumber,
    startDate: input.admission,
    endDate: input.lastDay,
    predecessorRelationshipId: input.predecessor && 'relationshipId' in input.predecessor ? input.predecessor.relationshipId : null,
    externalPredecessor: input.predecessor && 'text' in input.predecessor ? input.predecessor.text : null,
    successionKind: input.predecessor ? input.successionKind : null,
    recognisedServiceFrom: input.recognisedServiceFrom,
    confirmedAt: ctx.clock.now(),
    workEmail: input.workEmail,
    workPhone: input.workPhone,
  });
  await recordAuditEvent(ctx, {
    action: 'people.relationship.imported',
    subject: { kind: relationshipKind, id, personId: subject.personId, legalEntityId: subject.legalEntityId, employmentRelationshipId: id },
    changes: [{
      table: peopleRelationship,
      id,
      fields: [
        peopleRelationship.kind, peopleRelationship.recordState, peopleRelationship.registrationNumber, peopleRelationship.startDate, peopleRelationship.endDate,
        peopleRelationship.predecessorRelationshipId, peopleRelationship.externalPredecessor, peopleRelationship.successionKind, peopleRelationship.recognisedServiceFrom,
      ],
    }],
  });
  await writeStatus(ctx, id, input);
  for (const code of OPENING_GROUPS) await writeGroup(ctx, id, code, input);
  if (input.lastDay !== null) await afterEnd(ctx, { id, personId: subject.personId, legalEntityId: subject.legalEntityId }, input.lastDay);
  await followManagement(ctx, input.admission, { kind: relationshipKind, id });
  return findRelationship(ctx, id);
}

const dayAfter = (date: LocalDate): LocalDate => LocalDate.addDays(date, 1);

async function writeStatus(ctx: CommandContext, relationshipId: Id, input: Pick<OpeningWrite, 'plan' | 'origin' | 'endReason'>): Promise<void> {
  const status = factGroup(STATUS_GROUP)!;
  for (const row of input.plan.status) {
    await status.apply(ctx, {
      relationshipId,
      value: { status: row.status },
      effectiveDate: row.from,
      origin: input.origin,
      ...(row.status === 'ended' && input.endReason ? { reason: input.endReason } : {}),
    });
  }
}

async function writeGroup(ctx: CommandContext, relationshipId: Id, code: OpeningGroup, input: Pick<OpeningWrite, 'plan' | 'values' | 'origin'>): Promise<void> {
  const fact = input.plan.facts.find(item => item.group === code);
  const value = input.values[code];
  if (!fact || value === undefined) return;
  await factGroup(code)!.apply(ctx, { relationshipId, value, effectiveDate: fact.from, origin: input.origin });
}

export interface OpeningUpdate {
  readonly relationship: RelationshipRow;
  /** The last day, when the file adds one to a relationship that had none. */
  readonly lastDay: LocalDate | null;
  readonly endReason: string | null;
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly plan: OpeningPlan;
  /** Only the groups whose value changed. */
  readonly values: Readonly<Partial<Record<OpeningGroup, unknown>>>;
  readonly origin: FactOrigin;
}

/**
 * Rewrites the changed parts of an imported relationship's Opening State before go-live: each
 * changed group again from its first day (the row written by the earlier run is replaced, and kept
 * as history), a newly given last day, the work contact.
 */
export async function updateOpeningState(ctx: CommandContext, input: OpeningUpdate): Promise<RelationshipRow> {
  const row = input.relationship;
  if (input.lastDay !== null && row.endDate === null) {
    await factGroup(STATUS_GROUP)!.apply(ctx, {
      relationshipId: row.id,
      value: { status: 'ended' },
      effectiveDate: dayAfter(input.lastDay),
      origin: input.origin,
      ...(input.endReason ? { reason: input.endReason } : {}),
    });
  }
  for (const code of OPENING_GROUPS) await writeGroup(ctx, row.id, code, input);
  if (input.lastDay !== null && row.endDate === null) await afterEnd(ctx, row, input.lastDay);
  await followManagement(ctx, row.startDate, { kind: relationshipKind, id: row.id });
  const contact = { workEmail: input.workEmail ?? row.workEmail, workPhone: input.workPhone ?? row.workPhone };
  const changed = contact.workEmail !== row.workEmail || contact.workPhone !== row.workPhone;
  const current = await findRelationship(ctx, row.id, { lock: true });
  const updated = await updateRelationship(ctx, current, changed ? contact : {});
  await recordAuditEvent(ctx, {
    action: 'people.relationship.import_updated',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    changes: changed ? [{ table: peopleRelationship, id: row.id, fields: [peopleRelationship.workEmail, peopleRelationship.workPhone] }] : [],
  });
  return updated;
}

/** Whether every status row of a relationship was written by an Import Run (only those may be updated by a file). */
export async function wasImported(ctx: OperationContext, relationshipId: Id): Promise<boolean> {
  const status = factGroup(STATUS_GROUP);
  if (!status) return false;
  const reading = (await status.read(ctx, { relationshipIds: [relationshipId], date: LocalDate.parse('9999-12-31') })).get(relationshipId);
  const first = await ctx.tx.select({ id: peopleRelationship.id, start: peopleRelationship.startDate }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId)))
    .limit(1);
  if (!first[0]) return false;
  const atStart = (await status.read(ctx, { relationshipIds: [relationshipId], date: first[0].start })).get(relationshipId);
  const origins = [reading, atStart].filter(item => item?.state === 'known').map(item => (item as { origin: FactOrigin }).origin);
  return origins.length > 0 && origins.every(origin => origin.importRunId !== undefined);
}
