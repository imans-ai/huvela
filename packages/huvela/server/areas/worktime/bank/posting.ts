/**
 * Posting a Time Sheet to the hour bank at closing (ADR 0043): the only path by which a sheet's
 * days reach the ledger. Called by `closeSheets` inside its transaction, and reversed by
 * `reopenSheet`.
 *
 * In order, for one sheet:
 * 1. Credits: each overtime slice the Day Result destined to the bank becomes a lot (earned that
 *    day, expiring by the plan's window bounded by the resolved `worktime.hour_bank_window`, with the
 *    premium resolved that day), after the credit factor, the daily credit maximum and the balance
 *    maximum; what a cap leaves out is paid (`toPay`). Without an enrolment the slice is paid.
 * 2. Debits: excused time compensated from the bank (a Justification, time off in lieu), taken
 *    first-expiring-first, down to the plan's negative floor; beyond it the time is a deficit
 *    (`shortfall`), never bank debt. Missing punches never create bank debt. Reservations in the
 *    sheet's range are consumed.
 * 3. Expiry: every lot expiring on or before the sheet's last day with a remainder is paid out,
 *    carrying the premium stored on the lot. A same-period plan's lots expire with the period, so
 *    the period's net remainder is paid in that closing.
 * 4. Termination (a final sheet): a positive balance is settled as overtime; a negative one is
 *    forgiven and recorded, unless the plan says `discount_with_basis` (then a quantity for payroll).
 */
import { and, eq, gte, lte } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { resolveRuleParameter } from '../../../kernel/rules';
import type { LocalDate } from '../../../kernel/time';
import { hourBankWindow, overtimePremium } from '../arrangements';
import type { ClosingDay } from '../closing/ports';
import { bankFeed, treatmentDebits, type BankFinding } from './debits';
import { credit, expiring, expiryOf, postableDebit, spendable } from './domain/ledger';
import { hourBankEntryKind } from './kinds';
import type { PlanVersionRow } from './plans';
import { type FeedKind, worktimeHourBankEntry, worktimeHourBankReservation } from './schema';
import { LedgerWriter } from './store';
import { enrolledPlan } from './shared';
import { scheduleExpiryWarnings } from './work';

export interface SheetForBank {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly final: boolean;
}

/** A bank quantity for payroll: a payout at expiry, a settlement or a discount at termination. */
export interface BankQuantity {
  readonly kind: 'hour_bank_payout' | 'hour_bank_settlement' | 'hour_bank_discount';
  readonly seconds: number;
  readonly premiumRate: string | null;
  readonly premiumProvenance: Readonly<Record<string, unknown>> | null;
  readonly lotId: Id | null;
  readonly day: LocalDate;
}

/** Overtime destined to the bank that the bank could not take: paid as overtime. */
export interface ToPay {
  readonly day: LocalDate;
  readonly kind: FeedKind;
  readonly seconds: number;
  readonly premiumRate: string | null;
  readonly premiumProvenance: Readonly<Record<string, unknown>> | null;
  readonly night: boolean;
  readonly resultId: Id | null;
  readonly reason: 'no_enrolment' | 'fed_to_pay' | 'daily_cap' | 'balance_cap';
}

export interface SheetBankOutcome {
  readonly entries: number;
  readonly quantities: readonly BankQuantity[];
  readonly toPay: readonly ToPay[];
  /** Debits beyond the negative floor: a deficit, with the finding `bank_shortfall`. */
  readonly shortfall: readonly { readonly day: LocalDate; readonly seconds: number }[];
  /** The enrolment's basis lapsed or a window could not be resolved: the sheet notes it. */
  readonly needsReview: boolean;
  readonly balanceSeconds: number;
  readonly findings: readonly BankFinding[];
}

/** The window in months for a lot earned on a date: the plan's, bounded by the resolved parameter. */
async function windowFor(ctx: CommandContext, plan: PlanVersionRow, relationshipId: Id, earnedOn: LocalDate): Promise<{ months: number; review: boolean }> {
  try {
    const resolved = await resolveRuleParameter(ctx, { parameter: hourBankWindow, relationshipId, date: earnedOn });
    const ceiling = plan.modality === 'individual_agreement' ? 6 : 12;
    if (resolved.status === 'resolved' && typeof resolved.value === 'number') return { months: Math.min(plan.windowMonths, resolved.value, ceiling), review: false };
    return { months: plan.windowMonths, review: true };
  }
  catch {
    return { months: plan.windowMonths, review: true };
  }
}

