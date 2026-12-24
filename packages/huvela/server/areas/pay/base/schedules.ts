/**
 * Pay Schedules: a Legal Entity's schedules generate its Pay Periods; one of them is the default a
 * relationship's base pay falls back to when it names none. Every on-payroll relationship belongs
 * to exactly one schedule on a date, as a field of its base pay row.
 *
 * Organization settings, not about a person: the routes check the Host Permission
 * (`huvela.pay.configure` to change, `huvela.pay.view` to read) and the commands record audit events
 * about the schedule. The pack constrains the frequencies (Brazil: monthly) and proposes the
 * default schedule's rules.
 */
import { and, asc, eq, ne } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import {
  PAYMENT_RULES, SCHEDULE_FREQUENCIES, type PayPeriod, type PaymentRule, type ScheduleFrequency, type ScheduleRules, periodContaining, periodsBetween,
} from './domain/base-pay';
import { notFound, refuse } from './errors';
import { payScheduleSaved } from './events';
import { payScheduleKind, payToday } from './kinds';
import { paySchedule } from './schema';
import { statutoryFor } from './statutory';

type ScheduleRow = typeof paySchedule.$inferSelect;

/** A Pay Schedule as screens and other areas read it. */
export interface PayScheduleView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly name: string;
  readonly frequency: ScheduleFrequency;
  readonly anchorDate: LocalDate;
  readonly paymentRule: PaymentRule;
  readonly paymentOffset: number;
  readonly cutOffDays: number;
  readonly isDefault: boolean;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
  readonly version: number;
  /** The period that contains today, for the settings list. */
  readonly currentPeriod: PayPeriod;
}

const rulesOf = (row: ScheduleRow): ScheduleRules => ({
  frequency: row.frequency,
  anchorDate: row.anchorDate,
  paymentRule: row.paymentRule,
  paymentOffset: row.paymentOffset,
  cutOffDays: row.cutOffDays,
});

function viewOf(row: ScheduleRow, today: LocalDate): PayScheduleView {
  return {
    id: row.id,
    legalEntityId: row.legalEntityId,
    name: row.name,
    frequency: row.frequency,
    anchorDate: row.anchorDate,
    paymentRule: row.paymentRule,
    paymentOffset: row.paymentOffset,
    cutOffDays: row.cutOffDays,
    isDefault: row.isDefault,
    activeFrom: row.activeFrom,
    activeUntil: row.activeUntil,
    version: row.version,
    currentPeriod: periodContaining(rulesOf(row), today),
  };
}

async function findSchedule(ctx: OperationContext, id: Id): Promise<ScheduleRow> {
  const [row] = await ctx.tx.select().from(paySchedule)
    .where(and(eq(paySchedule.organizationId, ctx.organization.id), eq(paySchedule.id, id)))
    .limit(1);
  if (!row) throw notFound('pay_schedule');
  return row;
}

const activeOn = (row: ScheduleRow, date: LocalDate) => LocalDate.compare(row.activeFrom, date) <= 0 && (row.activeUntil === null || LocalDate.compare(date, row.activeUntil) < 0);

/** The Pay Schedules of the Organization, or of one Legal Entity, by name. */
export const paySchedules = defineQuery('pay.paySchedules', async (ctx, input: { legalEntityId?: Id | null; includeInactive?: boolean }): Promise<readonly PayScheduleView[]> => {
  const today = payToday(ctx);
  const rows = await ctx.tx.select().from(paySchedule)
    .where(and(eq(paySchedule.organizationId, ctx.organization.id), ...(input.legalEntityId ? [eq(paySchedule.legalEntityId, input.legalEntityId)] : [])))
    .orderBy(asc(paySchedule.name), asc(paySchedule.id));
  return rows.filter(row => input.includeInactive || row.activeUntil === null || LocalDate.compare(today, row.activeUntil) < 0).map(row => viewOf(row, today));
});

/** One Pay Schedule. */
export const getPaySchedule = defineQuery('pay.paySchedule', async (ctx, input: { id: Id }): Promise<PayScheduleView> =>
  viewOf(await findSchedule(ctx, input.id), payToday(ctx)));

/** The Pay Periods of a schedule overlapping an interval (at most sixty). */
export const payPeriods = defineQuery('pay.payPeriods', async (ctx, input: { payScheduleId: Id; from: LocalDate; to: LocalDate }): Promise<readonly PayPeriod[]> => {
  const row = await findSchedule(ctx, input.payScheduleId);
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  if (LocalDate.compare(to, from) < 0) throw refuse('invalid_input', 'interval', ['to']);
  return periodsBetween(rulesOf(row), from, to);
});

