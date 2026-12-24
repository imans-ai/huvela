/**
 * Opening Time Sheets (ADR 0044): one relationship in one Time Period, one row per version.
 *
 * - `openPeriodSheets(ctx, period)`: a sheet for every relationship with a Working-time Arrangement
 *   in the period, clipped to the relationship's dates; a relationship whose Establishment has a
 *   calendar of its own belongs to that calendar's periods. Run by the calendar, the period roll and
 *   `openSheets`.
 * - `openSheets(ctx, { timePeriodId })`: the same on demand, under `huvela.time.close`.
 * - `openFinalSheet` / `revertFinalSheet`: a termination's off-cycle final sheet ending on the last
 *   day (the period's open sheet becomes it), and its undoing when the termination is cancelled
 *   before the sheet closed.
 * - `discardSheets`: a cancelled relationship's open sheets are discarded, with an audit event each.
 * - `openSheetRange(ctx, { relationshipId, date })` and `nextOpenSheet`: the open sheet containing a
 *   date, and the next one after it (where a Carried Difference goes).
 */
import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { relationshipSubject } from '../treatment/shared';
import { trackedRelationships } from './adapters';
import { type PeriodRow, calendarFor, ensurePeriod, findPeriod } from './calendars';
import { CLOSE_CAPABILITY, timePeriodKind } from './kinds';
import { worktimeTimeSheet } from './schema';
import { type SheetRow, isOpen, refuse, sheetSubject } from './shared';

