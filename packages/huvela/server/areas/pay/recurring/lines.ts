/**
 * The Recurring Pay Elements of relationships over a window, as payroll and compensation read them
 * (stable, no access projection: the caller decides access for its own subject).
 *
 * Each line comes with its dated segments inside the window: the terms in force, valued with the
 * closed Calculation Kinds on the base pay or the Rule Parameter of each segment (a `rate_of_base`
 * line is split where base pay changes), and a deduction cut to the days its Deduction
 * Authorisation covers: a line whose authorisation is missing, revoked, opposed or expired has no
 * segment on those days and says why (`stopped`). The Timeline readings a Period Lock pins come
 * with it.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { resolveRuleParameter } from '../../../kernel/rules';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import type { TimelineEntry, TimelineReading } from '../../../kernel/timeline';
import { basePaySegments } from '../base/reads';
import { payeeMissing } from '../authorisations/authorisations';
import { BASIS_RULES, type Basis } from '../authorisations/domain/basis';
import { payAuthorisation } from '../authorisations/schema';
import { type CalculationKind, type ChangeChannel, type ElementKind, elementsForPayroll } from '../elements';
import { type RecurringOrigin, type RecurringTerms, type Valuation, valueTerms } from './domain/recurring';
import { payRecurringElement, type payRecurringTerms } from './schema';
import { recurringTermsTimeline } from './timelines';

export type ElementRecord = typeof payRecurringElement.$inferSelect;
export type TermsValue = Omit<typeof payRecurringTerms.$inferSelect, 'id' | 'organizationId' | 'createdAt' | 'subjectId' | 'validFrom' | 'validTo' | 'recordedAt' | 'recordedBy' | 'kind' | 'reason' | 'supersededAt' | 'supersededBy' | 'movementId' | 'importRunId'>;

/** The stored terms of a row. */
export function termsOf(row: Pick<TermsValue, 'calculation' | 'amount' | 'rate' | 'quantity' | 'unitValue' | 'parameter'>): RecurringTerms {
  switch (row.calculation) {
    case 'fixed_amount': return { kind: 'fixed_amount', amount: row.amount ?? '0' };
    case 'rate_of_base': return { kind: 'rate_of_base', rate: row.rate ?? '0' };
    case 'quantity_times_unit': return { kind: 'quantity_times_unit', quantity: row.quantity ?? '0', unitValue: row.unitValue ?? '0' };
    default: return { kind: 'table_lookup', parameter: row.parameter ?? '' };
  }
}

/** The row values of terms. */
export function rowOf(terms: RecurringTerms, active: boolean): TermsValue {
  return {
    active,
    calculation: terms.kind,
    amount: terms.kind === 'fixed_amount' ? terms.amount : null,
    rate: terms.kind === 'rate_of_base' ? terms.rate : null,
    quantity: terms.kind === 'quantity_times_unit' ? terms.quantity : null,
    unitValue: terms.kind === 'quantity_times_unit' ? terms.unitValue : null,
    parameter: terms.kind === 'table_lookup' ? terms.parameter : null,
  };
}

/** One dated segment of a line inside the window, both days included. */
export interface RecurringSegment {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly terms: RecurringTerms;
  readonly valuation: Valuation;
  readonly rowId: Id;
  readonly movementId: Id | null;
  readonly days: number;
}

export interface RecurringLine {
  readonly recurringId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly elementId: Id;
  readonly elementCode: string;
  readonly elementKind: ElementKind;
  readonly fixedPay: boolean;
  readonly channel: ChangeChannel;
  readonly origin: RecurringOrigin;
  readonly authorisationId: Id | null;
  /** Why a deduction is not made on some days of the window, or `null`. */
  readonly stopped: 'authorisation_missing' | 'authorisation_inactive' | 'payee_missing' | null;
  readonly segments: readonly RecurringSegment[];
  /** The terms row in force on each segment's first day, for a Period Lock. */
  readonly readings: readonly TimelineReading<unknown>[];
}

