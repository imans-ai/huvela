/**
 * Operational Recurring Pay Elements (ADR 0051): the lines a `pay` command writes (union
 * contributions, alimony, loan instalments, fixed benefit contributions, advances to recover), each
 * with a decision reference instead of a Movement. Contractual earnings are the fact group
 * `pay.recurring` (`fact-group.ts`), changed only by Movements.
 *
 * - `startRecurring`, `changeRecurring`, `endRecurring`: authorised by the access module for the
 *   relationship (`huvela.pay.manage`) and audited. A Pay Element whose channel is `movement` is
 *   refused here. A deduction needs an active Deduction Authorisation of the same relationship on
 *   its first day, whose basis matches the line's origin (a court order's line, a court order's
 *   authorisation). A manual line needs a reason; a line that executes an approved enrolment, a
 *   confirmed clause, a recorded court order or a government instruction names that decision.
 * - Screens, through the access module: `recurringList` (the Recurring Pay Elements page,
 *   `huvela.pay.view`), `recurringOf` (the Person Record), `myRecurring` ("My pay", the self rule).
 */
import { type SQL, and, asc, eq, isNull } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { relationshipKind } from '../../people';
import { payToday } from '../base/kinds';
import { ensureSubject } from '../base/subjects';
import { authorisationRows } from '../authorisations/authorisations';
import { type Basis, stateOn } from '../authorisations/domain/basis';
import { type ElementKind, type PayElementView, elementsForPayroll } from '../elements';
import { COMMAND_ORIGINS, type CommandOrigin, type RecurringOrigin, type RecurringTerms, sameTerms, shapeTerms } from './domain/recurring';
import { notFoundIn, refuseIn, refuseIssues } from './errors';
import { recurringChanged } from './events';
import { PAY_MANAGE, PAY_VIEW, PAY_VIEW_OWN, recurringElementKind } from './kinds';
import { type ElementRecord, type TermsValue, rowOf, termsInForce, termsOf } from './lines';
import { payRecurringElement, payRecurringTerms } from './schema';
import { recurringTermsTimeline } from './timelines';

const G = 'recurring';

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** The basis an origin's deduction must rest on; `null`: any basis (a manual line). */
const ORIGIN_BASES: Readonly<Record<CommandOrigin, readonly Basis[] | null>> = {
  manual: ['law', 'individual_authorisation', 'proven_advance'],
  enrolment: ['plan_adhesion'],
  collective_clause: ['collective_clause'],
  court_order: ['court_order'],
  government_instruction: ['government_instruction'],
};

const auditSubject = (row: Pick<ElementRecord, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) =>
  ({ kind: recurringElementKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId });

