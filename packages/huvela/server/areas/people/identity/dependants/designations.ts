/**
 * Dependant Designations: one shape for every purpose, stored here while the area that owns the
 * purpose registered its rules (`people.designationPurposes`).
 *
 * - HR designates directly (`designate`), ends (`endDesignation`) or cancels one recorded by mistake
 *   (`cancelDesignation`); the person proposes one for their own Dependant
 *   (`proposeDesignation`), decided through an Approval Case like a Dependant.
 * - Evidence Documents are attached by HR or the person (`addDesignationEvidence`); the purpose
 *   says when evidence is due and how often it is renewed, and the due day is watched.
 * - The exclusive-purpose check: when the pack (or the purpose) marks the purpose exclusive and the
 *   same human is already designated for it by another Person over an overlapping period, the
 *   result carries a warning (or the purpose's refusal). The other Person is never named.
 *
 * Every applied change publishes `people.designation.changed.v1` with references only.
 */
import { and, eq, inArray, ne } from 'drizzle-orm';
import { linkedPersonOf } from '../../../../kernel/access';
import { openCase, withdrawCase } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { getDocument } from '../../../../kernel/documents';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';
import { relationshipsOf } from '../../relationships/core/reads';
import { findPerson } from '../persons/person-rows';
import { authorizeAboutPerson } from '../persons/reach';
import { type Claim, type Exclusivity, exclusiveConflicts, nextEvidenceDue } from './domain/dependants';
import { selfPerson } from './dependants';
import { refuse, refuseFields } from './errors';
import { type DesignationChange, designationChanged } from './events';
import { DESIGNATION_PROPOSAL, designationKind, dependantsToday } from './kinds';
import type { DesignationPurpose } from './ports';
import { type DesignationView, dependantView } from './reads';
import { type DependantRow, type DesignationRow, dependantRules, exclusivityOf, findDependant, findDesignation, purposeFor } from './rows';
import { type DesignationScope, type DesignationState, peopleDependant, peopleDependantDesignation } from './schema';
import { watchEvidence } from './work';

export interface DesignationValues {
  readonly purpose: string;
  readonly scope: DesignationScope;
  /** For `legal_entity`: the Legal Entity; for `relationship` it is the relationship's. */
  readonly legalEntityId?: Id | null;
  readonly relationshipId?: Id | null;
  readonly validFrom: LocalDate;
  readonly validTo?: LocalDate | null;
  /** The purpose's fields, by code. */
  readonly data?: Readonly<Record<string, string>>;
}

export interface DesignateInput extends DesignationValues {
  /** An existing Designation to change (send its version); a new one otherwise. */
  readonly id?: Id | null;
  readonly dependantId: Id;
  readonly evidence?: readonly Id[];
}

/** A warning the person deciding should see; the save went through. */
export interface DesignationWarning {
  readonly code: 'exclusive_purpose_claimed';
  readonly i18nKey: string;
  /** How many other Persons claim the same human for the purpose over the period. */
  readonly count: number;
}

export interface DesignationResult {
  readonly designation: DesignationView;
  readonly warnings: readonly DesignationWarning[];
}

interface CheckedDesignation {
  readonly purpose: DesignationPurpose;
  readonly scope: DesignationScope;
  readonly legalEntityId: Id;
  readonly relationshipId: Id | null;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly data: Readonly<Record<string, string>>;
}

const MAX_FIELD = 200;