/** The days `[from, to]` cut to `[start, endExclusive)`, or `null` when they do not meet. */
function cut(from: LocalDate, to: LocalDate, start: LocalDate, endExclusive: LocalDate | null): { from: LocalDate; to: LocalDate } | null {
  const first = LocalDate.max(from, start);
  const last = endExclusive === null ? to : LocalDate.min(to, LocalDate.addDays(endExclusive, -1));
  return LocalDate.compare(first, last) <= 0 ? { from: first, to: last } : null;
}

/** The value a table lookup's Rule Parameter resolves to for the relationship on a date, with its pin. */
async function parameterValue(ctx: OperationContext, key: string, relationshipId: Id, date: LocalDate): Promise<{ value: string; pin: string } | null> {
  try {
    const resolution = await resolveRuleParameter(ctx, { parameter: key, relationshipId, date });
    if (resolution.status !== 'resolved' || resolution.value === null) return null;
    const value = resolution.value;
    const amount = typeof value === 'object' && 'amount' in value ? value.amount : typeof value === 'string' || typeof value === 'number' ? String(value) : null;
    return amount === null ? null : { value: amount, pin: `${key}@${resolution.pack.code}:${resolution.pack.release}:${date}` };
  }
  catch {
    return null;
  }
}

/** The element records of relationships, by relationship. */
export async function elementRecords(ctx: OperationContext, relationshipIds: readonly Id[], channel?: ChangeChannel): Promise<ReadonlyMap<Id, readonly ElementRecord[]>> {
  if (relationshipIds.length === 0) return new Map();
  const rows = await ctx.tx.select().from(payRecurringElement)
    .where(and(
      eq(payRecurringElement.organizationId, ctx.organization.id),
      inArray(payRecurringElement.relationshipId, [...new Set(relationshipIds)]),
      ...(channel ? [eq(payRecurringElement.channel, channel)] : []),
    ));
  const out = new Map<Id, ElementRecord[]>();
  for (const row of rows) out.set(row.relationshipId, [...(out.get(row.relationshipId) ?? []), row]);
  return out;
}

/** The believed history of an element's terms. */
export async function historyOf(ctx: OperationContext, recurringId: Id, asKnownAt?: Instant): Promise<readonly TimelineEntry<TermsValue>[]> {
  const history = await recurringTermsTimeline.history(ctx, { subjectId: recurringId, ...(asKnownAt ? { asKnownAt } : {}) });
  return history.rows as readonly TimelineEntry<TermsValue>[];
}

