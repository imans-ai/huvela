/**
 * Reservations for time off in lieu (ADR 0043). A day or hours off from the bank is a time-off
 * request (reason class `bank_compensation`); time off calls `reserve` when it is approved and
 * `release` when it is cancelled, inside its own command, after deciding access for its own
 * subject. A reservation is capped by the position available at that moment; if a later recompute
 * leaves it uncovered, the `results` group raises `reservation_uncovered` and the absence is kept.
 * The debit itself is posted at closing from the Day Result's excused interval.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand } from '../../../kernel/http';
import { type Id, deterministicId } from '../../../kernel/ids';
import { reportWrite } from '../../../kernel/periods';
import { LocalDate } from '../../../kernel/time';
import { hourBankStream, reservationKind } from './kinds';
import { bankPosition } from './position';
import { type ReservationState, worktimeHourBankReservation } from './schema';
import { lockBank, refusal, relationshipSubject } from './shared';

export interface ReservationView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly seconds: number;
  readonly sourceRef: string;
  readonly state: ReservationState;
}

const view = (row: typeof worktimeHourBankReservation.$inferSelect): ReservationView => ({
  id: row.id, relationshipId: row.relationshipId, startsOn: row.startsOn, endsOn: row.endsOn, seconds: row.seconds, sourceRef: row.sourceRef, state: row.state,
});

export const reserveHourBank = defineCommand('worktime.reserveHourBank', async (ctx, input: { relationshipId: Id; interval: { from: LocalDate; to: LocalDate }; seconds: number; sourceRef: string }): Promise<ReservationView> => {
  const from = LocalDate.parse(input.interval.from);
  const to = LocalDate.parse(input.interval.to);
  if (to < from) throw refusal('bank', 'invalid_input', 'interval_reversed', 'interval');
  if (!Number.isInteger(input.seconds) || input.seconds <= 0) throw refusal('bank', 'invalid_input', 'seconds_out_of_range', 'seconds');
  const sourceRef = input.sourceRef.trim();
  if (sourceRef === '' || sourceRef.length > 200) throw refusal('bank', 'invalid_input', 'source_required', 'sourceRef');
  const subject = await relationshipSubject(ctx, input.relationshipId);
  await lockBank(ctx, subject.relationshipId);
  const [existing] = await ctx.tx.select().from(worktimeHourBankReservation)
    .where(and(eq(worktimeHourBankReservation.organizationId, ctx.organization.id), eq(worktimeHourBankReservation.sourceRef, sourceRef)))
    .for('update');
  if (existing && existing.relationshipId !== subject.relationshipId) throw refusal('bank', 'domain_rule_violated', 'source_already_used', 'sourceRef');
  if (existing && existing.state !== 'released') {
    if (existing.startsOn !== from || existing.endsOn !== to || existing.seconds !== input.seconds) throw refusal('bank', 'domain_rule_violated', 'source_already_used', 'sourceRef');
    await recordAuditEvent(ctx, { action: 'worktime.hour_bank.reserve_unchanged', subject: { kind: reservationKind, id: existing.id, personId: subject.personId } });
    return view(existing);
  }
  const position = await bankPosition(ctx, { relationshipId: subject.relationshipId, date: from });
  if (input.seconds > position.availableSeconds) throw refusal('bank', 'domain_rule_violated', 'not_enough_balance', 'seconds');
  const values = {
    personId: subject.personId,
    relationshipId: subject.relationshipId,
    legalEntityId: subject.legalEntityId,
    startsOn: from,
    endsOn: to,
    seconds: input.seconds,
    state: 'active' as const,
    releasedAt: null,
    consumedBySheetId: null,
  };
  const [row] = existing
    ? await ctx.tx.update(worktimeHourBankReservation).set({ ...values, version: existing.version + 1 }).where(eq(worktimeHourBankReservation.id, existing.id)).returning()
    : await ctx.tx.insert(worktimeHourBankReservation).values({ organizationId: ctx.organization.id, sourceRef, ...values }).returning();
  await reportWrite(ctx, { stream: hourBankStream.name, subjectId: subject.relationshipId, from, to: LocalDate.addDays(to, 1), cause: { kind: 'hour_bank_reservation', id: row!.id } });
  await recordAuditEvent(ctx, {
    action: 'worktime.hour_bank.reserved',
    subject: { kind: reservationKind, id: row!.id, personId: subject.personId, employmentRelationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
    changes: [{ table: worktimeHourBankReservation, id: row!.id, fields: [worktimeHourBankReservation.seconds, { column: worktimeHourBankReservation.state, to: 'active' }] }],
  });
  return view(row!);
});

export const releaseHourBank = defineCommand('worktime.releaseHourBank', async (ctx, input: { sourceRef: string }): Promise<ReservationView | null> => {
  const filter = and(eq(worktimeHourBankReservation.organizationId, ctx.organization.id), eq(worktimeHourBankReservation.sourceRef, input.sourceRef.trim()));
  const [found] = await ctx.tx.select({ relationshipId: worktimeHourBankReservation.relationshipId }).from(worktimeHourBankReservation).where(filter);
  if (found) await lockBank(ctx, found.relationshipId);
  const [row] = await ctx.tx.select().from(worktimeHourBankReservation)
    .where(filter)
    .for('update');
  if (!row || row.state !== 'active') {
    await recordAuditEvent(ctx, { action: 'worktime.hour_bank.release_unchanged', subject: { kind: reservationKind, id: row?.id ?? deterministicId('worktime.reservation', input.sourceRef.trim() || 'none') } });
    return row ? view(row) : null;
  }
  const [updated] = await ctx.tx.update(worktimeHourBankReservation)
    .set({ state: 'released', releasedAt: ctx.clock.now(), version: row.version + 1 })
    .where(eq(worktimeHourBankReservation.id, row.id))
    .returning();
  await reportWrite(ctx, { stream: hourBankStream.name, subjectId: row.relationshipId, from: row.startsOn, to: LocalDate.addDays(row.endsOn, 1), cause: { kind: 'hour_bank_reservation', id: row.id } });
  await recordAuditEvent(ctx, {
    action: 'worktime.hour_bank.released',
    subject: { kind: reservationKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    changes: [{ table: worktimeHourBankReservation, id: row.id, fields: [{ column: worktimeHourBankReservation.state, from: 'active', to: 'released' }] }],
  });
  return view(updated!);
});

/** The module map's namespace for time off: `hourBank.position`, `hourBank.reserve`, `hourBank.release`. */
export const hourBank = Object.freeze({
  position: bankPosition,
  reserve: reserveHourBank,
  release: releaseHourBank,
});
