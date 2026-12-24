/**
 * A day or part of a day off from the hour bank: an Absence of category `compensatory`, created by
 * time tracking in its own transaction. The hours, their FIFO debit and its reversal stay in time
 * tracking; the pack's treatment of the category counts it for no band and no filing. One calendar,
 * one collision rule.
 *
 * `recordCompensatory` reserves each day's hours on the bank through the bank port
 * (`reserveCompensatory`).
 *
 * Access is the caller's: time tracking's command has authorized the worker's request and holds the
 * reservation; this records what it decided. Idempotent per bank reference.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { people } from '../../../../kernel/people-port';
import { LocalDate, type LocalTime } from '../../../../kernel/time';
import { absenceTypes } from '../../types';
import { quantityOf } from '../../entitlements/units';
import type { Period } from '../../entitlements/domain/units';
import { absenceKind } from '../kinds';
import { cancelForArea, recordForArea } from '../system-writes';
import { refuse } from './errors';
import { compensatoryBank } from './ports';
import { timeOffCompensatoryDay } from './schema';

export interface CompensatoryInterval {
  readonly date: LocalDate;
  /** `full` for the whole day; `interval` with local times for part of it. */
  readonly dayPart: 'full' | 'first_half' | 'second_half' | 'interval';
  readonly startTime?: LocalTime | null;
  readonly endTime?: LocalTime | null;
}

export interface RecordCompensatoryInput {
  readonly relationshipId: Id;
  readonly intervals: readonly CompensatoryInterval[];
  /** Time tracking's reference of the reservation on the hour bank. */
  readonly bankRef: string;
}

export async function reserveCompensatory(ctx: CommandContext, input: { relationshipId: Id; absenceId: Id; period: Period }): Promise<void> {
  const bank = compensatoryBank();
  if (!bank) throw refuse('domain_rule_violated', 'bank_not_connected');
  const count = await quantityOf(ctx, { relationshipId: input.relationshipId, unit: 'hours', periods: [input.period] });
  if (count.state !== 'known' || count.assumed) throw refuse('domain_rule_violated', 'work_pattern_unknown');
  await bank.reserve(ctx, { relationshipId: input.relationshipId, interval: { from: input.period.startsOn, to: input.period.endsOn },
    seconds: Math.round(Number(count.quantity) * 3600), sourceRef: input.absenceId });
}

async function compensatoryType(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<string> {
  const offered = await absenceTypes(ctx, { legalEntityId, on });
  const type = offered.types.find(item => item.active && item.attributes.category === 'compensatory');
  if (!type) throw refuse('domain_rule_violated', 'no_compensatory_type');
  return type.code;
}

/** Records the compensatory Absences of one bank reservation; a retry with the same reference returns what was written. */
export const recordCompensatory = defineCommand('time-off.recordCompensatory', async (ctx, input: RecordCompensatoryInput): Promise<{ readonly bankRef: string; readonly absenceIds: readonly Id[] }> => {
  const bankRef = input.bankRef.trim();
  if (!bankRef) throw refuse('invalid_input', 'bank_ref_required', ['bankRef']);
  if (input.intervals.length === 0) throw refuse('invalid_input', 'intervals_required', ['intervals']);
  const [existing] = await ctx.tx.select().from(timeOffCompensatoryDay)
    .where(and(eq(timeOffCompensatoryDay.organizationId, ctx.organization.id), eq(timeOffCompensatoryDay.bankRef, bankRef)));
  if (existing) {
    if (existing.relationshipId !== input.relationshipId) throw refuse('domain_rule_violated', 'bank_ref_required');
    await recordAuditEvent(ctx, { action: 'time-off.compensatory.unchanged', subject: { kind: absenceKind, id: existing.absenceIds[0] ?? existing.id } });
    return { bankRef, absenceIds: existing.absenceIds };
  }
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!facts) throw refuse('invalid_input', 'relationship_not_found', ['relationshipId']);
  const sorted = [...input.intervals].sort((a, b) => LocalDate.compare(a.date, b.date));
  const typeCode = await compensatoryType(ctx, facts.legalEntityId, sorted[0]!.date);
  const absenceIds: Id[] = [];
  for (const interval of sorted) {
    const written = await recordForArea(ctx, {
      relationshipId: input.relationshipId,
      typeCode,
      startsOn: interval.date,
      endsOn: interval.date,
      dayPart: interval.dayPart,
      startTime: interval.startTime ?? null,
      endTime: interval.endTime ?? null,
      packData: { bankRef },
      origin: 'compensatory',
      originRef: null,
      state: 'confirmed',
    });
    await reserveCompensatory(ctx, { relationshipId: written.relationshipId, absenceId: written.id, period: {
      startsOn: interval.date, endsOn: interval.date, dayPart: interval.dayPart, startTime: interval.startTime ?? null, endTime: interval.endTime ?? null,
    } });
    absenceIds.push(written.id);
  }
  const [row] = await ctx.tx.insert(timeOffCompensatoryDay).values({
    organizationId: ctx.organization.id,
    relationshipId: input.relationshipId,
    personId: facts.personId,
    legalEntityId: facts.legalEntityId,
    bankRef,
    absenceIds,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.compensatory.recorded',
    subject: { kind: absenceKind, id: absenceIds[0]!, personId: facts.personId, legalEntityId: facts.legalEntityId, employmentRelationshipId: input.relationshipId },
    changes: [{ table: timeOffCompensatoryDay, id: row!.id, fields: [timeOffCompensatoryDay.bankRef, timeOffCompensatoryDay.absenceIds] }],
  });
  return { bankRef, absenceIds };
});

/** Time tracking released the reservation (the worker cancelled): the Absences are cancelled. Idempotent. */
export const cancelCompensatory = defineCommand('time-off.cancelCompensatory', async (ctx, input: { bankRef: string; reason: string }): Promise<{ readonly bankRef: string; readonly cancelled: number }> => {
  const [row] = await ctx.tx.select().from(timeOffCompensatoryDay)
    .where(and(eq(timeOffCompensatoryDay.organizationId, ctx.organization.id), eq(timeOffCompensatoryDay.bankRef, input.bankRef.trim())))
    .for('update');
  if (!row) throw refuse('invalid_input', 'bank_ref_required');
  if (row.cancelledAt !== null) {
    await recordAuditEvent(ctx, { action: 'time-off.compensatory.unchanged', subject: { kind: absenceKind, id: row.absenceIds[0] ?? row.id } });
    return { bankRef: input.bankRef, cancelled: 0 };
  }
  let cancelled = 0;
  for (const absenceId of row.absenceIds) {
    if (await cancelForArea(ctx, { absenceId, reason: input.reason.trim() || 'huvela.time_off.handoffs.compensatory_released' })) cancelled += 1;
  }
  await ctx.tx.update(timeOffCompensatoryDay).set({ cancelledAt: ctx.clock.now() })
    .where(and(eq(timeOffCompensatoryDay.organizationId, ctx.organization.id), eq(timeOffCompensatoryDay.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'time-off.compensatory.cancelled',
    subject: { kind: absenceKind, id: row.absenceIds[0] ?? row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId },
    changes: [{ table: timeOffCompensatoryDay, id: row.id, fields: [timeOffCompensatoryDay.cancelledAt] }],
  });
  return { bankRef: row.bankRef, cancelled };
});
