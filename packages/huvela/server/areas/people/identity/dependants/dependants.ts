/**
 * Dependants: HR saves one directly; the person proposes their own, and a holder of
 * `personal_identity` for that Person decides the Approval Case (Dependants change by request,
 * never decided by the line manager or the requester). A Dependant with no Designation for 90 days
 * is proposed for disposal; HR disposes of it with a reason.
 *
 * Validation lives here: the relation must be one of the serving pack's, an Identifier is
 * normalised and validated by the scheme of its issuing country's pack, a linked Person must exist
 * and not be the Person, and the birth date may not lie in the future. Identifier values never
 * reach an audit event or an outbox event.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../../kernel/access';
import { openCase, withdrawCase } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { relationshipsOf } from '../../relationships/core/reads';
import { identityFor } from '../persons/identity';
import { findPerson } from '../persons/person-rows';
import { authorizeAboutPerson } from '../persons/reach';
import { dependantDisposal } from './domain/dependants';
import { refuse } from './errors';
import { DEPENDANT_PROPOSAL, dependantKind, dependantsToday } from './kinds';
import { type DependantView, dependantView, spansOf } from './reads';
import { type DependantRow, dependantRules, findDependant, raiseDependantVersion } from './rows';
import { type ProposalState, peopleDependant, peopleDependantDesignation } from './schema';

const MAX_NAME = 200;
const COUNTRY = /^[A-Z]{2}$/;

export interface DependantValues {
  readonly name: string;
  readonly birthDate?: LocalDate | null;
  /** A code of the serving pack's relations. */
  readonly relation: string;
  readonly identifier?: { readonly scheme: string; readonly issuingCountry: string; readonly value: string } | null;
  readonly linkedPersonId?: Id | null;
}

export interface SaveDependantInput extends DependantValues {
  /** An existing Dependant to change (send its version); a new one otherwise. */
  readonly id?: Id | null;
  readonly personId: Id;
}

export interface ProposeDependantInput extends DependantValues {
  /** A returned proposal of the person's own to send again (send its version). */
  readonly id?: Id | null;
}

interface Checked {
  readonly name: string;
  readonly birthDate: LocalDate | null;
  readonly relation: string;
  readonly pack: string;
  readonly identifierScheme: string | null;
  readonly identifierCountry: string | null;
  readonly identifierValue: string | null;
  readonly linkedPersonId: Id | null;
}

/** Checks a Dependant's values against the serving pack and the Organization's Persons. */
async function check(ctx: OperationContext, personId: Id, values: DependantValues): Promise<Checked> {
  const on = dependantsToday(ctx);
  const name = (values.name ?? '').trim();
  if (name.length === 0 || name.length > MAX_NAME) throw refuse('invalid_input', 'name_required', ['name']);
  const birthDate = values.birthDate ? LocalDate.parse(values.birthDate) : null;
  if (birthDate !== null && LocalDate.isAfter(birthDate, on)) throw refuse('invalid_input', 'birth_date_future', ['birthDate']);
  const rules = await dependantRules(ctx, on);
  if (!rules.relations.some(item => item.code === values.relation)) throw refuse('invalid_input', 'unknown_relation', ['relation']);
  let identifierScheme: string | null = null;
  let identifierCountry: string | null = null;
  let identifierValue: string | null = null;
  if (values.identifier && values.identifier.value.trim().length > 0) {
    const country = values.identifier.issuingCountry.trim().toUpperCase();
    if (!COUNTRY.test(country)) throw refuse('invalid_input', 'issuing_country', ['identifier', 'issuingCountry']);
    const serving = identityFor(country, on);
    if (!serving.port.schemes.some(scheme => scheme.code === values.identifier!.scheme)) throw refuse('invalid_input', 'unknown_scheme', ['identifier', 'scheme']);
    const validated = serving.port.validateIdentifier(values.identifier.scheme, values.identifier.value.trim(), on);
    if (!validated.valid) throw refuse('invalid_input', validated.reason === 'check_digits' ? 'identifier_check_digits' : 'identifier_format', ['identifier', 'value']);
    identifierScheme = values.identifier.scheme;
    identifierCountry = country;
    identifierValue = validated.value;
  }
  const linkedPersonId = values.linkedPersonId ?? null;
  if (linkedPersonId !== null) {
    if (linkedPersonId === personId) throw refuse('invalid_input', 'linked_to_self', ['linkedPersonId']);
    await findPerson(ctx, linkedPersonId);
  }
  return { name, birthDate, relation: values.relation, pack: rules.pack, identifierScheme, identifierCountry, identifierValue, linkedPersonId };
}

/** The audited fields of a Dependant (values of classified columns are named, never written into the event). */
const AUDITED = [
  peopleDependant.name, peopleDependant.birthDate, peopleDependant.relation, peopleDependant.identifierScheme, peopleDependant.identifierValue,
  peopleDependant.linkedPersonId,
];

