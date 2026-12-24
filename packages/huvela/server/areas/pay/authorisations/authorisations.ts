/**
 * Deduction Authorisations, Payees and Opposition Records.
 *
 * Commands, each authorised by the access module for the relationship and audited:
 * - `recordAuthorisation`: the legal basis of a deduction (`checkBasis`), its evidence (a
 *   Document; the approved Clause Version of a collective clause, checked through the rules
 *   kernel), validity, limit and Run Kinds. A collective clause the relationship has opposed in
 *   time is refused: no deduction is created against a timely opposition.
 * - `revokeAuthorisation`: from a day, with a reason; the lines on it stop being deducted.
 * - `savePayee`: the third party a court order or a consigned credit pays, with the account the
 *   pack's payment scheme checks; masked wherever shown.
 * - `recordOpposition` / `withdrawOpposition`: in one step, by HR or by the worker for themself,
 *   never approved. An opposition takes effect at once from the day it was received: every
 *   authorisation of that clause for the relationship becomes `opposed` from then.
 *
 * Reads: `authorisations` (stable, no access projection: the lines of the `recurring` group and
 * payroll read the state on a date), `authorisationList` (the Deduction Authorisations page,
 * `payroll_restricted` held), `oppositionList` (the oppositions page, `protected` held).
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { acceptanceEvidence } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { getAgreement } from '../../../kernel/rules';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { relationshipKind } from '../../people';
import { ensureSubject } from '../base/subjects';
import { checkSchemeDetails } from '../accounts/schemes';
import { notFoundIn, refuseIn, refuseIssues } from '../recurring/errors';
import { authorisationChanged } from '../recurring/events';
import { PAY_MANAGE, PAY_VIEW, PAY_VIEW_OWN } from '../recurring/kinds';
import { payToday } from '../base/kinds';
import {
  type AuthorisationState, BASIS_RULES, type Basis, type LimitKind, type OppositionChannel, checkBasis, oppositionEffect, stateOn,
} from './domain/basis';
import { authorisationKind, oppositionKind } from './kinds';
import { payAuthorisation, payOpposition, payPayee } from './schema';

const G = 'authorisations';

export interface PlanAdhesion {
  readonly relationshipId: Id;
  readonly planVersionId: Id;
  readonly option: string;
  readonly validFrom: LocalDate;
  readonly amount: string;
  readonly currency: string;
  readonly valuation?: 'statutory_transport';
}

/** The exact business terms displayed and signed in the Acceptance. */
export function planAdhesionReference(input: PlanAdhesion): string {
  const terms = [input.relationshipId, input.planVersionId, input.option, input.validFrom, input.amount, input.currency];
  return `benefits.plan_adhesion:${JSON.stringify(input.valuation ? [...terms, input.valuation] : terms)}`;
}

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

type AuthorisationRow = typeof payAuthorisation.$inferSelect;

const auditSubject = (row: { id: Id; personId: Id; legalEntityId: Id; relationshipId: Id }, kind = authorisationKind) =>
  ({ kind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId });

async function findAuthorisation(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<AuthorisationRow> {
  const query = ctx.tx.select().from(payAuthorisation).where(and(eq(payAuthorisation.organizationId, ctx.organization.id), eq(payAuthorisation.id, id))).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFoundIn('pay_authorisation');
  return row;
}

/** Checks that a Clause Version is an approved version of a clause of the agreement. */
async function checkClause(ctx: OperationContext, agreementId: Id | null, clauseVersionId: Id): Promise<void> {
  if (!agreementId) throw refuseIn(G, 'invalid_input', 'agreement_required', ['agreementId']);
  const detail = await getAgreement(ctx, { id: agreementId });
  const version = detail.clauses.flatMap(clause => clause.versions).find(item => item.id === clauseVersionId);
  if (!version) throw notFoundIn('agreement_clause_version');
  if (version.state !== 'approved') throw refuseIn(G, 'domain_rule_violated', 'clause_not_approved', ['clauseVersionId']);
}

/** The opposition in force of a relationship to a Clause Version, on a date: the last row of either kind received by then. */
async function oppositionInForce(ctx: OperationContext, relationshipId: Id, clauseVersionId: Id, date: LocalDate): Promise<{ id: Id; receivedOn: LocalDate } | null> {
  const rows = await ctx.tx.select().from(payOpposition)
    .where(and(eq(payOpposition.organizationId, ctx.organization.id), eq(payOpposition.relationshipId, relationshipId), eq(payOpposition.clauseVersionId, clauseVersionId)))
    .orderBy(desc(payOpposition.createdAt));
  const withdrawn = new Set(rows.filter(row => row.kind === 'withdrawal').map(row => row.withdrawsId));
  const found = rows.find(row => row.kind === 'opposition' && !withdrawn.has(row.id) && LocalDate.compare(row.receivedOn, date) <= 0);
  return found ? { id: found.id, receivedOn: found.receivedOn } : null;
}

// ---------------------------------------------------------------------------------------------
// Deduction Authorisations

export interface RecordAuthorisationInput {
  readonly id?: Id | null;
  readonly relationshipId: Id;
  readonly basis: Basis;
  readonly evidenceDocumentId?: Id | null;
  readonly agreementId?: Id | null;
  readonly clauseVersionId?: Id | null;
  /** The case or contract number of a court order or a consigned credit. */
  readonly reference?: string | null;
  readonly limitKind?: LimitKind | null;
  readonly limitAmount?: string | null;
  readonly limitRate?: string | null;
  readonly validFrom: LocalDate;
  readonly validUntil?: LocalDate | null;
  readonly runKinds?: readonly string[] | null;
  /** The reason of an advance, or what the evidence says (`payroll_restricted`). */
  readonly note?: string | null;
}

export interface AuthorisationView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly basis: Basis | null;
  /** The state today. */
  readonly state: AuthorisationState | null;
  readonly validFrom: LocalDate;
  readonly validUntil: LocalDate | null;
  readonly endedOn: LocalDate | null;
  readonly limitKind: LimitKind | null;
  readonly limitAmount: string | null;
  readonly limitRate: string | null;
  readonly runKinds: readonly string[];
  readonly evidenceDocumentId: Id | null;
  readonly clauseVersionId: Id | null;
  readonly reference: string | null;
  readonly note: string | null;
  readonly endReason: string | null;
  /** The third party it pays: its name and masked account, never the details. */
  readonly payee: { readonly name: string | null; readonly identifier: string | null; readonly masked: string | null } | null;
  readonly version: number;
  /** Fields the viewer's rule does not cover. */
  readonly hidden: readonly string[];
}

/**
 * Records the legal basis of a deduction from a relationship's pay. Refused without a basis, or
 * without the evidence, reference or limit its basis needs; a collective clause must be an
 * approved version, and is refused for a relationship that opposed it in time.
 */
export const recordAuthorisation = defineCommand('pay.recordAuthorisation', async (ctx, input: RecordAuthorisationInput): Promise<AuthorisationView> => {
  if (input.basis === 'plan_adhesion') throw refuseIn(G, 'domain_rule_violated', 'plan_adhesion_requires_acceptance', ['basis']);
  const validFrom = LocalDate.parse(input.validFrom);
  const validUntil = input.validUntil ? LocalDate.parse(input.validUntil) : null;
  const issues = checkBasis({
    basis: input.basis,
    evidenceDocumentId: input.evidenceDocumentId ?? null,
    clauseVersionId: input.clauseVersionId ?? null,
    reference: input.reference ?? null,
    limitKind: input.limitKind ?? 'none',
    limitAmount: input.limitAmount?.trim() || null,
    limitRate: input.limitRate?.trim() || null,
    validFrom,
    validUntil,
  });
  if (issues.length > 0) throw refuseIssues(G, issues);
  const subject = await ensureSubject(ctx, input.relationshipId, validFrom);
  await authorize(ctx, {
    capability: PAY_MANAGE,
    subject: { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
    classes: ['payroll_financial', 'payroll_restricted'],
  });
  if (input.basis === 'collective_clause') {
    await checkClause(ctx, input.agreementId ?? null, input.clauseVersionId!);
    if (await oppositionInForce(ctx, subject.relationshipId, input.clauseVersionId!, validFrom)) throw refuseIn(G, 'domain_rule_violated', 'opposed', ['clauseVersionId']);
  }
  const limitKind = input.limitKind ?? 'none';
  const [row] = await ctx.tx.insert(payAuthorisation).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    relationshipId: subject.relationshipId,
    personId: subject.personId,
    legalEntityId: subject.legalEntityId,
    basis: input.basis,
    state: 'active',
    limitKind,
    limitAmount: limitKind === 'amount' ? input.limitAmount!.trim() : null,
    limitRate: limitKind === 'rate' ? input.limitRate!.trim() : null,
    reference: input.reference?.trim() || null,
    note: input.note?.trim() || null,
    validFrom,
    validUntil,
    evidenceDocumentId: BASIS_RULES[input.basis].evidence === 'document' ? input.evidenceDocumentId ?? null : null,
    agreementId: input.basis === 'collective_clause' ? input.agreementId ?? null : null,
    clauseVersionId: input.basis === 'collective_clause' ? input.clauseVersionId ?? null : null,
    runKinds: [...new Set(input.runKinds ?? [])],
    recordedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'pay.authorisation.recorded',
    subject: auditSubject(row!),
    changes: [{ table: payAuthorisation, id: row!.id, fields: [payAuthorisation.basis, payAuthorisation.state, payAuthorisation.validFrom, payAuthorisation.limitKind, payAuthorisation.reference] }],
  });
  await publish(ctx, authorisationChanged, {
    subject: { kind: relationshipKind, id: subject.relationshipId },
    data: { authorisationId: row!.id, relationshipId: subject.relationshipId, state: 'active', effectiveDate: validFrom },
  });
  return (await authorisationViews(ctx, { ids: [row!.id], capability: PAY_VIEW, selfOnly: false }))[0] ?? toView(row!, payToday(ctx), []);
});

