/**
 * How the register opens, reconciles and generates Obligations (ADR 0053).
 *
 * - `reconcileFacts`: a producer reported facts (an admission, a contract change, a run, or one of
 *   them no longer holding). For each, the register matches a holding fact against the definitions
 *   of its Legal Entity on the fact date and reconciles with what it holds for that fact: opens what
 *   is missing, cancels what is no longer expected while open, flags for a decision what was already
 *   delivered, and moves the due date of an open one whose fact date moved. Idempotent: an outbox
 *   redelivery changes nothing.
 * - `generatePeriod`: the recurring obligations of a Legal Entity for a month (Due Work
 *   `obligations.generate`), opened once each.
 *
 * Opening computes the due date with the calendar kernel's `deadline` on the relationship's (or the
 * Legal Entity's) calendar and stores the explanation and the versions used, and takes the
 * deliverer from the definition or, for a filing, from the "who files" setting. Each opening and
 * closing records an audit event.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { DatasetPin } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import { calendarOfLegalEntity, calendarOfRelationship, deadline } from '../../../kernel/calendar';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { type DefinitionsOn, definitionsFor } from '../definitions/definitions';
import { type Definition, type PeriodOccurrence, anchorOf, answersEvent, calendarRule, fromPack, nominalDue, occurrencesFor } from '../definitions/domain/definitions';
import { filerOf } from '../definitions/filers';
import { cancelRequirement, openRequirement, refreshProducerNotice } from '../filings/requirements';
import type { SubjectEvent } from '../definitions/ports';
import { type Deliverer, type HeldObligation, reconcile } from './domain/obligation';
import { obligationKind, obligationPeriodKind } from './kinds';
import { type ProducerReport, type SubjectOccurrence, producerOf } from './producers';
import { type DueExplanation, obligationsCalendar, obligationsObligation } from './schema';

/** The producer that opens recurring obligations. */
export const PERIODS_PRODUCER = 'obligations.periods';

type ObligationRow = typeof obligationsObligation.$inferSelect;

/** One obligation to open: a definition and its occurrence. */
export interface Spec {
  readonly key: string;
  readonly factReference: string;
  readonly definition: Definition;
  /** The definitions were read past the pack's coverage. */
  readonly stale: boolean;
  readonly pin: DatasetPin | null;
  readonly legalEntityId: Id;
  readonly subjectKind: string;
  readonly subjectId: Id;
  readonly personId: Id | null;
  readonly relationshipId: Id | null;
  readonly factDate: LocalDate | null;
  readonly period: PeriodOccurrence | null;
  readonly params: Readonly<Record<string, string | number>>;
  readonly pinnedDue?: Due;
}

// ---------------------------------------------------------------------------------------------
// Due date

export interface Due {
  readonly dueOn: LocalDate;
  readonly explanation: DueExplanation;
  readonly versions: readonly DatasetPin[];
  readonly organizationDays: readonly string[];
}

/**
 * The calendar an occurrence counts on: the relationship's place of work, or the Legal Entity's
 * when there is no relationship or its employment context cannot be read on the anchor (a
 * relationship the people port does not know, or one not in force that day, as for a hire
 * cancelled before it started).
 */
async function calendarOf(ctx: OperationContext, relationshipId: Id | null, legalEntityId: Id, anchor: LocalDate) {
  if (relationshipId) {
    try {
      return await calendarOfRelationship(ctx, { relationshipId, date: anchor });
    }
    catch (error) {
      if (!(error instanceof HuvelaError && (error.code === 'not_found' || error.code === 'domain_rule_violated'))) throw error;
    }
  }
  return calendarOfLegalEntity(ctx, { legalEntityId });
}

/** The due date of an occurrence with its explanation, computed on the right calendar. */
export async function dueOf(ctx: OperationContext, spec: Pick<Spec, 'definition' | 'factDate' | 'period' | 'relationshipId' | 'legalEntityId' | 'stale' | 'pin'>): Promise<Due> {
  const anchor = anchorOf(spec.definition, { factDate: spec.factDate, period: spec.period }) ?? spec.factDate ?? spec.period?.end ?? null;
  const base = {
    legalReference: spec.definition.legalReference,
    researchReference: spec.definition.researchReference,
    unconfirmed: spec.definition.unconfirmed,
  };
  const pins = spec.pin ? [spec.pin] : [];
  if (!anchor) throw new TypeError(`Obligation ${spec.definition.code} has no date to count from`);
  const calendar = await calendarOf(ctx, spec.relationshipId, spec.legalEntityId, anchor);
  const result = await deadline(ctx, { calendar, rule: calendarRule(spec.definition.rule), anchor });
  if (result.status !== 'found') {
    return {
      dueOn: nominalDue(spec.definition.rule, anchor),
      explanation: { anchor, start: null, skipped: [], ...base, stale: true },
      versions: pins,
      organizationDays: [],
    };
  }
  return {
    dueOn: result.date,
    explanation: {
      anchor,
      start: result.explanation.start,
      skipped: result.explanation.skipped.map(day => ({ date: day.date, reason: day.reasons[0]?.kind ?? 'rest_day' })),
      ...base,
      stale: spec.stale,
    },
    versions: [...pins, ...result.versions],
    organizationDays: result.organizationDays,
  };
}