async function findRecord(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ElementRecord> {
  const query = ctx.tx.select().from(payRecurringElement).where(and(eq(payRecurringElement.organizationId, ctx.organization.id), eq(payRecurringElement.id, id))).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFoundIn('pay_recurring_element');
  return row;
}

async function elementFor(ctx: OperationContext, legalEntityId: Id, elementId: Id, date: LocalDate): Promise<PayElementView> {
  const element = (await elementsForPayroll(ctx, { legalEntityId, elementIds: [elementId], date })).elements.get(elementId);
  if (!element) throw notFoundIn('pay_element');
  return element;
}

/** The checks of a command line's element, terms and authorisation on a date. */
async function checkLine(ctx: CommandContext, input: {
  element: PayElementView;
  origin: CommandOrigin;
  relationshipId: Id;
  authorisationId: Id | null;
  terms: unknown;
  date: LocalDate;
}): Promise<RecurringTerms> {
  const { element } = input;
  if (element.archived) throw refuseIn(G, 'domain_rule_violated', 'element_archived', ['elementId']);
  if (element.changeChannel === 'movement') throw refuseIn(G, 'domain_rule_violated', 'movement_channel', ['elementId']);
  if (element.recurrence === 'one_off') throw refuseIn(G, 'domain_rule_violated', 'not_recurring', ['elementId']);
  const shaped = shapeTerms({ proposed: input.terms, allowed: element.calculationKinds, prefix: ['terms'] });
  if (!shaped.terms) throw refuseIssues(G, shaped.issues);
  if (element.kind !== 'deduction') {
    if (input.authorisationId) throw refuseIn(G, 'invalid_input', 'authorisation_not_for_earning', ['authorisationId']);
    return shaped.terms;
  }
  if (!input.authorisationId) throw refuseIn(G, 'invalid_input', 'authorisation_required', ['authorisationId']);
  const authorisation = (await authorisationRows(ctx, [input.authorisationId])).get(input.authorisationId);
  if (!authorisation || authorisation.relationshipId !== input.relationshipId) throw refuseIn(G, 'invalid_input', 'authorisation_other', ['authorisationId']);
  if (authorisation.basis === 'plan_adhesion' && authorisation.reference?.startsWith('benefits.plan_adhesion:')) {
    throw refuseIn(G, 'domain_rule_violated', 'origin_basis_mismatch', ['origin'], { basis: authorisation.basis });
  }
  if (stateOn(authorisation, input.date) !== 'active') throw refuseIn(G, 'domain_rule_violated', 'authorisation_inactive', ['authorisationId'], { state: stateOn(authorisation, input.date) });
  const bases = ORIGIN_BASES[input.origin];
  if (bases && !bases.includes(authorisation.basis)) throw refuseIn(G, 'domain_rule_violated', 'origin_basis_mismatch', ['origin'], { basis: authorisation.basis });
  return shaped.terms;
}

export interface StartRecurringInput {
  readonly id?: Id | null;
  readonly relationshipId: Id;
  readonly elementId: Id;
  readonly origin: CommandOrigin;
  readonly terms: unknown;
  /** The first day it is paid or deducted. */
  readonly from: LocalDate;
  readonly authorisationId?: Id | null;
  /** The decision it executes: the court order's case number, the enrolment, the clause, the government report. */
  readonly decisionRef?: string | null;
  /** Why a manual line starts: required for a manual line. */
  readonly reason?: string | null;
}

/** Starts an operational Recurring Pay Element from a day. */
export const startRecurring = defineCommand('pay.startRecurring', async (ctx, input: StartRecurringInput): Promise<RecurringView> => {
  if (!(COMMAND_ORIGINS as readonly string[]).includes(input.origin)) throw refuseIn(G, 'invalid_input', 'origin', ['origin']);
  const from = LocalDate.parse(input.from);
  const subject = await ensureSubject(ctx, input.relationshipId, from);
  const decisionRef = input.decisionRef?.trim() || null;
  const reason = input.reason?.trim() || null;
  await authorize(ctx, {
    capability: PAY_MANAGE,
    subject: { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
    classes: decisionRef ? ['payroll_financial', 'payroll_restricted'] : ['payroll_financial'],
  });
  if (input.origin === 'manual' && !reason) throw refuseIn(G, 'invalid_input', 'reason_required', ['reason']);
  if (input.origin !== 'manual' && !decisionRef) throw refuseIn(G, 'invalid_input', 'decision_required', ['decisionRef']);
  const element = await elementFor(ctx, subject.legalEntityId, input.elementId, from);
  const terms = await checkLine(ctx, { element, origin: input.origin, relationshipId: subject.relationshipId, authorisationId: input.authorisationId ?? null, terms: input.terms, date: from });
  const [row] = await ctx.tx.insert(payRecurringElement).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    relationshipId: subject.relationshipId,
    personId: subject.personId,
    legalEntityId: subject.legalEntityId,
    elementId: element.id,
    channel: 'command',
    origin: input.origin,
    authorisationId: element.kind === 'deduction' ? input.authorisationId ?? null : null,
    decisionRef,
    recordedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'pay.recurring_element.started',
    subject: auditSubject(row!),
    ...(reason ? { reason } : {}),
    changes: [{ table: payRecurringElement, id: row!.id, fields: [payRecurringElement.elementId, payRecurringElement.origin, payRecurringElement.authorisationId, payRecurringElement.decisionRef] }],
  });
  await recurringTermsTimeline.change(ctx, { subjectId: row!.id, from, value: rowOf(terms, true), ...(reason ? { reason } : {}) });
  await publish(ctx, recurringChanged, {
    subject: { kind: relationshipKind, id: subject.relationshipId },
    data: { recurringId: row!.id, relationshipId: subject.relationshipId, elementId: element.id, effectiveDate: from, change: 'started', movementId: null },
  });
  return viewAfterWrite(ctx, row!.id);
});