async function insertDependant(ctx: CommandContext, input: { personId: Id; checked: Checked; state: ProposalState; proposedBy: Id | null; id?: Id }): Promise<Id> {
  const id = input.id ?? newId();
  await ctx.tx.insert(peopleDependant).values({
    id,
    organizationId: ctx.organization.id,
    personId: input.personId,
    ...input.checked,
    state: input.state,
    proposedBy: input.proposedBy,
  });
  await recordAuditEvent(ctx, {
    action: input.state === 'active' ? 'people.dependant.saved' : 'people.dependant.proposed',
    subject: { kind: dependantKind, id, personId: input.personId },
    changes: [{ table: peopleDependant, id, fields: [...AUDITED, { column: peopleDependant.state, to: input.state }] }],
  });
  return id;
}

async function updateDependant(ctx: CommandContext, row: DependantRow, checked: Checked, state: ProposalState): Promise<void> {
  await ctx.tx.update(peopleDependant).set({ ...checked, state }).where(eq(peopleDependant.id, row.id));
  await raiseDependantVersion(ctx, row);
  await recordAuditEvent(ctx, {
    action: state === 'active' ? 'people.dependant.saved' : 'people.dependant.proposed',
    subject: { kind: dependantKind, id: row.id, personId: row.personId },
    changes: [{ table: peopleDependant, id: row.id, fields: [...AUDITED, { column: peopleDependant.state, from: row.state, to: state }] }],
  });
}

/**
 * Inserts a Dependant whose write the caller authorized (the demo, an import plan): `active`, with
 * its audit event.
 */
export async function insertActiveDependant(ctx: CommandContext, input: SaveDependantInput & { id?: Id | null }): Promise<Id> {
  const checked = await check(ctx, input.personId, input);
  return insertDependant(ctx, { personId: input.personId, checked, state: 'active', proposedBy: null, ...(input.id ? { id: input.id } : {}) });
}

/**
 * Saves a Dependant of a Person as HR: a new one, or a change to an existing one (send its version).
 * Applied at once; a pending proposal of the person's is applied by this save too.
 */
export const saveDependant = defineCommand('people.saveDependant', async (ctx, input: SaveDependantInput): Promise<DependantView> => {
  await findPerson(ctx, input.personId, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: input.personId, classes: ['personal_identity'] });
  const checked = await check(ctx, input.personId, input);
  if (input.id) {
    const row = await findDependant(ctx, input.id, { lock: true });
    if (row.personId !== input.personId) throw refuse('invalid_input', 'dependant_of_another_person', ['id']);
    ctx.expectVersion(row.version);
    await updateDependant(ctx, row, checked, 'active');
    return dependantView(ctx, { personId: row.personId, dependantId: row.id, self: false });
  }
  const id = await insertDependant(ctx, { personId: input.personId, checked, state: 'active', proposedBy: null });
  return dependantView(ctx, { personId: input.personId, dependantId: id, self: false });
});

/** The viewer's linked Person, or `no_access`: self-service needs a link. */
export async function selfPerson(ctx: OperationContext): Promise<Id> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('domain_rule_violated', 'not_linked');
  return personId;
}

/**
 * The relationship a proposal's Approval Case is anchored on, so that a Grant over its Legal Entity
 * covers the case: the Person's relationship in force today, else the latest confirmed one, else
 * the first; none for a Person without one (then only an Organization-wide Grant covers it).
 */
async function caseAnchor(ctx: OperationContext, personId: Id): Promise<{ relationshipId?: Id; legalEntityId?: Id }> {
  const on = dependantsToday(ctx);
  const relationships = (await relationshipsOf(ctx, { personId })).filter(item => item.recordState !== 'cancelled');
  const confirmed = relationships.filter(item => item.recordState === 'confirmed');
  const current = confirmed.find(item => !LocalDate.isAfter(item.start, on) && (item.end === null || !LocalDate.isBefore(item.end, on)));
  const chosen = current ?? confirmed.at(-1) ?? relationships[0];
  return chosen ? { relationshipId: chosen.id, legalEntityId: chosen.legalEntityId } : {};
}

/**
 * The person proposes one of their own Dependants (or sends a returned proposal again): recorded
 * as `proposed` and an Approval Case opened for a holder of `personal_identity` over them.
 */