// ---------------------------------------------------------------------------------------------
// Opening and closing

/** The audit subject of an obligation, with its anchors. */
export function auditSubject(row: Pick<ObligationRow, 'id' | 'legalEntityId' | 'personId' | 'relationshipId'>) {
  return {
    kind: obligationKind,
    id: row.id,
    legalEntityId: row.legalEntityId,
    ...(row.personId ? { personId: row.personId } : {}),
    ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
  };
}

/** Who delivers: the definition's deliverer, or for a filing the "who files" setting of its family on the fact date. */
async function delivererOf(ctx: OperationContext, spec: Spec, due: LocalDate): Promise<Deliverer> {
  if (spec.definition.kind !== 'filing' || !spec.definition.filingFamily) return spec.definition.deliverer;
  const filer = await filerOf(ctx, { legalEntityId: spec.legalEntityId, filingFamily: spec.definition.filingFamily, eventType: spec.definition.eventType, date: spec.factDate ?? due });
  return filer === 'huvela' ? 'employer' : 'processor';
}

async function open(ctx: CommandContext, producer: string, spec: Spec): Promise<ObligationRow> {
  const due = spec.pinnedDue ?? await dueOf(ctx, spec);
  const deliverer = await delivererOf(ctx, spec, due.dueOn);
  const [row] = await ctx.tx.insert(obligationsObligation).values({
    organizationId: ctx.organization.id,
    definitionCode: spec.definition.code,
    definitionSource: spec.definition.source,
    kind: spec.definition.kind,
    family: spec.definition.family,
    counterparty: spec.definition.counterparty,
    eventType: spec.definition.eventType,
    filingFamily: spec.definition.filingFamily,
    producer,
    factReference: spec.factReference,
    occurrenceKey: spec.key,
    legalEntityId: spec.legalEntityId,
    subjectKind: spec.subjectKind,
    subjectId: spec.subjectId,
    personId: spec.personId,
    relationshipId: spec.relationshipId,
    factDate: spec.factDate,
    periodReference: spec.period?.reference ?? null,
    params: spec.params,
    dueOn: due.dueOn,
    dueExplanation: due.explanation,
    dueVersions: [...due.versions],
    dueOrganizationDays: [...due.organizationDays],
    leadDays: spec.definition.leadDays,
    completion: spec.definition.completion,
    waivable: spec.definition.waivable,
    deliverer,
  }).returning();
  const created = row!;
  await recordAuditEvent(ctx, {
    action: 'obligations.obligation.opened',
    subject: auditSubject(created),
    changes: [{ table: obligationsObligation, id: created.id, fields: [obligationsObligation.definitionCode, obligationsObligation.dueOn, obligationsObligation.deliverer, obligationsObligation.state] }],
  });
  if (spec.definition.kind === 'filing' && spec.definition.eventType && spec.definition.filingFamily) {
    await openRequirement(ctx, { obligation: created, eventType: spec.definition.eventType, eventFamily: spec.definition.filingFamily, factDate: spec.factDate ?? due.dueOn, filer: deliverer === 'employer' ? 'huvela' : 'processor', stale: spec.stale });
  }
  return created;
}

/** Cancels a live obligation whose trigger was reversed. */
export async function cancelOpen(ctx: CommandContext, row: ObligationRow, reason: string): Promise<void> {
  if (row.kind === 'filing') await cancelRequirement(ctx, row.id);
  await ctx.tx.update(obligationsObligation)
    .set({ state: 'cancelled', closedReason: reason, closedAt: ctx.clock.now(), version: row.version + 1, updatedAt: ctx.clock.now() })
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'obligations.obligation.cancelled',
    subject: auditSubject(row),
    reason,
    changes: [{ table: obligationsObligation, id: row.id, fields: [obligationsObligation.state, obligationsObligation.closedReason] }],
  });
}