/** The Recurring Pay Elements of many relationships over a window (both days included), by relationship. */
export async function linesOf(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, readonly RecurringLine[]>> {
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const records = await elementRecords(ctx, input.relationshipIds);
  const all = [...records.values()].flat();
  const out = new Map<Id, RecurringLine[]>(input.relationshipIds.map(id => [id, []]));
  if (all.length === 0) return out;

  const byEntity = new Map<Id, Set<Id>>();
  for (const record of all) byEntity.set(record.legalEntityId, (byEntity.get(record.legalEntityId) ?? new Set()).add(record.elementId));
  const elements = new Map<Id, { code: string; kind: ElementKind; fixedPay: boolean; calculationKinds: readonly CalculationKind[] }>();
  const currencies = new Map<Id, string>();
  for (const [legalEntityId, ids] of byEntity) {
    currencies.set(legalEntityId, (await getLegalEntity(ctx, { id: legalEntityId })).currency);
    const found = await elementsForPayroll(ctx, { legalEntityId, elementIds: [...ids], date: to });
    for (const [id, view] of found.elements) elements.set(id, { code: view.code, kind: view.kind, fixedPay: view.fixedPay, calculationKinds: view.calculationKinds });
  }
  const authorisationIds = [...new Set(all.flatMap(record => (record.authorisationId ? [record.authorisationId] : [])))];
  const authorisationRows = authorisationIds.length === 0
    ? []
    : await ctx.tx.select().from(payAuthorisation).where(and(eq(payAuthorisation.organizationId, ctx.organization.id), inArray(payAuthorisation.id, authorisationIds)));
  const authorisationsById = new Map(authorisationRows.map(row => [row.id, row]));
  const noPayee = await payeeMissing(ctx, authorisationIds);
  const bases = await basePaySegments(ctx, { relationshipIds: [...new Set(all.map(record => record.relationshipId))], from, to, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });

  for (const record of all) {
    const element = elements.get(record.elementId);
    if (!element) continue;
    const history = await historyOf(ctx, record.id, input.asKnownAt);
    const currency = currencies.get(record.legalEntityId) ?? 'XXX';
    const authorisation = record.authorisationId ? authorisationsById.get(record.authorisationId) ?? null : null;
    const deduction = element.kind === 'deduction';
    let stopped: RecurringLine['stopped'] = null;
    if (deduction && !authorisation) stopped = 'authorisation_missing';
    else if (deduction && authorisation && BASIS_RULES[authorisation.basis as Basis].payee && noPayee.has(authorisation.id)) stopped = 'payee_missing';
    const coverEnd = authorisation
      ? [authorisation.validUntil, authorisation.state !== 'active' ? authorisation.endedOn : null].filter((day): day is LocalDate => day !== null).sort(LocalDate.compare)[0] ?? null
      : null;
    const segments: RecurringSegment[] = [];
    const readings: TimelineReading<unknown>[] = [];
    for (const entry of history) {
      if (!entry.value.active) continue;
      let span = cut(from, to, entry.from, entry.to);
      if (!span) continue;
      if (deduction) {
        if (!authorisation || stopped === 'payee_missing') continue;
        const covered = cut(span.from, span.to, authorisation.validFrom, coverEnd);
        if (!covered || LocalDate.compare(covered.from, span.from) !== 0 || LocalDate.compare(covered.to, span.to) !== 0) stopped = 'authorisation_inactive';
        if (!covered) continue;
        span = covered;
      }
      const terms = termsOf(entry.value);
      readings.push(await recurringTermsTimeline.at(ctx, { subjectId: record.id, date: span.from, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) }));
      type Base = NonNullable<ReturnType<typeof bases.get>>[number];
      const pieces: { from: LocalDate; to: LocalDate; base: Base | null }[] = terms.kind === 'rate_of_base'
        ? (bases.get(record.relationshipId) ?? []).flatMap((base) => {
            const piece = cut(span.from, span.to, base.from, LocalDate.addDays(base.to, 1));
            return piece ? [{ ...piece, base }] : [];
          })
        : [{ ...span, base: null }];
      if (terms.kind === 'rate_of_base' && pieces.length === 0) pieces.push({ ...span, base: null });
      for (const piece of pieces) {
        const valuation = valueTerms(terms, element.calculationKinds, {
          currency,
          basePay: piece.base ? { amount: piece.base.amount, payUnit: piece.base.payUnit, rowId: piece.base.rowId } : null,
          parameter: terms.kind === 'table_lookup' ? await parameterValue(ctx, terms.parameter, record.relationshipId, piece.from) : null,
        });
        segments.push({
          from: piece.from,
          to: piece.to,
          terms,
          valuation,
          rowId: entry.id,
          movementId: entry.origin?.movementId ?? null,
          days: LocalDate.daysBetween(piece.from, piece.to) + 1,
        });
      }
    }
    if (segments.length === 0 && stopped === null) continue;
    out.get(record.relationshipId)?.push({
      recurringId: record.id,
      relationshipId: record.relationshipId,
      personId: record.personId,
      legalEntityId: record.legalEntityId,
      elementId: record.elementId,
      elementCode: element.code,
      elementKind: element.kind,
      fixedPay: element.fixedPay,
      channel: record.channel,
      origin: record.origin,
      authorisationId: record.authorisationId,
      stopped,
      segments,
      readings,
    });
  }
  return out;
}

/** The terms in force of some elements on a date (not superseded), by element: what a command changes. */
export async function termsInForce(ctx: OperationContext, recurringIds: readonly Id[], date: LocalDate): Promise<ReadonlyMap<Id, TimelineReading<TermsValue>>> {
  if (recurringIds.length === 0) return new Map();
  return recurringTermsTimeline.atMany(ctx, { subjectIds: recurringIds, date }) as Promise<ReadonlyMap<Id, TimelineReading<TermsValue>>>;
}