/** The command line of an id with its authorisation checked for a write; a contractual element is refused. */
async function commandLine(ctx: CommandContext, recurringId: Id): Promise<ElementRecord> {
  const row = await findRecord(ctx, recurringId, { lock: true });
  ctx.expectVersion(row.version);
  await authorize(ctx, {
    capability: PAY_MANAGE,
    subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    classes: ['payroll_financial'],
  });
  if (row.channel === 'movement') throw refuseIn(G, 'domain_rule_violated', 'movement_channel', ['recurringId']);
  return row;
}

/** The terms in force on a day, which must be active. */
async function activeOn(ctx: OperationContext, row: ElementRecord, date: LocalDate): Promise<TermsValue> {
  const reading = (await termsInForce(ctx, [row.id], date)).get(row.id);
  if (!reading || reading.state !== 'known' || !reading.value.active) throw refuseIn(G, 'domain_rule_violated', 'not_in_force', ['from']);
  return reading.value;
}

async function bump(ctx: CommandContext, row: ElementRecord): Promise<void> {
  await ctx.tx.update(payRecurringElement).set({ version: row.version + 1 }).where(and(eq(payRecurringElement.organizationId, ctx.organization.id), eq(payRecurringElement.id, row.id)));
}

/** Changes an operational line's terms from a day (send its version). */
export const changeRecurring = defineCommand('pay.changeRecurring', async (ctx, input: { recurringId: Id; terms: unknown; from: LocalDate; reason?: string | null }): Promise<RecurringView> => {
  const row = await commandLine(ctx, input.recurringId);
  const from = LocalDate.parse(input.from);
  const current = await activeOn(ctx, row, from);
  const element = await elementFor(ctx, row.legalEntityId, row.elementId, from);
  const terms = await checkLine(ctx, { element: { ...element, archived: false }, origin: row.origin as CommandOrigin, relationshipId: row.relationshipId, authorisationId: row.authorisationId, terms: input.terms, date: from });
  if (sameTerms(termsOf(current), terms)) throw refuseIn(G, 'domain_rule_violated', 'nothing_changes', ['terms']);
  const reason = input.reason?.trim() || null;
  await recurringTermsTimeline.change(ctx, { subjectId: row.id, from, value: rowOf(terms, true), ...(reason ? { reason } : {}) });
  await bump(ctx, row);
  await publish(ctx, recurringChanged, {
    subject: { kind: relationshipKind, id: row.relationshipId },
    data: { recurringId: row.id, relationshipId: row.relationshipId, elementId: row.elementId, effectiveDate: from, change: 'changed', movementId: null },
  });
  return viewAfterWrite(ctx, row.id);
});

/** Ends an operational line from a day, the first day it is no longer paid or deducted (send its version). */
export const endRecurring = defineCommand('pay.endRecurring', async (ctx, input: { recurringId: Id; from: LocalDate; reason: string }): Promise<RecurringView> => {
  const row = await commandLine(ctx, input.recurringId);
  const reason = input.reason?.trim();
  if (!reason) throw refuseIn(G, 'invalid_input', 'reason_required', ['reason']);
  const from = LocalDate.parse(input.from);
  const current = await activeOn(ctx, row, from);
  await recurringTermsTimeline.change(ctx, { subjectId: row.id, from, value: rowOf(termsOf(current), false), reason });
  await bump(ctx, row);
  await publish(ctx, recurringChanged, {
    subject: { kind: relationshipKind, id: row.relationshipId },
    data: { recurringId: row.id, relationshipId: row.relationshipId, elementId: row.elementId, effectiveDate: from, change: 'ended', movementId: null },
  });
  return viewAfterWrite(ctx, row.id);
});

// ---------------------------------------------------------------------------------------------
// Screens

/** One Recurring Pay Element as a screen shows it: the terms in force today, or the last ones. */
export interface RecurringView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly legalEntityId: Id;
  readonly elementId: Id;
  readonly elementCode: string;
  /** The element's names by data locale (a starter element may have none and a copy key instead). */
  readonly elementNames: Readonly<Record<string, string>>;
  readonly elementLabelKey: string | null;
  readonly elementKind: ElementKind | null;
  readonly channel: 'movement' | 'command';
  readonly origin: RecurringOrigin;
  readonly authorisationId: Id | null;
  readonly decisionRef: string | null;
  /** The terms of the row shown; `null` when the viewer's rule does not cover them. */
  readonly terms: RecurringTerms | null;
  /** `active` today, `scheduled` (starts later), `ended`. */
  readonly status: 'active' | 'scheduled' | 'ended';
  readonly from: LocalDate | null;
  /** The last day of the row shown, inclusive; `null` while open. */
  readonly to: LocalDate | null;
  readonly version: number;
  readonly hidden: readonly string[];
}