/** Flags a delivered obligation no longer expected: a person decides (keep it, or record that it lapsed). */
async function flagForDecision(ctx: CommandContext, row: ObligationRow): Promise<void> {
  if (row.decisionNeeded) return;
  await ctx.tx.update(obligationsObligation)
    .set({ decisionNeeded: true, version: row.version + 1, updatedAt: ctx.clock.now() })
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'obligations.obligation.flagged',
    subject: auditSubject(row),
    reason: 'trigger_reversed_after_delivery',
    changes: [{ table: obligationsObligation, id: row.id, fields: [obligationsObligation.decisionNeeded] }],
  });
}

/** Moves the due date of an open obligation whose fact date moved (a corrected Movement). */
async function refresh(ctx: CommandContext, row: ObligationRow, spec: Spec): Promise<void> {
  if (row.state !== 'open' && row.state !== 'returned') return;
  if (row.factDate === spec.factDate) {
    if (spec.pinnedDue || spec.definition.eventType) await refreshProducerNotice(ctx, row);
    return;
  }
  const due = spec.pinnedDue ?? await dueOf(ctx, spec);
  await ctx.tx.update(obligationsObligation)
    .set({
      factDate: spec.factDate,
      params: spec.params,
      dueOn: due.dueOn,
      dueExplanation: due.explanation,
      dueVersions: [...due.versions],
      dueOrganizationDays: [...due.organizationDays],
      version: row.version + 1,
      updatedAt: ctx.clock.now(),
    })
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'obligations.obligation.rescheduled',
    subject: auditSubject(row),
    reason: 'fact_date_changed',
    changes: [{ table: obligationsObligation, id: row.id, fields: [obligationsObligation.factDate, obligationsObligation.dueOn] }],
  });
}

// ---------------------------------------------------------------------------------------------
// Reconciliation of the facts a producer reports

const factReferenceOf = (on: SubjectEvent, reference: string) => `${on}:${reference}`;

function specsOf(subjectKind: string, occurrence: SubjectOccurrence, on: DefinitionsOn): Spec[] {
  const factReference = factReferenceOf(occurrence.on, occurrence.reference);
  const filing = occurrence.filing;
  if (filing) {
    const definition = fromPack(filing.definition, 'huvela.pack.br.obligations');
    return [{ key: `${definition.code}:${factReference}`, factReference, definition, stale: false, pin: null,
      legalEntityId: occurrence.legalEntityId, subjectKind, subjectId: occurrence.subjectId, personId: occurrence.personId,
      relationshipId: occurrence.relationshipId, factDate: occurrence.factDate, period: null, params: occurrence.params ?? {},
      pinnedDue: { dueOn: filing.dueOn, versions: filing.versions, organizationDays: filing.organizationDays,
        explanation: { anchor: occurrence.factDate, start: null, skipped: [], legalReference: definition.legalReference, researchReference: definition.researchReference, unconfirmed: definition.unconfirmed, stale: false } },
    }];
  }
  return on.definitions
    .filter(definition => answersEvent(definition, { on: occurrence.on, kind: occurrence.relationshipKind, variant: occurrence.variant }))
    .map((definition): Spec => ({
      key: `${definition.code}:${factReference}`,
      factReference,
      definition,
      stale: on.stale,
      pin: definition.source === 'pack' ? on.pin : null,
      legalEntityId: occurrence.legalEntityId,
      subjectKind,
      subjectId: occurrence.subjectId,
      personId: occurrence.personId,
      relationshipId: occurrence.relationshipId,
      factDate: occurrence.factDate,
      period: null,
      params: { ...(occurrence.params ?? {}), event: occurrence.on },
    }));
}

/** What a reconciliation did. */
export interface ReconcileReport {
  readonly opened: number;
  readonly cancelled: number;
  readonly flagged: number;
}