/** The Establishment of a relationship's work setting on a date, or `null` when unknown. */
async function establishmentOn(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<Id | null> {
  const setting = await people(ctx).workSetting(ctx, { relationshipId, on });
  return setting === 'unknown' ? null : setting?.establishmentId ?? null;
}

/** The current, not discarded sheet of a relationship in a period. */
export async function currentSheet(ctx: OperationContext, relationshipId: Id, periodId: Id): Promise<SheetRow | null> {
  const [row] = await ctx.tx.select().from(worktimeTimeSheet)
    .where(and(
      eq(worktimeTimeSheet.organizationId, ctx.organization.id),
      eq(worktimeTimeSheet.relationshipId, relationshipId),
      eq(worktimeTimeSheet.periodId, periodId),
      eq(worktimeTimeSheet.isCurrent, true),
      inArray(worktimeTimeSheet.state, ['open', 'reviewed', 'closed']),
    ));
  return row ?? null;
}

/** Opens one sheet for a relationship in a period when it has none, clipped to its dates. */
async function openSheet(ctx: CommandContext, period: PeriodRow, relationshipId: Id, options: { endsOn?: LocalDate; final?: boolean } = {}): Promise<SheetRow | null> {
  if (await currentSheet(ctx, relationshipId, period.id)) return null;
  const subject = await relationshipSubject(ctx, relationshipId);
  const startsOn = LocalDate.max(period.startsOn, subject.start);
  const endsOn = options.endsOn ?? (subject.end === null ? period.endsOn : LocalDate.min(period.endsOn, subject.end));
  if (endsOn < startsOn) return null;
  const id = newId();
  const [row] = await ctx.tx.insert(worktimeTimeSheet).values({
    id,
    organizationId: ctx.organization.id,
    personId: subject.personId,
    relationshipId: subject.relationshipId,
    legalEntityId: subject.legalEntityId,
    establishmentId: await establishmentOn(ctx, relationshipId, startsOn),
    periodId: period.id,
    seriesId: id,
    sheetVersion: 1,
    isCurrent: true,
    startsOn,
    endsOn,
    state: 'open',
    workerResponse: 'pending',
    final: options.final ?? (subject.end !== null && subject.end <= period.endsOn),
  }).onConflictDoNothing().returning();
  if (!row) return null;
  await recordAuditEvent(ctx, {
    action: 'worktime.time_sheet.opened',
    subject: sheetSubject(row),
    changes: [{ table: worktimeTimeSheet, id: row.id, fields: [{ column: worktimeTimeSheet.startsOn, to: row.startsOn }, { column: worktimeTimeSheet.endsOn, to: row.endsOn }] }],
  });
  return row;
}

/** Opens the sheets of every tracked relationship of a period; returns how many it opened. */
export async function openPeriodSheets(ctx: CommandContext, period: PeriodRow): Promise<number> {
  const ids = await trackedRelationships(ctx, { legalEntityId: period.legalEntityId, from: period.startsOn, to: period.endsOn });
  let opened = 0;
  for (const relationshipId of ids) {
    const establishmentId = await establishmentOn(ctx, relationshipId, period.startsOn);
    if (period.establishmentId !== null && establishmentId !== period.establishmentId) continue;
    if (period.establishmentId === null) {
      // A relationship whose Establishment has a calendar of its own belongs to that calendar's periods.
      const calendar = await calendarFor(ctx, { legalEntityId: period.legalEntityId, establishmentId, date: period.startsOn });
      if (calendar && calendar.id !== period.calendarId) continue;
    }
    if (await openSheet(ctx, period, relationshipId)) opened += 1;
  }
  return opened;
}

export const openSheets = defineCommand('worktime.openSheets', async (ctx, input: { timePeriodId: Id }): Promise<{ opened: number }> => {
  if (!ctx.can(CLOSE_CAPABILITY)) throw refuse('no_access', 'close_required');
  const period = await findPeriod(ctx, input.timePeriodId);
  const opened = await openPeriodSheets(ctx, period);
  if (opened === 0) {
    await recordAuditEvent(ctx, { action: 'worktime.time_sheet.none_to_open', subject: { kind: timePeriodKind, id: period.id, legalEntityId: period.legalEntityId } });
  }
  return { opened };
});

/**
 * A termination's off-cycle final sheet: the open sheet of the period that contains the last day
 * ends on that day and is flagged `final`; it closes ahead of the cycle and its hand-off is the
 * final one. A sheet already closed is left as it is (a later write to it is a Period Impact).
 * Idempotent.
 */
export async function openFinalSheet(ctx: CommandContext, input: { relationshipId: Id; lastDay: LocalDate }): Promise<SheetRow | null> {
  const subject = await relationshipSubject(ctx, input.relationshipId);
  const establishmentId = await establishmentOn(ctx, input.relationshipId, input.lastDay);
  const calendar = await calendarFor(ctx, { legalEntityId: subject.legalEntityId, establishmentId, date: input.lastDay });
  if (!calendar) return null;
  const period = await ensurePeriod(ctx, calendar, input.lastDay);
  const existing = await currentSheet(ctx, input.relationshipId, period.id);
  if (!existing) return openSheet(ctx, period, input.relationshipId, { endsOn: input.lastDay, final: true });
  if (!isOpen(existing) || (existing.final && existing.endsOn === input.lastDay)) return existing;
  const [row] = await ctx.tx.update(worktimeTimeSheet)
    .set({ endsOn: input.lastDay, final: true, version: existing.version + 1 })
    .where(eq(worktimeTimeSheet.id, existing.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'worktime.time_sheet.made_final',
    subject: sheetSubject(existing),
    changes: [{ table: worktimeTimeSheet, id: existing.id, fields: [{ column: worktimeTimeSheet.endsOn, from: existing.endsOn, to: input.lastDay }, { column: worktimeTimeSheet.final, from: existing.final, to: true }] }],
  });
  // Later periods opened ahead of the termination have nothing left to close.
  await discardSheets(ctx, input.relationshipId, { after: input.lastDay });
  return row ?? existing;
}

/** A cancelled termination: the open final sheet goes back to the period's end. Idempotent. */
export async function revertFinalSheet(ctx: CommandContext, input: { relationshipId: Id }): Promise<void> {
  const rows = await ctx.tx.select().from(worktimeTimeSheet).where(and(
    eq(worktimeTimeSheet.organizationId, ctx.organization.id),
    eq(worktimeTimeSheet.relationshipId, input.relationshipId),
    eq(worktimeTimeSheet.isCurrent, true),
    eq(worktimeTimeSheet.final, true),
    inArray(worktimeTimeSheet.state, ['open', 'reviewed']),
  ));
  const subject = await relationshipSubject(ctx, input.relationshipId);
  for (const row of rows) {
    const period = await findPeriod(ctx, row.periodId);
    const endsOn = subject.end === null ? period.endsOn : LocalDate.min(period.endsOn, subject.end);
    const final = subject.end !== null && subject.end <= period.endsOn;
    if (endsOn === row.endsOn && final === row.final) continue;
    await ctx.tx.update(worktimeTimeSheet).set({ endsOn, final, version: row.version + 1 }).where(eq(worktimeTimeSheet.id, row.id));
    await recordAuditEvent(ctx, {
      action: 'worktime.time_sheet.final_reverted',
      subject: sheetSubject(row),
      changes: [{ table: worktimeTimeSheet, id: row.id, fields: [{ column: worktimeTimeSheet.endsOn, from: row.endsOn, to: endsOn }, { column: worktimeTimeSheet.final, from: row.final, to: final }] }],
    });
  }
}

/** Discards a relationship's open sheets (all, or those starting after a date), with an audit event each. */
export async function discardSheets(ctx: CommandContext, relationshipId: Id, options: { after?: LocalDate } = {}): Promise<number> {
  const rows = await ctx.tx.select().from(worktimeTimeSheet).where(and(
    eq(worktimeTimeSheet.organizationId, ctx.organization.id),
    eq(worktimeTimeSheet.relationshipId, relationshipId),
    eq(worktimeTimeSheet.isCurrent, true),
    inArray(worktimeTimeSheet.state, ['open', 'reviewed']),
  ));
  let discarded = 0;
  for (const row of rows) {
    if (options.after && row.startsOn <= options.after) continue;
    await ctx.tx.update(worktimeTimeSheet).set({ state: 'discarded', isCurrent: false, version: row.version + 1 }).where(eq(worktimeTimeSheet.id, row.id));
    await recordAuditEvent(ctx, {
      action: 'worktime.time_sheet.discarded',
      subject: sheetSubject(row),
      changes: [{ table: worktimeTimeSheet, id: row.id, fields: [{ column: worktimeTimeSheet.state, from: row.state, to: 'discarded' }] }],
    });
    discarded += 1;
  }
  return discarded;
}

/** The open (or reviewed) sheet of a relationship containing a date; `null` when the date is in no open sheet. */
export async function openSheetRange(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }): Promise<{ sheetId: Id; startsOn: LocalDate; endsOn: LocalDate } | null> {
  const [row] = await ctx.tx.select({ id: worktimeTimeSheet.id, startsOn: worktimeTimeSheet.startsOn, endsOn: worktimeTimeSheet.endsOn }).from(worktimeTimeSheet)
    .where(and(
      eq(worktimeTimeSheet.organizationId, ctx.organization.id),
      eq(worktimeTimeSheet.relationshipId, input.relationshipId),
      eq(worktimeTimeSheet.isCurrent, true),
      inArray(worktimeTimeSheet.state, ['open', 'reviewed']),
      lte(worktimeTimeSheet.startsOn, input.date),
      gte(worktimeTimeSheet.endsOn, input.date),
    ))
    .orderBy(desc(worktimeTimeSheet.startsOn))
    .limit(1);
  return row ? { sheetId: row.id, startsOn: row.startsOn, endsOn: row.endsOn } : null;
}

/** The next open sheet of a relationship starting on or after a date (where a Carried Difference goes). */
export async function nextOpenSheet(ctx: OperationContext, relationshipId: Id, from: LocalDate): Promise<SheetRow | null> {
  const [row] = await ctx.tx.select().from(worktimeTimeSheet)
    .where(and(
      eq(worktimeTimeSheet.organizationId, ctx.organization.id),
      eq(worktimeTimeSheet.relationshipId, relationshipId),
      eq(worktimeTimeSheet.isCurrent, true),
      inArray(worktimeTimeSheet.state, ['open', 'reviewed']),
      gte(worktimeTimeSheet.startsOn, from),
    ))
    .orderBy(asc(worktimeTimeSheet.startsOn))
    .limit(1);
  return row ?? null;
}