type ScreenRow = ElementRecord & Partial<TermsValue> & { validFrom: LocalDate | null; validTo: LocalDate | null };

const accessSubject = { person: payRecurringElement.personId, relationship: payRecurringElement.relationshipId, legalEntity: payRecurringElement.legalEntityId };

/**
 * Lines through the access module with the terms row in force today (or, for one that has not
 * started, its first row; for one that ended, its ending row), newest first.
 */
async function readLines(ctx: OperationContext, request: { capability: PermissionCode; selfOnly: boolean; where?: SQL; personId?: Id; describe?: { personId: Id } }): Promise<RecurringView[]> {
  const today = payToday(ctx);
  const rows = await readWithAccess<ScreenRow>(ctx, {
    capability: request.capability,
    subjectKind: recurringElementKind,
    subject: accessSubject,
    selfOnly: request.selfOnly,
    tables: [payRecurringElement, payRecurringTerms],
    ...(request.describe ? { describe: request.describe } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: payRecurringElement.id,
      relationshipId: payRecurringElement.relationshipId,
      personId: payRecurringElement.personId,
      legalEntityId: payRecurringElement.legalEntityId,
      elementId: payRecurringElement.elementId,
      channel: payRecurringElement.channel,
      origin: payRecurringElement.origin,
      authorisationId: payRecurringElement.authorisationId,
      decisionRef: payRecurringElement.decisionRef,
      version: payRecurringElement.version,
      active: payRecurringTerms.active,
      calculation: payRecurringTerms.calculation,
      amount: payRecurringTerms.amount,
      rate: payRecurringTerms.rate,
      quantity: payRecurringTerms.quantity,
      unitValue: payRecurringTerms.unitValue,
      parameter: payRecurringTerms.parameter,
      validFrom: payRecurringTerms.validFrom,
      validTo: payRecurringTerms.validTo,
      ...select,
    })
      .from(payRecurringElement)
      .innerJoin(payRecurringTerms, and(eq(payRecurringTerms.organizationId, payRecurringElement.organizationId), eq(payRecurringTerms.subjectId, payRecurringElement.id), isNull(payRecurringTerms.supersededAt)))
      .where(and(
        eq(payRecurringElement.organizationId, ctx.organization.id),
        ...(request.personId ? [eq(payRecurringElement.personId, request.personId)] : []),
        ...(request.where ? [request.where] : []),
        where,
      ))
      .orderBy(asc(payRecurringElement.id), asc(payRecurringTerms.validFrom)) as never,
  });
  // Per element: the row in force today, else the first one ahead, else the last one.
  type ReadRow = typeof rows[number];
  const byElement = new Map<Id, ReadRow>();
  const chosen = (current: ReadRow | undefined, next: ReadRow): boolean => {
    if (!current || !current.validFrom || !next.validFrom) return !current;
    const inForce = (row: ReadRow) => row.validFrom != null && LocalDate.compare(row.validFrom, today) <= 0 && (row.validTo === null || (row.validTo !== undefined && LocalDate.compare(row.validTo, today) > 0));
    if (inForce(current)) return false;
    if (inForce(next)) return true;
    const currentAhead = LocalDate.compare(current.validFrom, today) > 0;
    const nextAhead = LocalDate.compare(next.validFrom, today) > 0;
    if (currentAhead) return false;
    return !nextAhead && LocalDate.compare(next.validFrom, current.validFrom) > 0;
  };
  for (const row of rows) if (chosen(byElement.get(row.id), row)) byElement.set(row.id, row);
  const picked = [...byElement.values()].flatMap((row) => {
    const { relationshipId, personId, legalEntityId, elementId, channel, origin, authorisationId, validFrom, validTo, version } = row;
    if (relationshipId === undefined || personId === undefined || legalEntityId === undefined || elementId === undefined
      || channel === undefined || origin === undefined || authorisationId === undefined || validFrom === undefined || validTo === undefined || version === undefined) return [];
    return [{ ...row, relationshipId, personId, legalEntityId, elementId, channel, origin, authorisationId, validFrom, validTo, version }];
  });
  const elements = new Map<Id, PayElementView>();
  for (const legalEntityId of new Set(picked.map(row => row.legalEntityId))) {
    const found = await elementsForPayroll(ctx, { legalEntityId, elementIds: [...new Set(picked.filter(row => row.legalEntityId === legalEntityId).map(row => row.elementId))], date: today });
    for (const [id, view] of found.elements) elements.set(id, view);
  }
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(picked.map(row => row.personId))], purpose: 'everyday' });
  return picked.map((row) => {
    const element = elements.get(row.elementId);
    const termsKnown = row.calculation !== undefined;
    const started = row.validFrom !== null && LocalDate.compare(row.validFrom, today) <= 0;
    const status: RecurringView['status'] = row.active === false ? 'ended' : started ? 'active' : 'scheduled';
    return {
      id: row.id,
      relationshipId: row.relationshipId,
      personId: row.personId,
      personName: names.get(row.personId) ?? null,
      legalEntityId: row.legalEntityId,
      elementId: row.elementId,
      elementCode: element?.code ?? '',
      elementNames: element?.names ?? {},
      elementLabelKey: element?.labelKey ?? null,
      elementKind: element?.kind ?? null,
      channel: row.channel,
      origin: row.origin,
      authorisationId: row.authorisationId,
      decisionRef: row.decisionRef ?? null,
      terms: termsKnown ? termsOf(row as Pick<TermsValue, 'calculation' | 'amount' | 'rate' | 'quantity' | 'unitValue' | 'parameter'>) : null,
      status,
      from: row.validFrom,
      to: row.validTo ? LocalDate.addDays(row.validTo, -1) : null,
      version: row.version,
      hidden: row.accessHidden,
    };
  });
}