/** Only the worker can create this authority; a specialist cannot substitute a Document ID. */
export async function recordPlanAdhesion(ctx: CommandContext, input: PlanAdhesion & { acceptanceId: Id }): Promise<Id> {
  const subject = await ensureSubject(ctx, input.relationshipId, input.validFrom);
  await authorize(ctx, { capability: 'huvela.benefits.self', selfOnly: true,
    subject: { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId }, classes: ['payroll_financial'] });
  const proof = await acceptanceEvidence(ctx, { acceptanceId: input.acceptanceId });
  const reference = planAdhesionReference(input);
  if (ctx.actor.kind !== 'user' || proof.personId !== subject.personId || proof.onBehalfId !== null || proof.level === 'acknowledgement' || proof.agreedValue !== reference) {
    throw refuseIn(G, 'domain_rule_violated', 'plan_adhesion_requires_acceptance', ['acceptanceId']);
  }
  const [row] = await ctx.tx.insert(payAuthorisation).values({
    organizationId: ctx.organization.id, id: proof.id, relationshipId: subject.relationshipId, personId: subject.personId,
    legalEntityId: subject.legalEntityId, basis: 'plan_adhesion', state: 'active', limitKind: 'none', validFrom: input.validFrom,
    evidenceDocumentId: proof.documentId, reference, recordedBy: ctx.actor.userId,
  }).onConflictDoNothing().returning();
  if (!row) throw refuseIn(G, 'domain_rule_violated', 'plan_adhesion_already_recorded', ['acceptanceId']);
  await recordAuditEvent(ctx, { action: 'pay.authorisation.recorded', subject: auditSubject(row), changes: [
    { table: payAuthorisation, id: row.id, fields: [payAuthorisation.basis, payAuthorisation.state, payAuthorisation.validFrom, payAuthorisation.reference] },
  ] });
  await publish(ctx, authorisationChanged, { subject: { kind: relationshipKind, id: subject.relationshipId },
    data: { authorisationId: row.id, relationshipId: subject.relationshipId, state: 'active', effectiveDate: input.validFrom } });
  return row.id;
}