/** Reconciles one fact: what it gives rise to now (nothing when it no longer holds) against what the register holds for it. */
async function reconcileFact(ctx: CommandContext, producer: { code: string; subjectKind: string }, factReference: string, specs: readonly Spec[]): Promise<ReconcileReport> {
  const held = await ctx.tx.select().from(obligationsObligation)
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.producer, producer.code), eq(obligationsObligation.factReference, factReference)));
  const plan = reconcile(specs, held.map((row): HeldObligation => ({ key: row.occurrenceKey, state: row.state })));
  const liveByKey = new Map(held.filter(row => row.state !== 'cancelled').map(row => [row.occurrenceKey, row]));
  for (const spec of plan.open) await open(ctx, producer.code, spec);
  for (const key of plan.cancel) {
    const row = liveByKey.get(key);
    if (row) await cancelOpen(ctx, row, 'trigger_reversed');
  }
  for (const key of plan.decide) {
    const row = liveByKey.get(key);
    if (row) await flagForDecision(ctx, row);
  }
  for (const spec of plan.keep) {
    const row = liveByKey.get(spec.key);
    if (row) await refresh(ctx, row, spec);
  }
  return { opened: plan.open.length, cancelled: plan.cancel.length, flagged: plan.decide.length };
}

/** The day a Legal Entity's register starts, or `null` while it has not started. */
export async function registerStart(ctx: OperationContext, legalEntityId: Id): Promise<LocalDate | null> {
  const [row] = await ctx.tx.select({ startedOn: obligationsCalendar.startedOn }).from(obligationsCalendar)
    .where(and(eq(obligationsCalendar.organizationId, ctx.organization.id), eq(obligationsCalendar.legalEntityId, legalEntityId)));
  return row?.startedOn ?? null;
}

/**
 * Reconciles the facts a producer reported, inside the caller's command (the outbox delivery of a
 * producer's trigger, a Journey Action, the demo); never called by a route. A holding fact of a
 * Legal Entity whose register has not started, or dated before it started, is left alone: the
 * history an Organization brings with it opens nothing.
 */
export async function reconcileFacts(ctx: CommandContext, input: { producer: string; reports: readonly ProducerReport[] }): Promise<ReconcileReport> {
  const producer = producerOf(input.producer);
  if (!producer) throw new TypeError(`No obligations producer ${input.producer} is registered`);
  const total = { opened: 0, cancelled: 0, flagged: 0 };
  for (const report of input.reports) {
    if (report.holds) {
      const start = await registerStart(ctx, report.occurrence.legalEntityId);
      if (start === null || LocalDate.compare(report.occurrence.factDate, start) < 0) continue;
    }
    const factReference = report.holds ? factReferenceOf(report.occurrence.on, report.occurrence.reference) : factReferenceOf(report.on, report.reference);
    const specs = report.holds
      ? specsOf(producer.subjectKind, report.occurrence, await definitionsFor(ctx, report.occurrence.legalEntityId, report.occurrence.factDate))
      : [];
    const done = await reconcileFact(ctx, producer, factReference, specs);
    total.opened += done.opened;
    total.cancelled += done.cancelled;
    total.flagged += done.flagged;
  }
  return total;
}

// ---------------------------------------------------------------------------------------------
// Recurring obligations

/** The obligations of a Legal Entity's recurring definitions whose period a month generates. */
export async function periodSpecs(ctx: OperationContext, legalEntityId: Id, month: LocalDate): Promise<Spec[]> {
  const on = await definitionsFor(ctx, legalEntityId, month);
  const specs: Spec[] = [];
  for (const definition of on.definitions) {
    for (const period of occurrencesFor(definition.trigger, month)) {
      const factReference = `period:${legalEntityId}:${period.reference}`;
      specs.push({
        key: `${definition.code}:${factReference}`,
        factReference,
        definition,
        stale: on.stale,
        pin: definition.source === 'pack' ? on.pin : null,
        legalEntityId,
        subjectKind: obligationPeriodKind,
        subjectId: legalEntityId,
        personId: null,
        relationshipId: null,
        factDate: null,
        period,
        params: { period: period.reference },
      });
    }
  }
  return specs;
}

/**
 * Opens the recurring obligations of a Legal Entity for the month of `month`, from the pack's and
 * the Organization's definitions, each once (an occurrence already held is left alone, whatever
 * its state).
 */
export async function generatePeriod(ctx: CommandContext, input: { legalEntityId: Id; month: LocalDate }): Promise<number> {
  const specs = await periodSpecs(ctx, input.legalEntityId, LocalDate.startOfMonth(input.month));
  if (specs.length === 0) return 0;
  const held = await ctx.tx.select({ key: obligationsObligation.occurrenceKey }).from(obligationsObligation)
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), inArray(obligationsObligation.occurrenceKey, specs.map(spec => spec.key))));
  const taken = new Set(held.map(row => row.key));
  let opened = 0;
  for (const spec of specs) {
    if (taken.has(spec.key)) continue;
    await open(ctx, PERIODS_PRODUCER, spec);
    opened += 1;
  }
  return opened;
}