export const proposeDependant = defineCommand('people.proposeDependant', async (ctx, input: ProposeDependantInput): Promise<DependantView> => {
  const personId = await selfPerson(ctx);
  await findPerson(ctx, personId, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.self.use', personId, classes: ['personal_identity'] });
  const checked = await check(ctx, personId, input);
  let id: Id;
  let revision: number;
  if (input.id) {
    const row = await findDependant(ctx, input.id, { lock: true });
    if (row.personId !== personId) throw refuse('invalid_input', 'dependant_of_another_person', ['id']);
    ctx.expectVersion(row.version);
    if (row.state !== 'proposed' && row.state !== 'returned') throw refuse('domain_rule_violated', 'not_a_proposal');
    await updateDependant(ctx, row, checked, 'proposed');
    id = row.id;
    revision = row.version + 1;
  }
  else {
    id = await insertDependant(ctx, { personId, checked, state: 'proposed', proposedBy: personId });
    revision = 1;
  }
  const opened = await openCase(ctx, {
    requestType: DEPENDANT_PROPOSAL,
    subject: { kind: dependantKind, id, personId, ...await caseAnchor(ctx, personId) },
    revision: String(revision),
    facts: {},
  });
  if (opened.status !== 'not_coverable') {
    await ctx.tx.update(peopleDependant).set({ approvalCaseId: opened.caseId }).where(eq(peopleDependant.id, id));
  }
  return dependantView(ctx, { personId, dependantId: id, self: true });
});

/** The person withdraws a proposal of their own that is still waiting (send its version). */
export const withdrawDependantProposal = defineCommand('people.withdrawDependantProposal', async (ctx, input: { id: Id }): Promise<DependantView> => {
  const personId = await selfPerson(ctx);
  const row = await findDependant(ctx, input.id, { lock: true });
  if (row.personId !== personId) throw refuse('invalid_input', 'dependant_of_another_person', ['id']);
  ctx.expectVersion(row.version);
  if (row.state !== 'proposed' && row.state !== 'returned') throw refuse('domain_rule_violated', 'not_a_proposal');
  if (row.approvalCaseId !== null) {
    // The case's resolution moves the row to `withdrawn` (`onResolved`); a case already closed is left as it is.
    await withdrawCase(ctx, { caseId: row.approvalCaseId }).catch((error: unknown) => {
      if (!(error instanceof HuvelaError) || error.code !== 'domain_rule_violated') throw error;
    });
  }
  const after = await findDependant(ctx, row.id, { lock: true });
  if (after.state !== 'withdrawn') {
    await ctx.tx.update(peopleDependant).set({ state: 'withdrawn' }).where(eq(peopleDependant.id, row.id));
    await raiseDependantVersion(ctx, after);
  }
  await recordAuditEvent(ctx, {
    action: 'people.dependant.withdrawn',
    subject: { kind: dependantKind, id: row.id, personId },
    changes: [{ table: peopleDependant, id: row.id, fields: [{ column: peopleDependant.state, from: row.state, to: 'withdrawn' }] }],
  });
  return dependantView(ctx, { personId, dependantId: row.id, self: true });
});

/**
 * Applies the outcome of a Dependant proposal's Approval Case, in the deciding transaction:
 * approved becomes `active`, rejected `rejected`, returned `returned` (the person may send it
 * again), anything else `withdrawn`. A case about an older revision changes nothing.
 */
export async function resolveDependantProposal(ctx: CommandContext, input: { dependantId: Id; revision: string; state: 'approved' | 'rejected' | 'returned' | 'withdrawn' | 'expired' | 'cancelled' }): Promise<void> {
  const row = await findDependant(ctx, input.dependantId, { lock: true }).catch(() => null);
  if (!row || (row.state !== 'proposed' && row.state !== 'returned')) return;
  const to: ProposalState = input.state === 'approved' ? 'active' : input.state === 'rejected' ? 'rejected' : input.state === 'returned' ? 'returned' : 'withdrawn';
  if (to === row.state) return;
  await ctx.tx.update(peopleDependant).set({ state: to }).where(eq(peopleDependant.id, row.id));
  await raiseDependantVersion(ctx, row);
  await recordAuditEvent(ctx, {
    action: `people.dependant.${to === 'active' ? 'applied' : to}`,
    subject: { kind: dependantKind, id: row.id, personId: row.personId },
    changes: [{ table: peopleDependant, id: row.id, fields: [{ column: peopleDependant.state, from: row.state, to }] }],
  });
}

/**
 * Disposes of a Dependant proposed for disposal (no Designation in force for 90 days), with a
 * reason: the row and its never-applied proposals are deleted, the trail keeps the reason and the
 * id. Refused while it is kept or the 90 days have not passed.
 */
export const disposeDependant = defineCommand('people.disposeDependant', async (ctx, input: { id: Id; reason: string }): Promise<{ readonly id: Id; readonly disposed: true }> => {
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await findDependant(ctx, input.id, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: row.personId, classes: ['personal_identity'] });
  ctx.expectVersion(row.version);
  const designations = await ctx.tx.select().from(peopleDependantDesignation)
    .where(and(eq(peopleDependantDesignation.organizationId, ctx.organization.id), eq(peopleDependantDesignation.dependantId, row.id)));
  const recordedOn = LocalDate.parse(String(row.createdAt).slice(0, 10));
  const disposal = dependantDisposal({ recordedOn, designations: spansOf(designations) }, dependantsToday(ctx));
  if (row.state === 'active' && disposal.state !== 'proposed') throw refuse('domain_rule_violated', 'not_proposed_for_disposal');
  await ctx.tx.delete(peopleDependantDesignation)
    .where(and(eq(peopleDependantDesignation.organizationId, ctx.organization.id), eq(peopleDependantDesignation.dependantId, row.id)));
  await ctx.tx.delete(peopleDependant).where(eq(peopleDependant.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'people.dependant.disposed',
    subject: { kind: dependantKind, id: row.id, personId: row.personId },
    reason,
  });
  return { id: row.id, disposed: true };
});
