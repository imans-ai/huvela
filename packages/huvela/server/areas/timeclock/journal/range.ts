/**
 * The Recorder Journal as an administrator reads it ("`timeclock` server entry point": `journal`),
 * and the one reader the raw marks export shares. The rows of a Recorder over a range of local
 * dates come through the access module under `huvela.timeclock.manage`, so a mark of a person
 * outside the reader's population is left out (and counted, never named) and the access log records
 * who read whose marks. A Recorder's own events have no person: they are the Recorder's and are
 * read without a projection, as are the imported marks no relationship matched yet (they belong to
 * no known person; the attribution inbox shows them too). Once attributed, a mark is the
 * relationship's and is left out for a reader whose population does not cover it.
 */
import { and, asc, count, eq, gt, gte, isNull, lte, notExists, or } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { timeclockPunchAttribution } from '../files/schema';
import { type RecorderRow, type RecorderView, findRecorder, recorderView } from '../recorders/recorders';
import type { PunchAnnotation } from './domain/annotations';
import { type Collector, type JournalKind, type Transport, timeclockJournal } from './schema';

/** One record of a journal as the specialist sees it: the mark and its place in both chains' payload, never the capture evidence. */
export interface JournalLine {
  readonly id: Id;
  readonly sequence: number;
  readonly kind: JournalKind;
  readonly recordedAt: string;
  readonly punchedAt: string | null;
  readonly localDate: string | null;
  readonly localTime: string | null;
  readonly timeZone: string | null;
  readonly offsetSeconds: number | null;
  readonly collector: Collector | null;
  readonly transport: Transport | null;
  readonly online: boolean | null;
  readonly workerScheme: string | null;
  readonly workerValue: string | null;
  readonly relationshipId: Id | null;
  readonly annotations: readonly PunchAnnotation[];
  readonly evidenceCommitment: string | null;
  readonly prevHash: string;
  readonly hash: string;
}

export interface JournalRange {
  readonly lines: readonly JournalLine[];
  /** Records of people outside the reader's population in the range, left out. */
  readonly withheld: number;
  /** The sequence to continue after when `limit` cut the page; `null` at the end. */
  readonly nextAfter: number | null;
}

const SELECTION = {
  id: timeclockJournal.id,
  sequence: timeclockJournal.sequence,
  kind: timeclockJournal.kind,
  recordedAt: timeclockJournal.recordedAt,
  punchedAt: timeclockJournal.punchedAt,
  localDate: timeclockJournal.localDate,
  localTime: timeclockJournal.localTime,
  timeZone: timeclockJournal.timeZone,
  offsetSeconds: timeclockJournal.offsetSeconds,
  collector: timeclockJournal.collector,
  transport: timeclockJournal.transport,
  online: timeclockJournal.online,
  workerScheme: timeclockJournal.workerScheme,
  workerValue: timeclockJournal.workerValue,
  relationshipId: timeclockJournal.relationshipId,
  annotations: timeclockJournal.annotations,
  evidenceCommitment: timeclockJournal.evidenceCommitment,
  prevHash: timeclockJournal.prevHash,
  hash: timeclockJournal.hash,
};

type Selected = { [K in keyof typeof SELECTION]?: unknown };

const line = (row: Selected): JournalLine => ({
  id: row.id as Id,
  sequence: row.sequence as number,
  kind: row.kind as JournalKind,
  recordedAt: row.recordedAt as string,
  punchedAt: (row.punchedAt as string | null | undefined) ?? null,
  localDate: (row.localDate as string | null | undefined) ?? null,
  localTime: (row.localTime as string | null | undefined) ?? null,
  timeZone: (row.timeZone as string | null | undefined) ?? null,
  offsetSeconds: (row.offsetSeconds as number | null | undefined) ?? null,
  collector: (row.collector as Collector | null | undefined) ?? null,
  transport: (row.transport as Transport | null | undefined) ?? null,
  online: (row.online as boolean | null | undefined) ?? null,
  workerScheme: (row.workerScheme as string | null | undefined) ?? null,
  workerValue: (row.workerValue as string | null | undefined) ?? null,
  relationshipId: (row.relationshipId as Id | null | undefined) ?? null,
  annotations: (row.annotations as readonly PunchAnnotation[] | null | undefined) ?? [],
  evidenceCommitment: (row.evidenceCommitment as string | null | undefined) ?? null,
  prevHash: row.prevHash as string,
  hash: row.hash as string,
});