async function premiumFor(ctx: CommandContext, relationshipId: Id, day: LocalDate, given: { rate: string | null; provenance: Readonly<Record<string, unknown>> | null }) {
  if (given.rate !== null) return given;
  try {
    const resolved = await resolveRuleParameter(ctx, { parameter: overtimePremium, relationshipId, date: day });
    if (resolved.status === 'resolved' && typeof resolved.value === 'string') {
      return { rate: resolved.value, provenance: { winner: resolved.winner as unknown, pack: resolved.pack.code, release: resolved.pack.release, date: day } as Readonly<Record<string, unknown>> };
    }
  }
  catch {
    // An unresolved premium is recorded as such; payroll decides.
  }
  return { rate: null, provenance: null };
}

export async function postSheetToBank(ctx: CommandContext, sheet: SheetForBank, days: readonly ClosingDay[]): Promise<SheetBankOutcome> {
  const owner = { relationshipId: sheet.relationshipId, personId: sheet.personId, legalEntityId: sheet.legalEntityId };
  const writer = await LedgerWriter.open(ctx, owner);
  const toPay: ToPay[] = [];
  const shortfall: { day: LocalDate; seconds: number }[] = [];
  const quantities: BankQuantity[] = [];
  const findings: BankFinding[] = [];
  const debitOf = await treatmentDebits(ctx, sheet);
  const reservations = await ctx.tx.select().from(worktimeHourBankReservation).where(and(
    eq(worktimeHourBankReservation.organizationId, ctx.organization.id),
    eq(worktimeHourBankReservation.relationshipId, sheet.relationshipId),
    eq(worktimeHourBankReservation.state, 'active'),
    gte(worktimeHourBankReservation.startsOn, sheet.startsOn),
    lte(worktimeHourBankReservation.startsOn, sheet.endsOn),
  )).orderBy(worktimeHourBankReservation.startsOn, worktimeHourBankReservation.id);
  let needsReview = false;
  let lastPlan: PlanVersionRow | null = null;
  const before = writer.ledger.entries.length;

  const byDate = new Map(days.map(day => [day.day, day]));
  const dates = [...new Set([...byDate.keys(), ...reservations.map(row => row.startsOn)])].sort();
  for (const date of dates) {
    const day = byDate.get(date) ?? { day: date, relationshipId: sheet.relationshipId, resultId: null, quantities: {}, overtime: [] };
    const plan = await enrolledPlan(ctx, { relationshipId: sheet.relationshipId, date }, sheet.legalEntityId);
    if (plan) lastPlan = plan;
    let creditedToday = 0;

    for (const slice of day.overtime) {
      if (slice.destination !== 'bank' || slice.seconds <= 0 || !bankFeed(slice.kind)) continue;
      const kind = slice.kind;
      const premium = await premiumFor(ctx, sheet.relationshipId, day.day, { rate: null, provenance: null });
      const paid = (reason: ToPay['reason'], seconds: number) => toPay.push({
        day: day.day, kind, seconds, premiumRate: premium.rate, premiumProvenance: premium.provenance, night: slice.night, resultId: day.resultId, reason,
      });
      if (!plan) {
        paid('no_enrolment', slice.seconds);
        continue;
      }
      if (plan.feeds[slice.kind] !== 'bank') {
        paid('fed_to_pay', slice.seconds);
        continue;
      }
      const window = plan.modality === 'same_period' ? { months: 0, review: false } : await windowFor(ctx, plan, sheet.relationshipId, day.day);
      needsReview ||= window.review;
      if (plan.modality !== 'same_period' && (window.review || window.months <= 0)) {
        paid('fed_to_pay', slice.seconds);
        continue;
      }
      const earned = credit({ workedSeconds: slice.seconds, factor: plan.creditFactor, dailyCreditMaxSeconds: plan.dailyCreditMaxSeconds, alreadyCreditedToday: creditedToday });
      if (earned.toPaySeconds > 0) paid('daily_cap', earned.toPaySeconds);
      let credited = earned.credited;
      let workedBehind = slice.seconds - earned.toPaySeconds;
      if (plan.balanceMaxSeconds !== null && credited > 0) {
        const room = Math.max(0, plan.balanceMaxSeconds - spendable(writer.position(day.day)));
        if (credited > room) {
          const overWorked = Math.round(((credited - room) * workedBehind) / credited);
          paid('balance_cap', overWorked);
          workedBehind -= overWorked;
          credited = room;
        }
      }
      if (credited <= 0) continue;
      creditedToday += credited;
      const entry = await writer.credit({
        kind: 'credit',
        earnedOn: day.day,
        expiresOn: expiryOf(day.day, window.months, plan.modality === 'same_period' ? sheet.endsOn : null),
        workedSeconds: workedBehind,
        creditedSeconds: credited,
        planVersionId: plan.id,
        overtimeKind: slice.kind,
        premiumRate: premium.rate,
        premiumProvenance: premium.provenance,
        source: 'time_sheet',
        sourceId: sheet.id,
        sourceResultId: day.resultId,
        documentId: null,
        sheetId: sheet.id,
        postedOn: day.day,
      });
      const lot = writer.ledger.lots.find(item => item.id === entry.lotId);
      if (lot) await scheduleExpiryWarnings(ctx, lot, plan.expiryWarningDays);
    }

    for (const reservation of reservations.filter(row => row.startsOn === date)) {
      const { posted, shortfall: missing } = postableDebit({ balanceSeconds: spendable(writer.position(date)), debitSeconds: reservation.seconds, negativeMaxSeconds: 0 });
      if (posted > 0) await writer.debit({ kind: 'debit', seconds: posted, postedOn: date, sheetId: sheet.id, sourceRef: reservation.sourceRef });
      if (missing > 0) findings.push({ kind: 'reservation_uncovered', day: date, seconds: missing, sourceRef: reservation.sourceRef, reservationId: reservation.id });
      await ctx.tx.update(worktimeHourBankReservation).set({ state: 'consumed', consumedBySheetId: sheet.id, version: reservation.version + 1 }).where(eq(worktimeHourBankReservation.id, reservation.id));
      await recordAuditEvent(ctx, {
        action: 'worktime.hour_bank.reservation_closed',
        subject: { kind: 'worktime_hour_bank_reservation', id: reservation.id, personId: reservation.personId, employmentRelationshipId: sheet.relationshipId, legalEntityId: sheet.legalEntityId },
        changes: [{ table: worktimeHourBankReservation, id: reservation.id, fields: [worktimeHourBankReservation.state, worktimeHourBankReservation.consumedBySheetId] }],
      });
    }
    const debit = debitOf(day);
    if (debit > 0) {
      const floor = plan?.negativeMaxSeconds ?? 0;
      const { posted, shortfall: missing } = postableDebit({ balanceSeconds: spendable(writer.position(day.day)), debitSeconds: debit, negativeMaxSeconds: floor });
      if (posted > 0) await writer.debit({ kind: 'debit', seconds: posted, postedOn: day.day, sheetId: sheet.id });
      if (missing > 0) {
        shortfall.push({ day: day.day, seconds: missing });
        findings.push({ kind: 'bank_shortfall', day: day.day, seconds: missing });
      }
    }
  }

  // Expiry: what is left of a lot whose date has come is paid, with the premium stored on the lot.
  for (const lot of expiring(writer.position(sheet.endsOn).lots, sheet.endsOn)) {
    const row = writer.ledger.lots.find(item => item.id === lot.id);
    await writer.expire(lot.id as Id, lot.remainingSeconds, lot.expiresOn, sheet.id);
    quantities.push({ kind: 'hour_bank_payout', seconds: lot.remainingSeconds, premiumRate: row?.premiumRate ?? null, premiumProvenance: row?.premiumProvenance ?? null, lotId: lot.id as Id, day: lot.expiresOn });
  }

  if (sheet.final) {
    const end = writer.position(sheet.endsOn);
    if (end.balanceSeconds > 0) {
      for (const lot of end.lots.filter(item => item.remainingSeconds > 0)) {
        const row = writer.ledger.lots.find(item => item.id === lot.id);
        quantities.push({ kind: 'hour_bank_settlement', seconds: lot.remainingSeconds, premiumRate: row?.premiumRate ?? null, premiumProvenance: row?.premiumProvenance ?? null, lotId: lot.id as Id, day: sheet.endsOn });
      }
      await writer.debit({ kind: 'settlement', seconds: end.balanceSeconds, postedOn: sheet.endsOn, sheetId: sheet.id, note: 'termination settlement' });
    }
    else if (end.balanceSeconds < 0) {
      const debt = -end.balanceSeconds;
      if (lastPlan?.negativeAtTermination === 'discount_with_basis') {
        quantities.push({ kind: 'hour_bank_discount', seconds: debt, premiumRate: null, premiumProvenance: { basis: lastPlan.discountBasis }, lotId: null, day: sheet.endsOn });
        await writer.forgive(debt, sheet.endsOn, sheet.id, `handed to payroll as a discount: ${lastPlan.discountBasis ?? ''}`);
      }
      else {
        await writer.forgive(debt, sheet.endsOn, sheet.id, 'negative balance forgiven at termination');
      }
    }
  }

  const posted = writer.ledger.entries.length - before;
  if (posted > 0) {
    await writer.announce(sheet.id);
    await recordAuditEvent(ctx, {
      action: 'worktime.hour_bank.posted',
      subject: { kind: hourBankEntryKind, id: writer.ledger.entries.at(-1)!.id, personId: sheet.personId, employmentRelationshipId: sheet.relationshipId, legalEntityId: sheet.legalEntityId },
      changes: [{ table: worktimeHourBankEntry, id: writer.ledger.entries.at(-1)!.id, fields: [worktimeHourBankEntry.kind, worktimeHourBankEntry.seconds] }],
    });
  }
  return { entries: posted, quantities, toPay, shortfall, needsReview, balanceSeconds: writer.position(sheet.endsOn).balanceSeconds, findings };
}

