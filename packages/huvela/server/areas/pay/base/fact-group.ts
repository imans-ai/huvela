/**
 * The fact group `base_pay` (ADR 0051), registered with the `people` area's fact-group registry
 * from the group's composition file, so that a hire of a relationship on payroll requires it and
 * `pay_change`, `contract_change` and `job_change` may carry it.
 *
 * - `validate`: the Pay Unit among those the pack allows, the amount present unless the unit is
 *   `variable_only` and in the Legal Entity's currency, a description for `per_unit` and
 *   `variable_only`, the Pay Schedule of the same Legal Entity and in use (the Legal Entity's
 *   default when none is named), a decrease only under a Movement reason of class `demotion`,
 *   `collective_adjustment` or `adjustment`, and the floor comparison (`floor-check.ts`): an amount
 *   below the floor that resolved is refused, the other answers never block.
 * - `apply`: writes the row from the effective date with its origin (a Movement, or the Import Run
 *   of an Opening State), through the Timeline (a retroactive row raises Period Impacts itself),
 *   keeps the area's subject row and publishes `pay.basePay.changed.v1` with references only.
 *   `correct` replaces what was recorded from a date (a Correction Movement); `cancel` withdraws a
 *   change that has not taken effect.
 * - `read`: the readings of many relationships on a date. `preview`: before and after for the
 *   Movement form.
 *
 * The group's types are written here structurally: an area reaches another only through its entry
 * point, and the registry's types are the `people` area's ports. Composition checks the fit.
 */
import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { type CurrencyCode, Money } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import type { Origin, TimelineEntry, TimelineReading } from '../../../kernel/timeline';
import { relationshipKind } from '../../people';
import { type BasePayIssue, DECREASE_REASON_CLASSES, type PayUnit, type ShapedBasePay, isDecrease, shapeBasePay } from './domain/base-pay';
import { type FloorStatus, floorBlocks } from './domain/floor';
import { basePayChanged } from './events';
import { floorOf } from './floor-check';
import { checkScheduleFor, defaultScheduleOf } from './schedules';
import { paySchedule } from './schema';
import { statutoryFor } from './statutory';
import { ensureSubject, subjectsOf } from './subjects';
import { basePayTimeline } from './timelines';

export const BASE_PAY_GROUP = 'base_pay';

/** Base pay as a Movement carries it and as it is read. Amounts are exact decimal texts. */
export interface BasePayFact {
  /** `null` if and only if the unit is `variable_only`. */
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit;
  readonly unitDescription: string | null;
  /** `null` only inside a Movement validated before the Legal Entity had a schedule: apply resolves the default. */
  readonly payScheduleId: Id | null;
  readonly packData: Readonly<Record<string, unknown>>;
  /**
   * The floor comparison made at validation, kept with the Movement as the evidence of what was
   * checked. Absent in a reading: the floor is compared when a value is proposed or on demand
   * (`floorStatus`), never stored with the row.
   */
  readonly floor?: FloorStatus;
}

/** What the registry tells the group about the relationship (a structural subset of the people area's context). */
export interface BasePayContext {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly country: string;
  readonly effectiveDate: LocalDate;
  /** The Movement's reason (a decrease needs a class that allows it); `null` for an import or a Movement with none. */
  readonly reason?: { readonly reasonClass: string | null } | null;
  readonly earlier?: Readonly<Record<string, unknown>>;
}

/** The registry's issue shape. */
type FactIssue = BasePayIssue;

type Row = { readonly baseAmount: string | null; readonly baseCurrency: CurrencyCode | null; readonly payUnit: PayUnit; readonly unitDescription: string | null; readonly packData: Readonly<Record<string, unknown>>; readonly payScheduleId: Id };

/** The stored amount (four decimals) with the currency's own places: `3500.0000` BRL reads `3500.00`. */
const amountOf = (row: Row): string | null =>
  row.baseAmount === null || row.baseCurrency === null ? row.baseAmount : Money.parse(row.baseAmount, row.baseCurrency).toDecimalString();

const factOf = (row: Row): BasePayFact => ({
  amount: amountOf(row),
  currency: row.baseCurrency,
  payUnit: row.payUnit,
  unitDescription: row.unitDescription,
  payScheduleId: row.payScheduleId,
  packData: row.packData,
});

