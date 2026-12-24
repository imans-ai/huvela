/**
 * Acquisition completeness ("`timeclock` server entry point" `acquisition`): whether the marks of
 * each Recorder of an Establishment have arrived for each day of a range. A built-in Recorder
 * receives its marks as they are made (`direct`). An external one is complete on a day when an
 * imported file covers it, no number of the clock's own sequence is missing around it and no mark
 * of it waits in the attribution inbox. `worktime` reads it before closing a sheet; the Recorders
 * page shows it. Counts only, no person: Host Permission `huvela.timeclock.manage`.
 */
import { and, asc, eq, gte, inArray, isNotNull, lte, ne } from 'drizzle-orm';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate, today } from '../../../kernel/time';
import { timeclockJournal } from '../journal/schema';
import { type RecorderKind, timeclockRecorder } from '../recorders/schema';
import { timeclockPunchAttribution } from './schema';
import { importedFilesOf, recorderZone } from './imports';

/** At most this many days are read at once. */
export const MAX_ACQUISITION_DAYS = 62;

/**
 * `complete`: everything expected arrived; `waiting`: arrived, but marks wait for an attribution;
 * `gap`: no imported file covers the day, or the clock's numbers skip around it; `not_due`: today
 * or later, with no file yet; `direct`: a built-in Recorder, whose marks arrive as they are made.
 */
export type AcquisitionState = 'complete' | 'waiting' | 'gap' | 'not_due' | 'direct';

export interface AcquisitionDay {
  readonly date: LocalDate;
  readonly state: AcquisitionState;
  readonly marks: number;
  readonly unattributed: number;
}

/** Numbers of the clock's own sequence that never arrived, between two records that did. */
export interface SequenceGap {
  readonly after: number;
  readonly before: number;
  readonly missing: number;
  readonly from: Instant | null;
  readonly to: Instant | null;
}

export interface RecorderAcquisition {
  readonly recorder: { readonly id: Id; readonly name: string; readonly kind: RecorderKind; readonly establishmentId: Id | null; readonly classification: string | null };
  /** The last day an imported file covers; `null` for a built-in Recorder or before any import. */
  readonly coveredThrough: LocalDate | null;
  readonly lastImportAt: Instant | null;
  readonly pendingImports: number;
  readonly failedImports: number;
  readonly sequenceGaps: readonly SequenceGap[];
  readonly days: readonly AcquisitionDay[];
  /** No day of the range is a `gap` or `waiting`. */
  readonly complete: boolean;
}

export interface AcquisitionView {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly recorders: readonly RecorderAcquisition[];
  readonly complete: boolean;
  /** Days of the range, over every Recorder, that are a `gap`. */
  readonly gaps: number;
}

function daysOf(from: LocalDate, to: LocalDate): LocalDate[] {
  const days: LocalDate[] = [];
  for (let date = from; date <= to; date = LocalDate.addDays(date, 1)) days.push(date);
  return days;
}