/** Revokes an authorisation from a day (send its version): the deductions on it stop from that day. */
export const revokeAuthorisation = defineCommand('pay.revokeAuthorisation', async (ctx, input: { authorisationId: Id; from: LocalDate; reason: string }): Promise<AuthorisationView> => {
  const row = await findAuthorisation(ctx, input.authorisationId, { lock: true });
  ctx.expectVersion(row.version);
  await authorize(ctx, { capability: PAY_MANAGE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['payroll_financial', 'payroll_restricted'] });
  const reason = input.reason?.trim();
  if (!reason) throw refuseIn(G, 'invalid_input', 'reason_required', ['reason']);
  if (row.state !== 'active') throw refuseIn(G, 'domain_rule_violated', 'not_active', null, { state: row.state });
  const from = LocalDate.parse(input.from);
  if (LocalDate.compare(from, row.validFrom) < 0) throw refuseIn(G, 'invalid_input', 'before_start', ['from']);
  const [updated] = await ctx.tx.update(payAuthorisation)
    .set({ state: 'revoked', endedOn: from, endReason: reason, version: row.version + 1, updatedAt: ctx.clock.now() })
    .where(and(eq(payAuthorisation.organizationId, ctx.organization.id), eq(payAuthorisation.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'pay.authorisation.revoked',
    subject: auditSubject(row),
    reason,
    changes: [{ table: payAuthorisation, id: row.id, fields: [payAuthorisation.state, payAuthorisation.endedOn] }],
  });
  await publish(ctx, authorisationChanged, {
    subject: { kind: relationshipKind, id: row.relationshipId },
    data: { authorisationId: row.id, relationshipId: row.relationshipId, state: 'revoked', effectiveDate: from },
  });
  return (await authorisationViews(ctx, { ids: [row.id], capability: PAY_VIEW, selfOnly: false }))[0] ?? toView(updated!, payToday(ctx), []);
});

export interface SavePayeeInput {
  readonly authorisationId: Id;
  readonly name: string;
  readonly identifier?: string | null;
  readonly scheme?: string | null;
  readonly details?: Readonly<Record<string, unknown>> | null;
}

/**
 * Keeps the Payee of an authorisation whose money goes to a third party (send the authorisation's
 * version): its name, identifier and payment account, checked by the payment scheme of the pack
 * serving the Legal Entity. Refused for a basis that pays nobody else.
 */
export const savePayee = defineCommand('pay.savePayee', async (ctx, input: SavePayeeInput): Promise<AuthorisationView> => {
  const row = await findAuthorisation(ctx, input.authorisationId, { lock: true });
  ctx.expectVersion(row.version);
  await authorize(ctx, { capability: PAY_MANAGE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['payroll_restricted'] });
  if (!BASIS_RULES[row.basis].payee) throw refuseIn(G, 'domain_rule_violated', 'payee_not_for_basis', ['authorisationId']);
  const name = input.name?.trim();
  if (!name) throw refuseIn(G, 'invalid_input', 'payee_name', ['name']);
  let account: { scheme: string; details: Readonly<Record<string, string>>; masked: string } | null = null;
  if (input.scheme) {
    const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
    const checked = checkSchemeDetails(entity.country, payToday(ctx), input.scheme, input.details ?? {});
    if (checked.check.issues.length > 0) throw refuseIssues(G, checked.check.issues);
    account = { scheme: input.scheme, details: checked.check.details, masked: checked.check.masked };
  }
  const values = {
    name: name.slice(0, 160),
    identifier: input.identifier?.trim() || null,
    scheme: account?.scheme ?? null,
    details: account?.details ?? {},
    masked: account?.masked ?? null,
  };
  const [existing] = await ctx.tx.select().from(payPayee).where(and(eq(payPayee.organizationId, ctx.organization.id), eq(payPayee.authorisationId, row.id))).limit(1);
  const [payee] = existing
    ? await ctx.tx.update(payPayee).set({ ...values, version: existing.version + 1, updatedAt: ctx.clock.now() }).where(eq(payPayee.id, existing.id)).returning()
    : await ctx.tx.insert(payPayee).values({ organizationId: ctx.organization.id, authorisationId: row.id, relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId, ...values }).returning();
  await ctx.tx.update(payAuthorisation).set({ version: row.version + 1, updatedAt: ctx.clock.now() }).where(eq(payAuthorisation.id, row.id));
  await recordAuditEvent(ctx, {
    action: existing ? 'pay.payee.changed' : 'pay.payee.recorded',
    subject: auditSubject(row),
    changes: [{ table: payPayee, id: payee!.id, fields: [payPayee.name, payPayee.identifier, payPayee.scheme, payPayee.details] }],
  });
  return (await authorisationViews(ctx, { ids: [row.id], capability: PAY_VIEW, selfOnly: false }))[0]!;
});

/** Whether an authorisation has the Payee its basis needs (a court order and a consigned credit pay a third party). */
export async function payeeMissing(ctx: OperationContext, authorisationIds: readonly Id[]): Promise<ReadonlySet<Id>> {
  if (authorisationIds.length === 0) return new Set();
  const rows = await ctx.tx.select({ id: payAuthorisation.id, basis: payAuthorisation.basis }).from(payAuthorisation)
    .where(and(eq(payAuthorisation.organizationId, ctx.organization.id), inArray(payAuthorisation.id, [...authorisationIds])));
  const payees = await ctx.tx.select({ id: payPayee.authorisationId }).from(payPayee)
    .where(and(eq(payPayee.organizationId, ctx.organization.id), inArray(payPayee.authorisationId, [...authorisationIds])));
  const named = new Set(payees.map(item => item.id));
  return new Set(rows.filter(row => BASIS_RULES[row.basis].payee && !named.has(row.id)).map(row => row.id));
}

// ---------------------------------------------------------------------------------------------
// Stable read: the state on a date

export interface AuthorisationOnDate {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly basis: Basis;
  readonly reference: string | null;
  readonly state: AuthorisationState;
  readonly runKinds: readonly string[];
  readonly payeeMissing: boolean;
}

/**
 * The state of some authorisations on a date (stable, no access projection: the `recurring` group
 * and payroll read it to know whether a deduction may be made). A missing id has no entry.
 */
export const authorisations = defineQuery('pay.authorisations', async (ctx, input: { ids: readonly Id[]; date: LocalDate }): Promise<ReadonlyMap<Id, AuthorisationOnDate>> => {
  if (input.ids.length === 0) return new Map();
  const date = LocalDate.parse(input.date);
  const rows = await ctx.tx.select().from(payAuthorisation)
    .where(and(eq(payAuthorisation.organizationId, ctx.organization.id), inArray(payAuthorisation.id, [...new Set(input.ids)])));
  const missing = await payeeMissing(ctx, rows.map(row => row.id));
  return new Map(rows.map(row => [row.id, {
    id: row.id,
    relationshipId: row.relationshipId,
    basis: row.basis,
    reference: row.reference,
    state: stateOn(row, date),
    runKinds: row.runKinds,
    payeeMissing: missing.has(row.id),
  }]));
});

/** The authorisations of a relationship, for the recurring form (stable; the command authorises). */
export async function authorisationsOfRelationship(ctx: OperationContext, relationshipId: Id): Promise<readonly AuthorisationRow[]> {
  return ctx.tx.select().from(payAuthorisation)
    .where(and(eq(payAuthorisation.organizationId, ctx.organization.id), eq(payAuthorisation.relationshipId, relationshipId)));
}

// ---------------------------------------------------------------------------------------------
// Opposition Records

export interface RecordOppositionInput {
  readonly relationshipId: Id;
  readonly agreementId: Id;
  readonly clauseVersionId: Id;
  readonly receivedOn: LocalDate;
  readonly channel: OppositionChannel;
  readonly evidenceDocumentId?: Id | null;
  readonly note?: string | null;
}

export interface OppositionView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly agreementId: Id;
  readonly clauseVersionId: Id;
  readonly receivedOn: LocalDate | null;
  readonly channel: OppositionChannel | null;
  readonly note: string | null;
  readonly evidenceDocumentId: Id | null;
  /** Withdrawn later, on the day of the withdrawal. */
  readonly withdrawnOn: LocalDate | null;
  readonly hidden: readonly string[];
}