/** Checks a Designation's values: the purpose, its scope among the Person's relationships, validity, the purpose's fields and its own validation. */
async function check(ctx: OperationContext, dependant: DependantRow, values: DesignationValues): Promise<CheckedDesignation> {
  const purpose = await purposeFor(ctx, values.purpose);
  if (purpose.relations.length > 0 && !purpose.relations.includes(dependant.relation)) throw refuse('invalid_input', 'relation_not_allowed', ['purpose']);
  const validFrom = LocalDate.parse(values.validFrom);
  const validTo = values.validTo ? LocalDate.parse(values.validTo) : null;
  if (validTo !== null && LocalDate.isBefore(validTo, validFrom)) throw refuse('invalid_input', 'validity_order', ['validTo']);
  const relationships = await relationshipsOf(ctx, { personId: dependant.personId });
  let legalEntityId: Id;
  let relationshipId: Id | null = null;
  if (values.scope === 'relationship') {
    const relationship = relationships.find(item => item.id === values.relationshipId);
    if (!relationship) throw refuse('invalid_input', 'unknown_relationship', ['relationshipId']);
    legalEntityId = relationship.legalEntityId;
    relationshipId = relationship.id;
  }
  else {
    const entity = relationships.find(item => item.legalEntityId === values.legalEntityId);
    if (!entity) throw refuse('invalid_input', 'no_relationship_in_entity', ['legalEntityId']);
    legalEntityId = entity.legalEntityId;
  }
  const given = values.data ?? {};
  const issues: { field: string; rule: string }[] = [];
  const data: Record<string, string> = {};
  for (const key of Object.keys(given)) {
    if (!purpose.fields.some(field => field.code === key)) issues.push({ field: key, rule: 'purpose_field_unknown' });
  }
  for (const field of purpose.fields) {
    const value = (given[field.code] ?? '').trim();
    if (value.length === 0) {
      if (field.required) issues.push({ field: field.code, rule: 'purpose_field_required' });
      continue;
    }
    if (value.length > MAX_FIELD) issues.push({ field: field.code, rule: 'purpose_field_too_long' });
    else if (field.type === 'date' && !LocalDate.is(value)) issues.push({ field: field.code, rule: 'purpose_field_date' });
    else if (field.type === 'code' && !(field.codes ?? []).some(item => item.code === value)) issues.push({ field: field.code, rule: 'purpose_field_code' });
    else data[field.code] = value;
  }
  if (issues.length === 0 && purpose.check) {
    issues.push(...await purpose.check(ctx, { data, relation: dependant.relation, birthDate: dependant.birthDate, validFrom, validTo }));
  }
  if (issues.length > 0) throw refuseFields(issues);
  return { purpose, scope: values.scope, legalEntityId, relationshipId, validFrom, validTo, data };
}

/**
 * The exclusive-purpose check against every other Person's active or proposed Designations of
 * the same purpose. Not filtered by access: it returns a count, never who.
 */
async function exclusiveCheck(ctx: OperationContext, input: { dependant: DependantRow; checked: CheckedDesignation; exclusivity: Exclusivity | null; except: Id | null }): Promise<readonly DesignationWarning[]> {
  if (input.exclusivity === null) return [];
  const rows = await ctx.tx.select({
    designationId: peopleDependantDesignation.id,
    personId: peopleDependantDesignation.personId,
    purpose: peopleDependantDesignation.purpose,
    validFrom: peopleDependantDesignation.validFrom,
    validTo: peopleDependantDesignation.validTo,
    name: peopleDependant.name,
    birthDate: peopleDependant.birthDate,
    identifierScheme: peopleDependant.identifierScheme,
    identifierCountry: peopleDependant.identifierCountry,
    identifierValue: peopleDependant.identifierValue,
    linkedPersonId: peopleDependant.linkedPersonId,
  }).from(peopleDependantDesignation)
    .innerJoin(peopleDependant, and(eq(peopleDependant.organizationId, peopleDependantDesignation.organizationId), eq(peopleDependant.id, peopleDependantDesignation.dependantId)))
    .where(and(
      eq(peopleDependantDesignation.organizationId, ctx.organization.id),
      eq(peopleDependantDesignation.purpose, input.checked.purpose.key),
      inArray(peopleDependantDesignation.state, ['active', 'proposed']),
      ne(peopleDependantDesignation.personId, input.dependant.personId),
      input.except ? ne(peopleDependantDesignation.id, input.except) : undefined,
    ));
  const identityOf = (row: { name: string; birthDate: LocalDate | null; identifierScheme: string | null; identifierCountry: string | null; identifierValue: string | null; linkedPersonId: Id | null }) => ({
    identifier: row.identifierScheme && row.identifierCountry && row.identifierValue ? { scheme: row.identifierScheme, country: row.identifierCountry, value: row.identifierValue } : null,
    linkedPersonId: row.linkedPersonId,
    name: row.name,
    birthDate: row.birthDate,
  });
  const candidate: Claim = {
    personId: input.dependant.personId,
    purpose: input.checked.purpose.key,
    validFrom: input.checked.validFrom,
    validTo: input.checked.validTo,
    dependant: identityOf(input.dependant),
  };
  const others: Claim[] = rows.map(row => ({ personId: row.personId, purpose: row.purpose, validFrom: row.validFrom, validTo: row.validTo, dependant: identityOf(row) }));
  const conflicts = exclusiveConflicts(candidate, others, input.exclusivity);
  if (conflicts.length === 0) return [];
  const count = new Set(conflicts.map(item => item.personId)).size;
  if (input.exclusivity === 'block') throw refuse('domain_rule_violated', 'exclusive_purpose_claimed', ['purpose'], { count });
  return [{ code: 'exclusive_purpose_claimed', i18nKey: 'huvela.people.identity_dependants.warnings.exclusive_purpose_claimed', count }];
}

