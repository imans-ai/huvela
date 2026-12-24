import { and, asc, eq, gte, lte, or } from 'drizzle-orm';
import type { ClosingBank, SheetWatchSource } from '../closing/ports';
import { hourBankStream } from './kinds';
import { entriesOfSheet } from './position';
import { postSheetToBank, reverseSheetPostings } from './posting';
import { worktimeHourBankReservation as reservation } from './schema';
import { enrolledPlan } from './shared';
import { loadLedger, positionOf } from './store';

export const bankAtClosing: ClosingBank = {
  async post(ctx, sheet, days) {
    const posted = await postSheetToBank(ctx, sheet, days);
    return posted.entries || posted.toPay.length || posted.findings.length || posted.balanceSeconds ? posted : null;
  },
  async reverse(ctx, sheet, reason) {
    await reverseSheetPostings(ctx, sheet, reason);
  },
  async statement(ctx, sheet, findings) {
    const ledger = await loadLedger(ctx, sheet.relationshipId);
    const reservations = await ctx.tx.select().from(reservation).where(and(
      eq(reservation.organizationId, ctx.organization.id),
      eq(reservation.relationshipId, sheet.relationshipId),
      or(
        eq(reservation.consumedBySheetId, sheet.id),
        and(eq(reservation.state, 'active'), gte(reservation.startsOn, sheet.startsOn), lte(reservation.startsOn, sheet.endsOn)),
      ),
    )).orderBy(asc(reservation.startsOn), asc(reservation.id));
    if (!reservations.length && !ledger.entries.length && !await enrolledPlan(ctx, { relationshipId: sheet.relationshipId, date: sheet.endsOn }, sheet.legalEntityId)) return null;
    const position = positionOf(ledger, sheet.endsOn);
    return {
      balanceSeconds: position.balanceSeconds,
      lots: position.lots.map(({ earnedOn, expiresOn, remainingSeconds }) => ({ earnedOn, expiresOn, remainingSeconds })),
      movements: (await entriesOfSheet(ctx, [sheet.id])).map(({ postedOn, kind, seconds }) => ({ postedOn, kind, seconds })),
      reservations: reservations.map(row => ({
        startsOn: row.startsOn, endsOn: row.endsOn, seconds: row.seconds, sourceRef: row.sourceRef,
        state: row.consumedBySheetId === sheet.id ? 'consumed' : 'active',
        uncoveredSeconds: findings.find(item => item.reservationId === row.id)?.seconds ?? 0,
      })),
    };
  },
};

export const bankSheetWatches: SheetWatchSource = {
  id: 'worktime.bank',
  async watches(_ctx, sheet) {
    return [{ stream: hourBankStream.name, subjectId: sheet.relationshipId }];
  },
};