/** The acquisition of the Recorders of an Establishment, or of one Recorder, day by day over `[from, to]`. */
export const acquisition = defineQuery('timeclock.acquisition', async (ctx, input: { establishmentId?: Id; recorderId?: Id; from: LocalDate; to: LocalDate }): Promise<AcquisitionView> => {
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  if (LocalDate.compare(from, to) > 0 || LocalDate.daysBetween(from, to) >= MAX_ACQUISITION_DAYS) {
    throw new HuvelaError('invalid_input', {
      i18nKey: 'huvela.timeclock.files.errors.acquisition_range',
      params: { days: MAX_ACQUISITION_DAYS },
      message: 'timeclock acquisition: a range of 1 to 62 days',
      details: { rule: 'acquisition_range', issues: [{ path: ['to'], code: 'acquisition_range', message: 'huvela.timeclock.files.errors.acquisition_range' }] },
    });
  }
  if (!input.establishmentId && !input.recorderId) {
    throw new HuvelaError('invalid_input', { i18nKey: 'huvela.timeclock.files.errors.acquisition_scope', message: 'timeclock acquisition: an Establishment or a Recorder', details: { rule: 'acquisition_scope' } });
  }
  const recorders = await ctx.tx.select().from(timeclockRecorder).where(and(
    eq(timeclockRecorder.organizationId, ctx.organization.id),
    ne(timeclockRecorder.state, 'closed'),
    input.recorderId ? eq(timeclockRecorder.id, input.recorderId) : undefined,
    input.establishmentId ? eq(timeclockRecorder.establishmentId, input.establishmentId) : undefined,
  )).orderBy(asc(timeclockRecorder.name), asc(timeclockRecorder.id));
  if (input.recorderId && recorders.length === 0) throw new HuvelaError('not_found', { params: { subject: 'timeclock_recorder' }, message: 'timeclock: no such Recorder' });

  const files = await importedFilesOf(ctx, recorders.filter(item => item.kind !== 'builtin').map(item => item.id));
  const days = daysOf(from, to);
  const result: RecorderAcquisition[] = [];
  for (const recorder of recorders) {
    const zone = await recorderZone(ctx, recorder, to);
    const marks = await ctx.tx.select({ id: timeclockJournal.id, localDate: timeclockJournal.localDate, relationshipId: timeclockJournal.relationshipId }).from(timeclockJournal).where(and(
      eq(timeclockJournal.organizationId, ctx.organization.id),
      eq(timeclockJournal.recorderId, recorder.id),
      eq(timeclockJournal.kind, 'punch'),
      gte(timeclockJournal.localDate, from),
      lte(timeclockJournal.localDate, to),
    ));
    const unmatchedIds = marks.filter(mark => mark.relationshipId === null).map(mark => mark.id);
    const attributed = new Set<Id>();
    if (unmatchedIds.length > 0) {
      const rows = await ctx.tx.select({ journalId: timeclockPunchAttribution.journalId }).from(timeclockPunchAttribution)
        .where(and(eq(timeclockPunchAttribution.organizationId, ctx.organization.id), inArray(timeclockPunchAttribution.journalId, unmatchedIds)));
      for (const row of rows) attributed.add(row.journalId);
    }
    const perDay = new Map<LocalDate, { marks: number; unattributed: number }>();
    for (const mark of marks) {
      const count = perDay.get(mark.localDate!) ?? { marks: 0, unattributed: 0 };
      count.marks += 1;
      if (mark.relationshipId === null && !attributed.has(mark.id)) count.unattributed += 1;
      perDay.set(mark.localDate!, count);
    }
    const view = { id: recorder.id, name: recorder.name, kind: recorder.kind, establishmentId: recorder.establishmentId, classification: recorder.classification };
    if (recorder.kind === 'builtin') {
      result.push({
        recorder: view,
        coveredThrough: null,
        lastImportAt: null,
        pendingImports: 0,
        failedImports: 0,
        sequenceGaps: [],
        days: days.map((date): AcquisitionDay => ({ date, state: 'direct', marks: perDay.get(date)?.marks ?? 0, unattributed: 0 })),
        complete: true,
      });
      continue;
    }
    const own = files.filter(item => item.file.recorderId === recorder.id);
    const imported = own.filter(item => item.imported.state === 'imported');
    const gaps = await sequenceGaps(ctx, recorder.id);
    const dayOf = (instant: Instant | null) => (instant === null ? null : Instant.inZone(instant, zone).date);
    const placeToday = today(ctx.clock, zone);
    const states = days.map((date): AcquisitionDay => {
      const count = perDay.get(date) ?? { marks: 0, unattributed: 0 };
      const covered = imported.some(item => item.file.fileFrom <= date && date <= item.file.fileTo);
      const skipped = gaps.some((gap) => {
        const start = dayOf(gap.from);
        const end = dayOf(gap.to);
        return (start === null || start <= date) && (end === null || date <= end);
      });
      let state: AcquisitionState = 'complete';
      if (!covered) state = date >= placeToday ? 'not_due' : 'gap';
      else if (skipped) state = 'gap';
      else if (count.unattributed > 0) state = 'waiting';
      return { date, state, marks: count.marks, unattributed: count.unattributed };
    });
    const coveredThrough = imported.reduce<LocalDate | null>((latest, item) => (latest === null || item.file.fileTo > latest ? item.file.fileTo : latest), null);
    const lastImportAt = imported.reduce<Instant | null>((latest, item) => {
      const ended = item.imported.endedAt;
      return ended !== null && (latest === null || Instant.isAfter(ended, latest)) ? ended : latest;
    }, null);
    result.push({
      recorder: view,
      coveredThrough,
      lastImportAt,
      pendingImports: own.filter(item => item.imported.state === 'queued').length,
      failedImports: own.filter(item => item.imported.state === 'failed').length,
      sequenceGaps: gaps,
      days: states,
      complete: states.every(day => day.state !== 'gap' && day.state !== 'waiting'),
    });
  }
  return {
    from,
    to,
    recorders: result,
    complete: result.every(item => item.complete),
    gaps: result.reduce((sum, item) => sum + item.days.filter(day => day.state === 'gap').length, 0),
  };
});

/** The numbers of a Recorder's own (foreign) sequence that never arrived, with the instants of the records around each gap. */
async function sequenceGaps(ctx: OperationContext, recorderId: Id): Promise<SequenceGap[]> {
  const rows = await ctx.tx.select({ sequence: timeclockJournal.foreignSequence, punchedAt: timeclockJournal.punchedAt, payload: timeclockJournal.payload }).from(timeclockJournal)
    .where(and(eq(timeclockJournal.organizationId, ctx.organization.id), eq(timeclockJournal.recorderId, recorderId), isNotNull(timeclockJournal.foreignSequence)))
    .orderBy(asc(timeclockJournal.foreignSequence));
  const instantOf = (row: (typeof rows)[number]): Instant | null => {
    if (row.punchedAt !== null) return row.punchedAt;
    const occurred = row.payload?.occurredAt;
    return typeof occurred === 'string' ? Instant.parse(occurred) : null;
  };
  const gaps: SequenceGap[] = [];
  for (let index = 1; index < rows.length; index += 1) {
    const previous = rows[index - 1]!;
    const next = rows[index]!;
    if (next.sequence! - previous.sequence! <= 1) continue;
    gaps.push({ after: previous.sequence!, before: next.sequence!, missing: next.sequence! - previous.sequence! - 1, from: instantOf(previous), to: instantOf(next) });
  }
  return gaps;
}