/** Evidence Documents must be readable by the actor, about the same Person and of a type the purpose accepts. */
async function checkEvidence(ctx: OperationContext, input: { personId: Id; purpose: DesignationPurpose; documentIds: readonly Id[] }): Promise<readonly Id[]> {
  const unique = [...new Set(input.documentIds)];
  for (const documentId of unique) {
    const found = await getDocument(ctx, { id: documentId }).catch((error: unknown) => {
      if (error instanceof HuvelaError && (error.code === 'not_found' || error.code === 'no_access')) return null;
      throw error;
    });
    if (!found || found.personId !== input.personId) throw refuse('invalid_input', 'evidence_not_found', ['evidence']);
    const types = input.purpose.evidence.documentTypes;
    if (types.length > 0 && !types.includes(found.type)) throw refuse('invalid_input', 'evidence_type', ['evidence']);
  }
  return unique;
}

const evidenceDue = (purpose: DesignationPurpose, input: { validFrom: LocalDate; evidenceCount: number }, on: LocalDate) => nextEvidenceDue({
  validFrom: input.validFrom,
  evidenceRequired: purpose.evidence.required,
  evidenceCount: input.evidenceCount,
  dueDays: purpose.evidence.dueDays,
  periodicityMonths: purpose.evidence.periodicityMonths,
}, on);