/** Reverses every movement a sheet version posted (newest first), when it is reopened. Nothing is deleted. */
export async function reverseSheetPostings(ctx: CommandContext, sheet: SheetForBank, reason: string): Promise<number> {
  const writer = await LedgerWriter.open(ctx, { relationshipId: sheet.relationshipId, personId: sheet.personId, legalEntityId: sheet.legalEntityId });
  const posted = writer.ledger.entries.filter(entry => entry.sheetId === sheet.id && entry.kind !== 'reversal' && !writer.isReversed(entry.id)).reverse();
  for (const entry of posted) {
    await writer.reverse(entry.id, { postedOn: entry.postedOn, sheetId: sheet.id, note: `reopened: ${reason}` });
  }
  if (posted.length > 0) {
    await writer.announce(sheet.id);
    await recordAuditEvent(ctx, {
      action: 'worktime.hour_bank.reversed',
      subject: { kind: hourBankEntryKind, id: posted[0]!.id, personId: sheet.personId, employmentRelationshipId: sheet.relationshipId, legalEntityId: sheet.legalEntityId },
      reason,
    });
  }
  // Reservations the sheet consumed are active again until the sheet closes once more.
  await ctx.tx.update(worktimeHourBankReservation)
    .set({ state: 'active', consumedBySheetId: null })
    .where(and(eq(worktimeHourBankReservation.organizationId, ctx.organization.id), eq(worktimeHourBankReservation.consumedBySheetId, sheet.id)));
  return posted.length;
}

/** The days of a lot's expiry inside `[from, to]`, for the reads (the next date a payout is due). */
export function nextExpiry(lots: readonly { expiresOn: LocalDate; remainingSeconds: number }[], from: LocalDate): LocalDate | null {
  const due = lots.filter(lot => lot.remainingSeconds > 0 && lot.expiresOn >= from).map(lot => lot.expiresOn).sort();
  return due[0] ?? null;
}