/** Whether the actor is the relationship's own Person (the worker records their own opposition). */
async function isOwn(ctx: OperationContext, personId: Id): Promise<boolean> {
  return (await linkedPersonOf(ctx)) === personId;
}

/**
 * Records an Opposition Record to a collective clause's contribution, in one step and with no
 * approval, by HR or by the worker for themself. It takes effect at once: every authorisation of
 * that clause for the relationship is `opposed` from the day it was received.
 */
export const recordOpposition = defineCommand('pay.recordOpposition', async (ctx, input: RecordOppositionInput): Promise<OppositionView> => {
  const receivedOn = LocalDate.parse(input.receivedOn);
  const subject = await ensureSubject(ctx, input.relationshipId, receivedOn);
  const own = await isOwn(ctx, subject.personId);
  await authorize(ctx, {
    capability: own ? PAY_VIEW_OWN : PAY_MANAGE,
    subject: { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
    classes: ['protected'],
    ...(own ? { selfOnly: true } : {}),
  });
  await checkClause(ctx, input.agreementId, input.clauseVersionId);
  if (await oppositionInForce(ctx, subject.relationshipId, input.clauseVersionId, receivedOn)) throw refuseIn(G, 'domain_rule_violated', 'already_opposed', ['clauseVersionId']);
  const [row] = await ctx.tx.insert(payOpposition).values({
    organizationId: ctx.organization.id,
    relationshipId: subject.relationshipId,
    personId: subject.personId,
    legalEntityId: subject.legalEntityId,
    agreementId: input.agreementId,
    clauseVersionId: input.clauseVersionId,
    kind: 'opposition',
    receivedOn,
    channel: own ? 'huvela' : input.channel,
    note: input.note?.trim() || null,
    evidenceDocumentId: input.evidenceDocumentId ?? null,
    recordedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'pay.opposition.recorded',
    subject: auditSubject(row!, oppositionKind),
    changes: [{ table: payOpposition, id: row!.id, fields: [payOpposition.kind, payOpposition.receivedOn, payOpposition.channel, payOpposition.clauseVersionId] }],
  });
  // Every deduction of the clause stops from the day the opposition was received.
  const reached = await ctx.tx.select().from(payAuthorisation)
    .where(and(
      eq(payAuthorisation.organizationId, ctx.organization.id),
      eq(payAuthorisation.relationshipId, subject.relationshipId),
      eq(payAuthorisation.clauseVersionId, input.clauseVersionId),
      eq(payAuthorisation.state, 'active'),
    ));
  for (const authorisation of reached) {
    const from = LocalDate.parse(oppositionEffect(receivedOn, authorisation.validFrom));
    await ctx.tx.update(payAuthorisation)
      .set({ state: 'opposed', endedOn: from, version: authorisation.version + 1, updatedAt: ctx.clock.now() })
      .where(eq(payAuthorisation.id, authorisation.id));
    await recordAuditEvent(ctx, {
      action: 'pay.authorisation.opposed',
      subject: auditSubject(authorisation),
      changes: [{ table: payAuthorisation, id: authorisation.id, fields: [payAuthorisation.state, payAuthorisation.endedOn] }],
    });
    await publish(ctx, authorisationChanged, {
      subject: { kind: relationshipKind, id: subject.relationshipId },
      data: { authorisationId: authorisation.id, relationshipId: subject.relationshipId, state: 'opposed', effectiveDate: from },
    });
  }
  return (await oppositionViews(ctx, { ids: [row!.id], capability: own ? PAY_VIEW_OWN : PAY_VIEW, selfOnly: own }))[0]!;
});

/**
 * Withdraws an Opposition Record from a day, with a second row (the first stays as it was). The
 * authorisations it stopped stay stopped: a new contribution is a new authorisation, never one
 * charged back to the day of the opposition.
 */
export const withdrawOpposition = defineCommand('pay.withdrawOpposition', async (ctx, input: { oppositionId: Id; receivedOn: LocalDate; channel: OppositionChannel; note?: string | null }): Promise<OppositionView> => {
  const [row] = await ctx.tx.select().from(payOpposition)
    .where(and(eq(payOpposition.organizationId, ctx.organization.id), eq(payOpposition.id, input.oppositionId), eq(payOpposition.kind, 'opposition')))
    .limit(1);
  if (!row) throw notFoundIn('pay_opposition');
  const own = await isOwn(ctx, row.personId);
  await authorize(ctx, {
    capability: own ? PAY_VIEW_OWN : PAY_MANAGE,
    subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    classes: ['protected'],
    ...(own ? { selfOnly: true } : {}),
  });
  const [taken] = await ctx.tx.select({ id: payOpposition.id }).from(payOpposition)
    .where(and(eq(payOpposition.organizationId, ctx.organization.id), eq(payOpposition.withdrawsId, row.id)))
    .limit(1);
  if (taken) throw refuseIn(G, 'domain_rule_violated', 'already_withdrawn');
  const receivedOn = LocalDate.parse(input.receivedOn);
  if (LocalDate.compare(receivedOn, row.receivedOn) < 0) throw refuseIn(G, 'invalid_input', 'before_opposition', ['receivedOn']);
  const [withdrawal] = await ctx.tx.insert(payOpposition).values({
    organizationId: ctx.organization.id,
    relationshipId: row.relationshipId,
    personId: row.personId,
    legalEntityId: row.legalEntityId,
    agreementId: row.agreementId,
    clauseVersionId: row.clauseVersionId,
    kind: 'withdrawal',
    receivedOn,
    channel: own ? 'huvela' : input.channel,
    note: input.note?.trim() || null,
    withdrawsId: row.id,
    recordedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'pay.opposition.withdrawn',
    subject: auditSubject(row, oppositionKind),
    changes: [{ table: payOpposition, id: withdrawal!.id, fields: [payOpposition.kind, payOpposition.receivedOn, payOpposition.withdrawsId] }],
  });
  return (await oppositionViews(ctx, { ids: [row.id], capability: own ? PAY_VIEW_OWN : PAY_VIEW, selfOnly: own }))[0]!;
});

// ---------------------------------------------------------------------------------------------
// Screens

const accessSubject = { person: payAuthorisation.personId, relationship: payAuthorisation.relationshipId, legalEntity: payAuthorisation.legalEntityId };

type ViewRow = Partial<AuthorisationRow> & {
  id: Id;
  relationshipId: Id;
  personId: Id;
  legalEntityId: Id;
  validFrom: LocalDate;
  version: number;
  payeeName?: string | null;
  payeeIdentifier?: string | null;
  payeeMasked?: string | null;
};

/** A row as a screen shows it, its state on `today`, the Payee by name and masked account only. */
function toView(row: ViewRow, today: LocalDate, hidden: readonly string[]): AuthorisationView {
  const payee = row.payeeName === null || (row.payeeName === undefined && row.payeeMasked === undefined && !hidden.includes('payeeName'))
    ? null
    : { name: row.payeeName ?? null, identifier: row.payeeIdentifier ?? null, masked: row.payeeMasked ?? null };
  return {
    id: row.id,
    relationshipId: row.relationshipId,
    personId: row.personId,
    legalEntityId: row.legalEntityId,
    basis: row.basis ?? null,
    state: row.state ? stateOn({ state: row.state, validFrom: row.validFrom, validUntil: row.validUntil ?? null, endedOn: row.endedOn ?? null }, today) : null,
    validFrom: row.validFrom,
    validUntil: row.validUntil ?? null,
    endedOn: row.endedOn ?? null,
    limitKind: row.limitKind ?? null,
    limitAmount: row.limitAmount ?? null,
    limitRate: row.limitRate ?? null,
    runKinds: row.runKinds ?? [],
    evidenceDocumentId: row.evidenceDocumentId ?? null,
    clauseVersionId: row.clauseVersionId ?? null,
    reference: row.reference ?? null,
    note: row.note ?? null,
    endReason: row.endReason ?? null,
    payee,
    version: row.version,
    hidden,
  };
}

/**
 * Authorisations through the access module, newest first: by ids, by Person, or every one the
 * viewer reaches. The Payee comes with its name and masked account; its details never leave.
 */
export async function authorisationViews(ctx: OperationContext, input: { ids?: readonly Id[]; personId?: Id; capability: PermissionCode; selfOnly: boolean; limit?: number }): Promise<AuthorisationView[]> {
  const rows = await readWithAccess<AuthorisationRow & { payeeName: string | null; payeeIdentifier: string | null; payeeMasked: string | null }>(ctx, {
    capability: input.capability,
    subjectKind: authorisationKind,
    subject: accessSubject,
    selfOnly: input.selfOnly,
    tables: [payAuthorisation, payPayee],
    fields: { payeeName: ['payroll_restricted'], payeeIdentifier: ['payroll_restricted'], payeeMasked: ['payroll_restricted'] },
    ...(input.personId ? { describe: { personId: input.personId } } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: payAuthorisation.id,
      relationshipId: payAuthorisation.relationshipId,
      personId: payAuthorisation.personId,
      legalEntityId: payAuthorisation.legalEntityId,
      basis: payAuthorisation.basis,
      state: payAuthorisation.state,
      limitKind: payAuthorisation.limitKind,
      limitAmount: payAuthorisation.limitAmount,
      limitRate: payAuthorisation.limitRate,
      reference: payAuthorisation.reference,
      note: payAuthorisation.note,
      endReason: payAuthorisation.endReason,
      validFrom: payAuthorisation.validFrom,
      validUntil: payAuthorisation.validUntil,
      endedOn: payAuthorisation.endedOn,
      evidenceDocumentId: payAuthorisation.evidenceDocumentId,
      agreementId: payAuthorisation.agreementId,
      clauseVersionId: payAuthorisation.clauseVersionId,
      runKinds: payAuthorisation.runKinds,
      version: payAuthorisation.version,
      payeeName: payPayee.name,
      payeeIdentifier: payPayee.identifier,
      payeeMasked: payPayee.masked,
      ...select,
    })
      .from(payAuthorisation)
      .leftJoin(payPayee, and(eq(payPayee.organizationId, payAuthorisation.organizationId), eq(payPayee.authorisationId, payAuthorisation.id)))
      .where(and(
        eq(payAuthorisation.organizationId, ctx.organization.id),
        ...(input.ids ? [inArray(payAuthorisation.id, [...input.ids])] : []),
        ...(input.personId ? [eq(payAuthorisation.personId, input.personId)] : []),
        where,
      ))
      .orderBy(desc(payAuthorisation.validFrom))
      .limit(input.limit ?? 500) as never,
  });
  const today = payToday(ctx);
  return rows.map(row => toView(row as ViewRow, today, row.accessHidden));
}