/** A Timeline reading of the row, as a reading of the fact. */
export function readingOf(reading: TimelineReading<Row>): TimelineReading<BasePayFact> {
  return reading.state === 'known' ? { ...reading, value: factOf(reading.value) } : reading;
}

/** An entry of the row's history, as an entry of the fact. */
export function entryOf(entry: TimelineEntry<Row>): TimelineEntry<BasePayFact> {
  return { ...entry, value: factOf(entry.value) };
}

const shaped = (fact: BasePayFact | null): ShapedBasePay | null => (fact ? { ...fact } : null);

/** Validates and shapes a proposed value (the Movement's, an import row's) for a relationship on a date. */
export async function validateBasePay(ctx: OperationContext, input: { before: BasePayFact | null; proposed: unknown; context: BasePayContext }): Promise<{ value: BasePayFact; issues: FactIssue[] }> {
  const { context } = input;
  const entity = await getLegalEntity(ctx, { id: context.legalEntityId });
  const { port } = statutoryFor(context.country, context.effectiveDate);
  const { value, issues } = shapeBasePay({ proposed: input.proposed, currency: entity.currency, allowedUnits: port.allowedUnits(context.effectiveDate), before: shaped(input.before) });
  let payScheduleId = value.payScheduleId as Id | null;
  if (payScheduleId && !Id.schema.safeParse(payScheduleId).success) {
    issues.push({ field: ['payScheduleId'], labelKey: 'huvela.pay.base.errors.pay_schedule_unknown' });
    payScheduleId = null;
  }
  else if (payScheduleId) {
    const check = await checkScheduleFor(ctx, { payScheduleId, legalEntityId: context.legalEntityId, date: context.effectiveDate });
    if (!check.ok) issues.push({ field: ['payScheduleId'], labelKey: `huvela.pay.base.errors.${check.reason}` });
  }
  else {
    // The default in use on the date; otherwise none yet: apply creates it or extends it back.
    const [found] = await ctx.tx.select({ id: paySchedule.id }).from(paySchedule)
      .where(and(
        eq(paySchedule.organizationId, ctx.organization.id),
        eq(paySchedule.legalEntityId, context.legalEntityId),
        eq(paySchedule.isDefault, true),
        lte(paySchedule.activeFrom, context.effectiveDate),
        or(isNull(paySchedule.activeUntil), gt(paySchedule.activeUntil, context.effectiveDate)),
      ))
      .limit(1);
    payScheduleId = found?.id ?? null;
  }
  if (isDecrease(shaped(input.before), value) && !DECREASE_REASON_CLASSES.some(code => code === context.reason?.reasonClass)) {
    issues.push({ field: ['amount'], labelKey: 'huvela.pay.base.errors.decrease_needs_reason' });
  }
  const floor = await floorOf(ctx, { relationshipId: context.relationshipId, country: context.country, date: context.effectiveDate, value, earlier: context.earlier });
  if (floorBlocks(floor) && floor.state === 'below') {
    issues.push({ field: ['amount'], labelKey: 'huvela.pay.base.errors.below_floor', params: { floor: floor.floor.amount, source: floor.floor.source } });
  }
  return { value: { ...value, payScheduleId, floor }, issues };
}

/**
 * Writes a base pay value from a date with its origin: the Movement that decided it or the Import
 * Run that loaded it. A Change by default; a Correction (with its reason) when what was recorded on
 * the interval was wrong. Resolves the Legal Entity's default schedule when the value names none.
 */
export async function writeBasePay(
  ctx: CommandContext,
  input: { relationshipId: Id; value: BasePayFact; from: LocalDate; origin: Origin; kind?: 'change' | 'correction'; reason?: string | null },
): Promise<{ readonly rowId: Id }> {
  const from = LocalDate.parse(input.from);
  const subject = await ensureSubject(ctx, input.relationshipId, from);
  const payScheduleId = input.value.payScheduleId ?? await defaultScheduleOf(ctx, subject.legalEntityId, from);
  const row = {
    baseAmount: input.value.amount,
    baseCurrency: input.value.currency as CurrencyCode | null,
    payUnit: input.value.payUnit,
    unitDescription: input.value.unitDescription,
    packData: { ...input.value.packData },
    payScheduleId,
  };
  const kind = input.kind ?? 'change';
  const written = kind === 'correction'
    ? await basePayTimeline.correct(ctx, { subjectId: input.relationshipId, from, value: row, reason: input.reason ?? '', origin: input.origin })
    : await basePayTimeline.change(ctx, { subjectId: input.relationshipId, from, value: row, origin: input.origin, ...(input.reason ? { reason: input.reason } : {}) });
  await publish(ctx, basePayChanged, {
    subject: { kind: relationshipKind, id: input.relationshipId },
    data: {
      relationshipId: input.relationshipId,
      personId: subject.personId,
      legalEntityId: subject.legalEntityId,
      movementId: input.origin.movementId ?? null,
      importRunId: input.origin.importRunId ?? null,
      effectiveDate: from,
      kind,
    },
  });
  return { rowId: written.id };
}