async function announce(ctx: CommandContext, row: DesignationRow, change: DesignationChange, effectiveDate: LocalDate): Promise<void> {
  await publish(ctx, designationChanged, {
    subject: { kind: designationKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: {
      designationId: row.id,
      dependantId: row.dependantId,
      personId: row.personId,
      purpose: row.purpose,
      legalEntityId: row.legalEntityId,
      relationshipId: row.relationshipId,
      change,
      effectiveDate,
    },
  });
}

const AUDITED = [
  peopleDependantDesignation.purpose, peopleDependantDesignation.scope, peopleDependantDesignation.legalEntityId, peopleDependantDesignation.relationshipId,
  peopleDependantDesignation.validFrom, peopleDependantDesignation.validTo, peopleDependantDesignation.data,
];

async function writeDesignation(ctx: CommandContext, input: {
  existing: DesignationRow | null;
  dependant: DependantRow;
  checked: CheckedDesignation;
  state: DesignationState;
  evidence: readonly Id[];
  proposedBy: Id | null;
  id?: Id;
}): Promise<DesignationRow> {
  const on = dependantsToday(ctx);
  const evidenceDueOn = input.state === 'active' ? evidenceDue(input.checked.purpose, { validFrom: input.checked.validFrom, evidenceCount: input.evidence.length }, on) : null;
  const values = {
    purpose: input.checked.purpose.key,
    scope: input.checked.scope,
    legalEntityId: input.checked.legalEntityId,
    relationshipId: input.checked.relationshipId,
    validFrom: input.checked.validFrom,
    validTo: input.checked.validTo,
    data: input.checked.data,
    state: input.state,
    evidence: [...input.evidence],
    evidenceDueOn,
  };
  let row: DesignationRow;
  if (input.existing) {
    [row] = await ctx.tx.update(peopleDependantDesignation)
      .set({ ...values, version: input.existing.version + 1 })
      .where(eq(peopleDependantDesignation.id, input.existing.id))
      .returning() as [DesignationRow];
  }
  else {
    [row] = await ctx.tx.insert(peopleDependantDesignation).values({
      id: input.id ?? newId(),
      organizationId: ctx.organization.id,
      dependantId: input.dependant.id,
      personId: input.dependant.personId,
      proposedBy: input.proposedBy,
      ...values,
    }).returning() as [DesignationRow];
  }
  await recordAuditEvent(ctx, {
    action: input.state === 'active' ? 'people.designation.saved' : 'people.designation.proposed',
    subject: { kind: designationKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
    changes: [{
      table: peopleDependantDesignation,
      id: row.id,
      fields: [...AUDITED, { column: peopleDependantDesignation.state, from: input.existing?.state ?? null, to: input.state }],
    }],
  });
  await watchEvidence(ctx, row);
  if (input.state === 'active') await announce(ctx, row, 'applied', row.validFrom);
  return row;
}

async function resultOf(ctx: OperationContext, row: DesignationRow, warnings: readonly DesignationWarning[], self: boolean): Promise<DesignationResult> {
  const dependant = await dependantView(ctx, { personId: row.personId, dependantId: row.dependantId, self });
  const designation = dependant.designations.find(item => item.id === row.id);
  if (!designation) throw refuse('domain_rule_violated', 'designation_not_readable');
  return { designation, warnings };
}

/**
 * Inserts an applied Designation whose write the caller authorized (the demo, an import plan),
 * with its checks, warnings, audit event, due work and event.
 */
export async function insertActiveDesignation(ctx: CommandContext, input: DesignateInput & { id?: Id }): Promise<{ readonly id: Id; readonly warnings: readonly DesignationWarning[] }> {
  const dependant = await findDependant(ctx, input.dependantId, { lock: true });
  const checked = await check(ctx, dependant, input);
  const rules = await dependantRules(ctx, dependantsToday(ctx));
  const warnings = await exclusiveCheck(ctx, { dependant, checked, exclusivity: exclusivityOf(checked.purpose, rules), except: null });
  const evidence = await checkEvidence(ctx, { personId: dependant.personId, purpose: checked.purpose, documentIds: input.evidence ?? [] });
  const row = await writeDesignation(ctx, { existing: null, dependant, checked, state: 'active', evidence, proposedBy: null, ...(input.id ? { id: input.id } : {}) });
  return { id: row.id, warnings };
}

/**
 * Designates a Dependant for a purpose as HR, or changes a Designation (send its version). Applied
 * at once. An exclusive purpose already claimed for the same human by another Person returns the
 * pack's warning (or the purpose's refusal).
 */
export const designate = defineCommand('people.designate', async (ctx, input: DesignateInput): Promise<DesignationResult> => {
  const dependant = await findDependant(ctx, input.dependantId, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: dependant.personId, classes: ['personal_identity'] });
  if (dependant.state !== 'active') throw refuse('domain_rule_violated', 'dependant_not_active', ['dependantId']);
  const existing = input.id ? await findDesignation(ctx, input.id, { lock: true }) : null;
  if (existing) {
    if (existing.dependantId !== dependant.id) throw refuse('invalid_input', 'designation_of_another_dependant', ['id']);
    ctx.expectVersion(existing.version);
    if (existing.state === 'cancelled' || existing.state === 'rejected' || existing.state === 'withdrawn') throw refuse('domain_rule_violated', 'designation_closed');
  }
  const checked = await check(ctx, dependant, input);
  const rules = await dependantRules(ctx, dependantsToday(ctx));
  const warnings = await exclusiveCheck(ctx, { dependant, checked, exclusivity: exclusivityOf(checked.purpose, rules), except: existing?.id ?? null });
  const evidence = await checkEvidence(ctx, { personId: dependant.personId, purpose: checked.purpose, documentIds: input.evidence ?? existing?.evidence ?? [] });
  const row = await writeDesignation(ctx, { existing, dependant, checked, state: 'active', evidence, proposedBy: existing?.proposedBy ?? null });
  return resultOf(ctx, row, warnings, false);
});

/**
 * The person proposes a Designation for one of their own Dependants (active or itself proposed),
 * or sends a returned one again: recorded as `proposed`, with the exclusive-purpose warning, and an
 * Approval Case opened.
 */
export const proposeDesignation = defineCommand('people.proposeDesignation', async (ctx, input: DesignateInput): Promise<DesignationResult> => {
  const personId = await selfPerson(ctx);
  await findPerson(ctx, personId, { lock: true });
  const dependant = await findDependant(ctx, input.dependantId, { lock: true });
  if (dependant.personId !== personId) throw refuse('invalid_input', 'dependant_of_another_person', ['dependantId']);
  await authorizeAboutPerson(ctx, { capability: 'huvela.self.use', personId, classes: ['personal_identity'] });
  if (dependant.state !== 'active' && dependant.state !== 'proposed' && dependant.state !== 'returned') throw refuse('domain_rule_violated', 'dependant_not_active', ['dependantId']);
  const existing = input.id ? await findDesignation(ctx, input.id, { lock: true }) : null;
  if (existing) {
    if (existing.dependantId !== dependant.id) throw refuse('invalid_input', 'designation_of_another_dependant', ['id']);
    ctx.expectVersion(existing.version);
    if (existing.state !== 'proposed' && existing.state !== 'returned') throw refuse('domain_rule_violated', 'not_a_proposal');
  }
  const checked = await check(ctx, dependant, input);
  const rules = await dependantRules(ctx, dependantsToday(ctx));
  const warnings = await exclusiveCheck(ctx, { dependant, checked, exclusivity: exclusivityOf(checked.purpose, rules), except: existing?.id ?? null });
  const evidence = await checkEvidence(ctx, { personId, purpose: checked.purpose, documentIds: input.evidence ?? existing?.evidence ?? [] });
  const row = await writeDesignation(ctx, { existing, dependant, checked, state: 'proposed', evidence, proposedBy: personId });
  const opened = await openCase(ctx, {
    requestType: DESIGNATION_PROPOSAL,
    subject: { kind: designationKind, id: row.id, personId, legalEntityId: row.legalEntityId, relationshipId: row.relationshipId },
    revision: String(row.version),
    facts: {},
  });
  if (opened.status !== 'not_coverable') {
    await ctx.tx.update(peopleDependantDesignation).set({ approvalCaseId: opened.caseId }).where(eq(peopleDependantDesignation.id, row.id));
  }
  return resultOf(ctx, { ...row, approvalCaseId: opened.status === 'not_coverable' ? row.approvalCaseId : opened.caseId }, warnings, true);
});

/** The person withdraws a Designation proposal of their own that is still waiting (send its version). */
export const withdrawDesignationProposal = defineCommand('people.withdrawDesignationProposal', async (ctx, input: { id: Id }): Promise<DesignationResult> => {
  const personId = await selfPerson(ctx);
  const row = await findDesignation(ctx, input.id, { lock: true });
  if (row.personId !== personId) throw refuse('invalid_input', 'dependant_of_another_person', ['id']);
  ctx.expectVersion(row.version);
  if (row.state !== 'proposed' && row.state !== 'returned') throw refuse('domain_rule_violated', 'not_a_proposal');
  if (row.approvalCaseId !== null) {
    await withdrawCase(ctx, { caseId: row.approvalCaseId }).catch((error: unknown) => {
      if (!(error instanceof HuvelaError) || error.code !== 'domain_rule_violated') throw error;
    });
  }
  let after = await findDesignation(ctx, row.id, { lock: true });
  if (after.state !== 'withdrawn') {
    [after] = await ctx.tx.update(peopleDependantDesignation).set({ state: 'withdrawn', version: after.version + 1 })
      .where(eq(peopleDependantDesignation.id, row.id))
      .returning() as [DesignationRow];
  }
  await recordAuditEvent(ctx, {
    action: 'people.designation.withdrawn',
    subject: { kind: designationKind, id: row.id, personId, legalEntityId: row.legalEntityId },
    changes: [{ table: peopleDependantDesignation, id: row.id, fields: [{ column: peopleDependantDesignation.state, from: row.state, to: 'withdrawn' }] }],
  });
  return resultOf(ctx, after, [], true);
});

/**
 * Applies the outcome of a Designation proposal's Approval Case, in the deciding transaction.
 * Approving one whose Dependant is not active yet is refused, so the decider decides the Dependant
 * first.
 */
export async function resolveDesignationProposal(ctx: CommandContext, input: { designationId: Id; state: 'approved' | 'rejected' | 'returned' | 'withdrawn' | 'expired' | 'cancelled' }): Promise<void> {
  const row = await findDesignation(ctx, input.designationId, { lock: true }).catch(() => null);
  if (!row || (row.state !== 'proposed' && row.state !== 'returned')) return;
  const to: DesignationState = input.state === 'approved' ? 'active' : input.state === 'rejected' ? 'rejected' : input.state === 'returned' ? 'returned' : 'withdrawn';
  if (to === row.state) return;
  let evidenceDueOn: LocalDate | null = null;
  if (to === 'active') {
    const dependant = await findDependant(ctx, row.dependantId);
    if (dependant.state !== 'active') throw refuse('domain_rule_violated', 'dependant_not_active');
    const purpose = await purposeFor(ctx, row.purpose);
    evidenceDueOn = evidenceDue(purpose, { validFrom: row.validFrom, evidenceCount: row.evidence.length }, dependantsToday(ctx));
  }
  const [updated] = await ctx.tx.update(peopleDependantDesignation)
    .set({ state: to, evidenceDueOn, version: row.version + 1 })
    .where(eq(peopleDependantDesignation.id, row.id))
    .returning() as [DesignationRow];
  await recordAuditEvent(ctx, {
    action: `people.designation.${to === 'active' ? 'applied' : to}`,
    subject: { kind: designationKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
    changes: [{ table: peopleDependantDesignation, id: row.id, fields: [{ column: peopleDependantDesignation.state, from: row.state, to }] }],
  });
  await watchEvidence(ctx, updated);
  if (to === 'active') await announce(ctx, updated, 'applied', updated.validFrom);
  else if (to === 'rejected') await announce(ctx, updated, 'rejected', dependantsToday(ctx));
}

/** Ends an active Designation on a day (its last day in force), as HR. */
export const endDesignation = defineCommand('people.endDesignation', async (ctx, input: { id: Id; on: LocalDate; reason?: string | null }): Promise<DesignationResult> => {
  const row = await findDesignation(ctx, input.id, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: row.personId, classes: ['personal_identity'] });
  ctx.expectVersion(row.version);
  if (row.state !== 'active') throw refuse('domain_rule_violated', 'designation_not_active');
  const on = LocalDate.parse(input.on);
  if (LocalDate.isBefore(on, row.validFrom)) throw refuse('invalid_input', 'validity_order', ['on']);
  const [updated] = await ctx.tx.update(peopleDependantDesignation)
    .set({ validTo: on, version: row.version + 1 })
    .where(eq(peopleDependantDesignation.id, row.id))
    .returning() as [DesignationRow];
  await recordAuditEvent(ctx, {
    action: 'people.designation.ended',
    subject: { kind: designationKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    changes: [{ table: peopleDependantDesignation, id: row.id, fields: [{ column: peopleDependantDesignation.validTo, from: row.validTo, to: on }] }],
  });
  await announce(ctx, updated, 'ended', on);
  return resultOf(ctx, updated, [], false);
});

/** Cancels a Designation recorded by mistake, with a reason, as HR. Its validity stays for the trail. */
export const cancelDesignation = defineCommand('people.cancelDesignation', async (ctx, input: { id: Id; reason: string }): Promise<DesignationResult> => {
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await findDesignation(ctx, input.id, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: row.personId, classes: ['personal_identity'] });
  ctx.expectVersion(row.version);
  if (row.state !== 'active') throw refuse('domain_rule_violated', 'designation_not_active');
  const [updated] = await ctx.tx.update(peopleDependantDesignation)
    .set({ state: 'cancelled', evidenceDueOn: null, version: row.version + 1 })
    .where(eq(peopleDependantDesignation.id, row.id))
    .returning() as [DesignationRow];
  await recordAuditEvent(ctx, {
    action: 'people.designation.cancelled',
    subject: { kind: designationKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
    reason,
    changes: [{ table: peopleDependantDesignation, id: row.id, fields: [{ column: peopleDependantDesignation.state, from: 'active', to: 'cancelled' }] }],
  });
  await watchEvidence(ctx, updated);
  await announce(ctx, updated, 'cancelled', dependantsToday(ctx));
  return resultOf(ctx, updated, [], false);
});

/**
 * Attaches an evidence Document to a Designation: HR on any it manages, the person on their own
 * (send the Designation's version). The next due day follows the purpose's periodicity.
 */
export const addDesignationEvidence = defineCommand('people.addDesignationEvidence', async (ctx, input: { id: Id; documentId: Id }): Promise<DesignationResult> => {
  const row = await findDesignation(ctx, input.id, { lock: true });
  const self = (await linkedPersonOf(ctx)) === row.personId;
  await authorizeAboutPerson(ctx, { capability: self ? 'huvela.self.use' : 'huvela.people.manage', personId: row.personId, classes: ['personal_identity'] });
  ctx.expectVersion(row.version);
  if (row.state === 'cancelled' || row.state === 'rejected' || row.state === 'withdrawn') throw refuse('domain_rule_violated', 'designation_closed');
  const purpose = await purposeFor(ctx, row.purpose);
  if (row.evidence.includes(input.documentId)) throw refuse('invalid_input', 'evidence_already_attached', ['documentId']);
  const [documentId] = await checkEvidence(ctx, { personId: row.personId, purpose, documentIds: [input.documentId] });
  const evidence = [...row.evidence, documentId!];
  const evidenceDueOn = row.state === 'active' ? evidenceDue(purpose, { validFrom: row.validFrom, evidenceCount: evidence.length }, dependantsToday(ctx)) : row.evidenceDueOn;
  const [updated] = await ctx.tx.update(peopleDependantDesignation)
    .set({ evidence, evidenceDueOn, version: row.version + 1 })
    .where(eq(peopleDependantDesignation.id, row.id))
    .returning() as [DesignationRow];
  await recordAuditEvent(ctx, {
    action: 'people.designation.evidence_added',
    subject: { kind: designationKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId },
    changes: [{ table: peopleDependantDesignation, id: row.id, fields: [{ column: peopleDependantDesignation.evidence, to: documentId! }] }],
  });
  await watchEvidence(ctx, updated);
  if (updated.state === 'active') await announce(ctx, updated, 'evidence_added', dependantsToday(ctx));
  return resultOf(ctx, updated, [], self);
});