/** A row of a list page: the record with the everyday name of its Person. */
type Named<T> = T & { readonly personName: string | null };

async function named<T extends { readonly personId: Id }>(ctx: OperationContext, rows: readonly T[]): Promise<Named<T>[]> {
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(rows.map(row => row.personId))], purpose: 'everyday' });
  return rows.map(row => ({ ...row, personName: names.get(row.personId) ?? null }));
}

/**
 * The Deduction Authorisations page: every authorisation the viewer reaches with `payroll_restricted`
 * (the route's Permission). Reading them is reading pay facts too: without `huvela.pay.view` the
 * page lists nothing.
 */
export const authorisationList = defineQuery('pay.authorisationList', async (ctx, _input: Record<string, never>): Promise<readonly Named<AuthorisationView>[]> =>
  (ctx.can(PAY_VIEW) ? named(ctx, await authorisationViews(ctx, { capability: PAY_VIEW, selfOnly: false })) : []));

const oppositionSubject = { person: payOpposition.personId, relationship: payOpposition.relationshipId, legalEntity: payOpposition.legalEntityId };

type OppositionRow = typeof payOpposition.$inferSelect;

/** Opposition Records (not their withdrawal rows) through the access module, with the day each was withdrawn. */
export async function oppositionViews(ctx: OperationContext, input: { ids?: readonly Id[]; personId?: Id; capability: PermissionCode; selfOnly: boolean }): Promise<OppositionView[]> {
  const rows = await readWithAccess<OppositionRow>(ctx, {
    capability: input.capability,
    subjectKind: oppositionKind,
    subject: oppositionSubject,
    selfOnly: input.selfOnly,
    tables: [payOpposition],
    ...(input.personId ? { describe: { personId: input.personId } } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: payOpposition.id,
      relationshipId: payOpposition.relationshipId,
      personId: payOpposition.personId,
      legalEntityId: payOpposition.legalEntityId,
      agreementId: payOpposition.agreementId,
      clauseVersionId: payOpposition.clauseVersionId,
      kind: payOpposition.kind,
      receivedOn: payOpposition.receivedOn,
      channel: payOpposition.channel,
      note: payOpposition.note,
      evidenceDocumentId: payOpposition.evidenceDocumentId,
      withdrawsId: payOpposition.withdrawsId,
      ...select,
    })
      .from(payOpposition)
      .where(and(
        eq(payOpposition.organizationId, ctx.organization.id),
        ...(input.personId ? [eq(payOpposition.personId, input.personId)] : []),
        where,
      ))
      .orderBy(desc(payOpposition.createdAt)) as never,
  });
  const withdrawals = new Map(rows.filter(row => row.withdrawsId).map(row => [row.withdrawsId!, row.receivedOn ?? null]));
  return rows
    .filter(row => row.kind !== 'withdrawal' && row.withdrawsId === null && (!input.ids || input.ids.includes(row.id)))
    .flatMap((row) => {
      const { relationshipId, personId, legalEntityId, agreementId, clauseVersionId } = row;
      if (relationshipId === undefined || personId === undefined || legalEntityId === undefined || agreementId === undefined || clauseVersionId === undefined) return [];
      return [{
        id: row.id,
        relationshipId,
        personId,
        legalEntityId,
        agreementId,
        clauseVersionId,
        receivedOn: row.receivedOn ?? null,
        channel: row.channel ?? null,
        note: row.note ?? null,
        evidenceDocumentId: row.evidenceDocumentId ?? null,
        withdrawnOn: withdrawals.get(row.id) ?? null,
        hidden: row.accessHidden,
      }];
    });
}

/** The oppositions page: every Opposition Record the viewer reaches with `protected` (and `huvela.pay.view`, as above). */
export const oppositionList = defineQuery('pay.oppositionList', async (ctx, _input: Record<string, never>): Promise<readonly Named<OppositionView>[]> =>
  (ctx.can(PAY_VIEW) ? named(ctx, await oppositionViews(ctx, { capability: PAY_VIEW, selfOnly: false })) : []));

/** The authorisation rows of some ids, for the `recurring` group's command checks. */
export async function authorisationRows(ctx: CommandContext, ids: readonly Id[]): Promise<ReadonlyMap<Id, AuthorisationRow>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(payAuthorisation)
    .where(and(eq(payAuthorisation.organizationId, ctx.organization.id), inArray(payAuthorisation.id, [...ids])));
  return new Map(rows.map(row => [row.id, row]));
}