/** The readings of many relationships on a date. */
export async function readBasePay(ctx: OperationContext, input: { relationshipIds: readonly Id[]; date: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, TimelineReading<BasePayFact>>> {
  if (input.relationshipIds.length === 0) return new Map();
  const readings = await basePayTimeline.atMany(ctx, { subjectIds: input.relationshipIds, date: input.date, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
  return new Map([...readings].map(([id, reading]) => [id, readingOf(reading as TimelineReading<Row>)]));
}

/**
 * Withdraws the Change a Movement recorded from a date that has not taken effect yet (the
 * Movement was cancelled before it started). Publishes the change so that readers drop it.
 */
export async function cancelBasePay(ctx: CommandContext, input: { relationshipId: Id; effectiveDate: LocalDate; reason: string }): Promise<void> {
  const from = LocalDate.parse(input.effectiveDate);
  await basePayTimeline.cancelFuture(ctx, { subjectId: input.relationshipId, from, reason: input.reason });
  const subject = (await subjectsOf(ctx, [input.relationshipId])).get(input.relationshipId);
  if (!subject) return;
  await publish(ctx, basePayChanged, {
    subject: { kind: relationshipKind, id: input.relationshipId },
    data: { relationshipId: input.relationshipId, personId: subject.personId, legalEntityId: subject.legalEntityId, movementId: null, importRunId: null, effectiveDate: from, kind: 'cancellation' },
  });
}

/**
 * The fields the Movement form and the career history show. The schedule is left out: the preview
 * holds values only, and a schedule's id is not something a person reads.
 */
const PREVIEWED = ['amount', 'payUnit', 'unitDescription'] as const;

/**
 * The fact group as the registry takes it. `calledFor` follows the relationship's traits: base pay
 * is called for when the relationship is on payroll (interns and officers are, through the pack's
 * categories).
 */
export const basePayGroup = {
  id: BASE_PAY_GROUP,
  dataClass: 'compensation' as const,
  labelKey: 'huvela.pay.base.group',
  calledFor: (traits: { readonly onPayroll: boolean }): boolean => traits.onPayroll,
  validate: (ctx: OperationContext, input: { readonly before: BasePayFact | null; readonly proposed: unknown; readonly context: BasePayContext }) => validateBasePay(ctx, input),
  apply: (ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: BasePayFact; readonly effectiveDate: LocalDate; readonly origin: Origin; readonly reason?: string | null }) =>
    writeBasePay(ctx, { relationshipId: input.relationshipId, value: input.value, from: input.effectiveDate, origin: input.origin, reason: input.reason ?? null }),
  correct: (ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: BasePayFact; readonly from: LocalDate; readonly reason: string; readonly movementId: Id }) =>
    writeBasePay(ctx, { relationshipId: input.relationshipId, value: input.value, from: input.from, origin: { movementId: input.movementId }, kind: 'correction', reason: input.reason }),
  cancel: (ctx: CommandContext, input: { readonly relationshipId: Id; readonly effectiveDate: LocalDate; readonly reason: string }) => cancelBasePay(ctx, input),
  read: readBasePay,
  historyLabel: (value: BasePayFact) => [
    ...(value.amount !== null && value.currency ? [{ money: { amount: value.amount, currency: value.currency } }] : []),
    { key: `huvela.pay.base.units.${value.payUnit}` },
  ],
  preview: (before: BasePayFact | null, after: BasePayFact): readonly { readonly field: string; readonly before: unknown; readonly after: unknown }[] =>
    PREVIEWED.filter(field => before === null || before[field] !== after[field])
      .map(field => ({ field, before: before?.[field] ?? null, after: after[field] })),
};