/** The Pay Period of a schedule that contains a date. */
export async function periodOf(ctx: OperationContext, payScheduleId: Id, date: LocalDate): Promise<PayPeriod> {
  return periodContaining(rulesOf(await findSchedule(ctx, payScheduleId)), date);
}

export interface SavePayScheduleInput {
  readonly id?: Id | null;
  readonly legalEntityId: Id;
  readonly name: string;
  readonly frequency: ScheduleFrequency;
  readonly anchorDate?: LocalDate | null;
  readonly paymentRule: PaymentRule;
  readonly paymentOffset?: number | null;
  readonly cutOffDays?: number | null;
  readonly isDefault?: boolean | null;
  readonly activeFrom: LocalDate;
  readonly activeUntil?: LocalDate | null;
}

/** Checks a schedule's rules against the pack and the closed lists. */
function checkRules(input: SavePayScheduleInput, allowed: readonly ScheduleFrequency[]): void {
  if (input.name.trim().length === 0 || input.name.trim().length > 80) throw refuse('invalid_input', 'schedule_name', ['name']);
  if (!(SCHEDULE_FREQUENCIES as readonly string[]).includes(input.frequency)) throw refuse('invalid_input', 'frequency', ['frequency']);
  if (!allowed.includes(input.frequency)) throw refuse('domain_rule_violated', 'frequency_not_allowed', ['frequency']);
  if (!(PAYMENT_RULES as readonly string[]).includes(input.paymentRule)) throw refuse('invalid_input', 'payment_rule', ['paymentRule']);
  if (input.paymentRule === 'day_of_next_month' && input.frequency !== 'monthly' && input.frequency !== 'semimonthly') {
    throw refuse('domain_rule_violated', 'payment_rule_frequency', ['paymentRule']);
  }
  const offset = input.paymentOffset ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > 31) throw refuse('invalid_input', 'payment_offset', ['paymentOffset']);
  const cutOff = input.cutOffDays ?? 0;
  if (!Number.isInteger(cutOff) || cutOff < 0 || cutOff > 31) throw refuse('invalid_input', 'cut_off_days', ['cutOffDays']);
  if (input.activeUntil && LocalDate.compare(input.activeUntil, input.activeFrom) <= 0) throw refuse('invalid_input', 'active_until', ['activeUntil']);
}

/** Makes `row` the Legal Entity's only default schedule. */
async function keepOneDefault(ctx: CommandContext, row: ScheduleRow): Promise<void> {
  if (!row.isDefault) return;
  await ctx.tx.update(paySchedule)
    .set({ isDefault: false })
    .where(and(eq(paySchedule.organizationId, ctx.organization.id), eq(paySchedule.legalEntityId, row.legalEntityId), ne(paySchedule.id, row.id), eq(paySchedule.isDefault, true)));
}

/**
 * Creates a Pay Schedule or changes one (with the version last read). The first schedule of a
 * Legal Entity becomes its default; making another one the default moves the mark. A schedule
 * keeps its Legal Entity; one in use by base pay rows is ended with `activeUntil`, never deleted.
 */
export const savePaySchedule = defineCommand('pay.savePaySchedule', async (ctx, input: SavePayScheduleInput): Promise<PayScheduleView> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const activeFrom = LocalDate.parse(input.activeFrom);
  const { port } = statutoryFor(entity.country, activeFrom);
  checkRules(input, port.scheduleFrequencies);
  const values = {
    name: input.name.trim(),
    frequency: input.frequency,
    anchorDate: input.anchorDate ? LocalDate.parse(input.anchorDate) : activeFrom,
    paymentRule: input.paymentRule,
    paymentOffset: input.paymentOffset ?? 0,
    cutOffDays: input.cutOffDays ?? 0,
    activeFrom,
    activeUntil: input.activeUntil ? LocalDate.parse(input.activeUntil) : null,
  };
  let row: ScheduleRow;
  if (input.id) {
    const current = await findSchedule(ctx, input.id);
    ctx.expectVersion(current.version);
    if (current.legalEntityId !== entity.id) throw refuse('domain_rule_violated', 'schedule_legal_entity', ['legalEntityId']);
    const [updated] = await ctx.tx.update(paySchedule)
      .set({ ...values, isDefault: input.isDefault ?? current.isDefault, version: current.version + 1, updatedAt: ctx.clock.now() })
      .where(and(eq(paySchedule.organizationId, ctx.organization.id), eq(paySchedule.id, current.id)))
      .returning();
    row = updated!;
  }
  else {
    const existing = await ctx.tx.select({ id: paySchedule.id }).from(paySchedule)
      .where(and(eq(paySchedule.organizationId, ctx.organization.id), eq(paySchedule.legalEntityId, entity.id)))
      .limit(1);
    const [created] = await ctx.tx.insert(paySchedule).values({
      id: newId(),
      organizationId: ctx.organization.id,
      legalEntityId: entity.id,
      ...values,
      isDefault: input.isDefault ?? existing.length === 0,
    }).returning();
    row = created!;
  }
  await keepOneDefault(ctx, row);
  await recordAuditEvent(ctx, {
    action: input.id ? 'pay.pay_schedule.changed' : 'pay.pay_schedule.created',
    subject: { kind: payScheduleKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{
      table: paySchedule,
      id: row.id,
      fields: [paySchedule.name, paySchedule.frequency, paySchedule.paymentRule, paySchedule.paymentOffset, paySchedule.cutOffDays, paySchedule.isDefault, paySchedule.activeFrom, paySchedule.activeUntil],
    }],
  });
  await publish(ctx, payScheduleSaved, { subject: { kind: payScheduleKind, id: row.id }, data: { payScheduleId: row.id, legalEntityId: row.legalEntityId } });
  return viewOf(row, payToday(ctx));
});