/**
 * A Recorder's records whose local date is in `[from, to]` (a record without a date, a Recorder's
 * own event, is always in), oldest sequence first, `limit` at a time after `afterSequence`.
 */
export async function readJournalRange(ctx: OperationContext, recorder: RecorderRow, input: {
  readonly from: LocalDate | null;
  readonly to: LocalDate | null;
  readonly afterSequence?: number;
  readonly limit?: number;
}): Promise<JournalRange> {
  const dates = [
    input.from === null ? undefined : gte(timeclockJournal.localDate, input.from),
    input.to === null ? undefined : lte(timeclockJournal.localDate, input.to),
  ].filter(item => item !== undefined);
  const inRange = and(
    eq(timeclockJournal.organizationId, ctx.organization.id),
    eq(timeclockJournal.recorderId, recorder.id),
    dates.length === 0 ? undefined : or(isNull(timeclockJournal.localDate), and(...dates)),
    input.afterSequence === undefined ? undefined : gt(timeclockJournal.sequence, input.afterSequence),
  );
  const [totals] = await ctx.tx.select({ total: count() }).from(timeclockJournal).where(inRange);
  const rows = await readWithAccess(ctx, {
    capability: 'huvela.timeclock.manage',
    subjectKind: 'timeclock_journal_entry',
    subject: { person: timeclockJournal.personId, relationship: timeclockJournal.relationshipId, legalEntity: timeclockJournal.legalEntityId },
    tables: timeclockJournal,
    describe: { recorderId: recorder.id, from: input.from, to: input.to },
    query: ({ where, select }) => ctx.tx.select({ ...SELECTION, ...select }).from(timeclockJournal)
      .where(and(inRange, where))
      .orderBy(asc(timeclockJournal.sequence)),
  });
  const events = await ctx.tx.select(SELECTION).from(timeclockJournal)
    .where(and(inRange, isNull(timeclockJournal.personId), notExists(ctx.tx.select({ id: timeclockPunchAttribution.id }).from(timeclockPunchAttribution)
      .where(and(eq(timeclockPunchAttribution.organizationId, timeclockJournal.organizationId), eq(timeclockPunchAttribution.journalId, timeclockJournal.id))))));
  const reached = new Set(rows.map(row => row.id));
  const all = [...rows, ...events.filter(row => !reached.has(row.id))].sort((a, b) => (a.sequence as number) - (b.sequence as number)).map(line);
  const page = input.limit === undefined ? all : all.slice(0, input.limit);
  const last = page.at(-1);
  return {
    lines: page,
    withheld: (totals?.total ?? 0) - all.length,
    nextAfter: input.limit !== undefined && all.length > input.limit && last ? last.sequence : null,
  };
}

export interface JournalView extends JournalRange {
  readonly recorder: RecorderView;
}

/** A Recorder's journal over a range of local dates, a page at a time (`/huvela/time/recorders`). */
export const journal = defineQuery('timeclock.journal', async (ctx, input: {
  recorderId: Id;
  from?: LocalDate;
  to?: LocalDate;
  afterSequence?: number;
  limit?: number;
}): Promise<JournalView> => {
  const recorder = await findRecorder(ctx, input.recorderId);
  const limit = Math.min(Math.max(input.limit ?? 100, 1), 500);
  const range = await readJournalRange(ctx, recorder, {
    from: input.from === undefined ? null : LocalDate.parse(input.from),
    to: input.to === undefined ? null : LocalDate.parse(input.to),
    limit,
    ...(input.afterSequence === undefined ? {} : { afterSequence: input.afterSequence }),
  });
  return { ...range, recorder: await recorderView(ctx, recorder, today(ctx.clock, TimeZone.utc)) };
});