async function viewAfterWrite(ctx: OperationContext, id: Id): Promise<RecurringView> {
  const [view] = await readLines(ctx, { capability: PAY_VIEW, selfOnly: false, where: eq(payRecurringElement.id, id) });
  if (view) return view;
  // The writer may hold the manage code without the view: answer what was written.
  const row = await findRecord(ctx, id);
  return {
    id: row.id, relationshipId: row.relationshipId, personId: row.personId, personName: null, legalEntityId: row.legalEntityId, elementId: row.elementId,
    elementCode: '', elementNames: {}, elementLabelKey: null, elementKind: null, channel: row.channel, origin: row.origin, authorisationId: row.authorisationId,
    decisionRef: null, terms: null, status: 'active', from: null, to: null, version: row.version, hidden: [],
  };
}

export interface RecurringListInput {
  readonly legalEntityId?: Id | null;
  readonly elementId?: Id | null;
  /** `active` (default: in force or scheduled), `ended`, or every line. */
  readonly status?: 'active' | 'ended' | 'all' | null;
}

/** The Recurring Pay Elements page: every line the viewer reaches. */
export const recurringList = defineQuery('pay.recurringList', async (ctx, input: RecurringListInput): Promise<readonly RecurringView[]> => {
  const where = and(
    ...(input.legalEntityId ? [eq(payRecurringElement.legalEntityId, input.legalEntityId)] : []),
    ...(input.elementId ? [eq(payRecurringElement.elementId, input.elementId)] : []),
  );
  const views = await readLines(ctx, { capability: PAY_VIEW, selfOnly: false, ...(where ? { where } : {}) });
  const status = input.status ?? 'active';
  return views
    .filter(view => status === 'all' || (status === 'ended' ? view.status === 'ended' : view.status !== 'ended'))
    .sort((a, b) => (a.personName ?? '').localeCompare(b.personName ?? '') || a.elementCode.localeCompare(b.elementCode));
});

/** The recurring lines of one Person, for the Person Record's Pay tab. */
export async function recurringOf(ctx: OperationContext, personId: Id): Promise<RecurringView[]> {
  return readLines(ctx, { capability: PAY_VIEW, selfOnly: false, personId, describe: { personId } });
}

/** The signed-in person's own lines, under the self rule; the decision reference of a court order stays theirs. */
export async function myRecurring(ctx: OperationContext): Promise<RecurringView[] | null> {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return null;
  return readLines(ctx, { capability: PAY_VIEW_OWN, selfOnly: true, personId, describe: { personId } });
}