/** Checks that a schedule exists, belongs to the Legal Entity and is in use on the date. */
export async function checkScheduleFor(ctx: OperationContext, input: { payScheduleId: Id; legalEntityId: Id; date: LocalDate }): Promise<{ ok: true } | { ok: false; reason: 'pay_schedule_unknown' | 'pay_schedule_other_entity' | 'pay_schedule_inactive' }> {
  const [row] = await ctx.tx.select().from(paySchedule)
    .where(and(eq(paySchedule.organizationId, ctx.organization.id), eq(paySchedule.id, input.payScheduleId)))
    .limit(1);
  if (!row) return { ok: false, reason: 'pay_schedule_unknown' };
  if (row.legalEntityId !== input.legalEntityId) return { ok: false, reason: 'pay_schedule_other_entity' };
  if (!activeOn(row, input.date)) return { ok: false, reason: 'pay_schedule_inactive' };
  return { ok: true };
}

/**
 * The Legal Entity's default schedule on a date; created from the pack's default rules when the
 * Legal Entity has none yet (the first hire with pay of a new employer), with its own audit event.
 */
export async function defaultScheduleOf(ctx: CommandContext, legalEntityId: Id, date: LocalDate): Promise<Id> {
  const rows = await ctx.tx.select().from(paySchedule)
    .where(and(eq(paySchedule.organizationId, ctx.organization.id), eq(paySchedule.legalEntityId, legalEntityId), eq(paySchedule.isDefault, true)))
    .limit(1);
  const found = rows[0];
  if (found && LocalDate.compare(found.activeFrom, date) <= 0) return found.id;
  if (found) {
    // A relationship paid from before the schedule was first needed: the default covers it too.
    const activeFrom = LocalDate.startOfMonth(date);
    await ctx.tx.update(paySchedule)
      .set({ activeFrom, anchorDate: found.frequency === 'monthly' || found.frequency === 'semimonthly' ? activeFrom : found.anchorDate, version: found.version + 1, updatedAt: ctx.clock.now() })
      .where(and(eq(paySchedule.organizationId, ctx.organization.id), eq(paySchedule.id, found.id)));
    await recordAuditEvent(ctx, {
      action: 'pay.pay_schedule.changed',
      subject: { kind: payScheduleKind, id: found.id, legalEntityId },
      reason: 'default schedule extended to an earlier base pay row',
      changes: [{ table: paySchedule, id: found.id, fields: [paySchedule.activeFrom] }],
    });
    return found.id;
  }
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const { port } = statutoryFor(entity.country, date);
  const rules = port.defaultSchedule;
  const start = LocalDate.startOfMonth(date);
  const [created] = await ctx.tx.insert(paySchedule).values({
    id: newId(),
    organizationId: ctx.organization.id,
    legalEntityId,
    name: 'default',
    frequency: rules.frequency,
    anchorDate: start,
    paymentRule: rules.paymentRule,
    paymentOffset: rules.paymentOffset,
    cutOffDays: rules.cutOffDays,
    isDefault: true,
    activeFrom: start,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'pay.pay_schedule.created',
    subject: { kind: payScheduleKind, id: created!.id, legalEntityId },
    reason: 'default schedule of the Legal Entity',
    changes: [{ table: paySchedule, id: created!.id, fields: [paySchedule.name, paySchedule.frequency, paySchedule.paymentRule, paySchedule.isDefault] }],
  });
  return created!.id;
}
