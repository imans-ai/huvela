/**
 * Reads of the journal group.
 *
 * - `myTime(ctx, { relationshipId? })`: the punch page (`/huvela/me/time`): the server clock, the
 *   person's relationships that track time with their legal zone and Recorder label, today's marks
 *   and the receipts of the last 48 hours of the selected one. Self only, through the access module.
 * - `myPunches(ctx, { relationshipId?, before?, limit? })`: my marks with their receipts, newest first,
 *   by page (`/huvela/me/time/receipts`).
 * - `receipt(ctx, { journalId })`: the receipt of one of my marks.
 * - `receiptsSince(ctx, { relationshipId, since })`: my receipts from an instant on (at least the
 *   last 48 hours must stay reachable: arts. 79 and 80 of Portaria MTP 671/2021).
 * - `punches(ctx, { relationshipIds, from, to })`: the stable read `worktime` binds to: journal
 *   punches of relationships by local date, with their Recorder classification. Like the people
 *   area's stable reads it runs no access projection: the caller decided access for its own subject.
 */
import { type SQL, and, desc, eq, gte, inArray, lt, lte } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { Duration } from '../../../kernel/quantities';
import { Instant, LocalDate, type LocalTime, type TimeZone } from '../../../kernel/time';
import { type PersonRelationship, relationshipsOf, traits } from '../../people';
import { currentPunchPolicy } from '../capture/policies';
import { attributedMarks } from '../files/attribution';
import type { PunchMethod } from '../capture/schema';
import { type RecorderRow, classificationInfo, recorderPolicy } from '../recorders/recorders';
import { timeclockRecorder } from '../recorders/schema';
import type { PunchAnnotation } from './domain/annotations';
import type { JournalRow } from './append';
import { legalPlace } from './punch';
import { type Collector, type Direction, type Transport, timeclockJournal } from './schema';
import { type ReceiptView, receiptsOf } from './views';

/** How far back the punch page lists receipts without asking (arts. 79 and 80: at least 48 hours). */
export const RECENT_RECEIPTS = Duration.hours(48);

const RECEIPT_COLUMNS = {
  id: timeclockJournal.id,
  recorderId: timeclockJournal.recorderId,
  relationshipId: timeclockJournal.relationshipId,
  personId: timeclockJournal.personId,
  legalEntityId: timeclockJournal.legalEntityId,
  sequence: timeclockJournal.sequence,
  hash: timeclockJournal.hash,
  prevHash: timeclockJournal.prevHash,
  recordedAt: timeclockJournal.recordedAt,
  punchedAt: timeclockJournal.punchedAt,
  localDate: timeclockJournal.localDate,
  localTime: timeclockJournal.localTime,
  timeZone: timeclockJournal.timeZone,
  offsetSeconds: timeclockJournal.offsetSeconds,
  collector: timeclockJournal.collector,
  transport: timeclockJournal.transport,
  online: timeclockJournal.online,
  declaredDirection: timeclockJournal.declaredDirection,
  annotations: timeclockJournal.annotations,
  evidenceCommitment: timeclockJournal.evidenceCommitment,
  workerScheme: timeclockJournal.workerScheme,
  workerValue: timeclockJournal.workerValue,
};

type ReceiptRow = Pick<JournalRow, keyof typeof RECEIPT_COLUMNS>;

/** The person's own punches matching `filter`, through the self rule, newest first. */
async function myRows(ctx: OperationContext, filter: SQL, limit: number): Promise<ReceiptRow[]> {
  const rows = await readWithAccess(ctx, {
    capability: 'huvela.self.use',
    subjectKind: 'timeclock_journal_entry',
    subject: { person: timeclockJournal.personId, relationship: timeclockJournal.relationshipId, legalEntity: timeclockJournal.legalEntityId },
    tables: timeclockJournal,
    selfOnly: true,
    query: ({ where, select }) => ctx.tx.select({ ...RECEIPT_COLUMNS, ...select }).from(timeclockJournal)
      .where(and(eq(timeclockJournal.organizationId, ctx.organization.id), eq(timeclockJournal.kind, 'punch'), filter, where))
      .orderBy(desc(timeclockJournal.punchedAt), desc(timeclockJournal.sequence))
      .limit(limit),
  });
  // A self read lets every `time` field through; a field the rule removed reads as `null`.
  return rows.map(row => ({
    ...Object.fromEntries(Object.keys(RECEIPT_COLUMNS).map(key => [key, (row as Record<string, unknown>)[key] ?? null])),
    id: row.id,
  }) as unknown as ReceiptRow);
}

async function recordersOf(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, RecorderRow>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(timeclockRecorder)
    .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), inArray(timeclockRecorder.id, [...new Set(ids)])));
  return new Map(rows.map(row => [row.id, row]));
}

export async function receiptsFor(ctx: OperationContext, rows: readonly ReceiptRow[]): Promise<ReceiptView[]> {
  const recorders = await recordersOf(ctx, rows.map(row => row.recorderId));
  return receiptsOf(ctx, { rows, recorders });
}

export interface MyTimeRelationship {
  readonly id: Id;
  readonly legalEntityName: string;
  readonly registrationNumber: string | null;
  /** The legal zone of a punch made now, and the local date there. */
  readonly timeZone: TimeZone;
  readonly localDate: LocalDate;
  /** The label the receipt will carry (the Recorder's classification), before the first punch too. */
  readonly recorderClassification: { readonly labelKey: string; readonly formal: boolean; readonly receiptNoticeKey: string } | null;
  /** The methods the Establishment's Punch Policy offers. */
  readonly methods: readonly PunchMethod[];
  /** The notice to show before a position is asked for; `null` when location is off. */
  readonly locationNotice: string | null;
  readonly asksLocation: boolean;
}

export interface MyTimeView {
  /** `false` when the session is not linked to a person: the page explains instead of failing. */
  readonly linked: boolean;
  readonly serverNow: Instant;
  /** Whether the session may punch (`huvela.timeclock.punch`). */
  readonly canPunch: boolean;
  readonly relationships: readonly MyTimeRelationship[];
  /** The relationship shown; `null` when the person has none that tracks time. */
  readonly selectedId: Id | null;
  /** Today's marks of the selected relationship, oldest first. */
  readonly today: readonly ReceiptView[];
  /** Receipts of the last 48 hours, newest first. */
  readonly recent: readonly ReceiptView[];
  /** Instant before which `myPunches` continues the list. */
  readonly olderBefore: Instant | null;
}

async function trackingRelationships(ctx: OperationContext, personId: Id): Promise<{ relationship: PersonRelationship; view: MyTimeRelationship }[]> {
  const now = ctx.clock.now();
  const found: { relationship: PersonRelationship; view: MyTimeRelationship }[] = [];
  for (const item of await relationshipsOf(ctx, { personId })) {
    if (item.recordState !== 'confirmed') continue;
    const entity = await getLegalEntity(ctx, { id: item.legalEntityId });
    const entityDate = Instant.inZone(now, entity.timeZone).date;
    if (item.start > entityDate || (item.end !== null && item.end < entityDate)) continue;
    if (!(await traits(ctx, { relationshipId: item.id, date: entityDate })).tracksTime) continue;
    const place = await legalPlace(ctx, { relationshipId: item.id, legalEntityId: item.legalEntityId, at: now });
    const policy = await recorderPolicy(ctx, { legalEntityId: item.legalEntityId, on: place.date });
    const punchPolicy = await currentPunchPolicy(ctx, { establishmentId: place.establishmentId });
    const info = classificationInfo(policy, policy.newBuiltinClassification());
    found.push({
      relationship: item,
      view: {
        id: item.id,
        legalEntityName: entity.displayName,
        registrationNumber: item.registrationNumber,
        timeZone: place.zone,
        localDate: place.date,
        recorderClassification: info === null ? null : { labelKey: info.labelKey, formal: info.formal, receiptNoticeKey: info.receiptNoticeKey },
        methods: punchPolicy.methods,
        locationNotice: punchPolicy.location === 'off' ? null : punchPolicy.noticeText,
        asksLocation: punchPolicy.location !== 'off',
      },
    });
  }
  return found;
}

/** The punch page: the server clock, my relationships, today's marks and the last 48 hours of receipts. */
export const myTime = defineQuery('timeclock.myTime', async (ctx, input: { relationshipId?: Id }): Promise<MyTimeView> => {
  const personId = await linkedPersonOf(ctx);
  const now = ctx.clock.now();
  const canPunch = ctx.can('huvela.timeclock.punch');
  if (personId === null) return { linked: false, serverNow: now, canPunch, relationships: [], selectedId: null, today: [], recent: [], olderBefore: null };
  const relationships = await trackingRelationships(ctx, personId);
  const selected = relationships.find(item => item.view.id === input.relationshipId) ?? relationships[0] ?? null;
  if (selected === null) {
    return { linked: true, serverNow: now, canPunch, relationships: [], selectedId: null, today: [], recent: [], olderBefore: null };
  }
  const since = Instant.minus(now, RECENT_RECEIPTS);
  const rows = await myRows(ctx, and(eq(timeclockJournal.relationshipId, selected.view.id), gte(timeclockJournal.punchedAt, since))!, 500);
  const recent = await receiptsFor(ctx, rows);
  const today = recent.filter(item => item.localDate === selected.view.localDate).reverse();
  return {
    linked: true,
    serverNow: now,
    canPunch,
    relationships: relationships.map(item => item.view),
    selectedId: selected.view.id,
    today,
    recent,
    olderBefore: since,
  };
});

/** My marks with their receipts, newest first, a page at a time (`before` continues from the last one shown); empty for a session linked to no Person. */
export const myPunches = defineQuery('timeclock.myPunches', async (ctx, input: { relationshipId?: Id; before?: Instant; limit?: number }): Promise<{
  readonly items: readonly ReceiptView[];
  readonly nextBefore: Instant | null;
}> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return { items: [], nextBefore: null };
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const filters: SQL[] = [eq(timeclockJournal.personId, personId)];
  if (input.relationshipId) filters.push(eq(timeclockJournal.relationshipId, input.relationshipId));
  if (input.before) filters.push(lt(timeclockJournal.punchedAt, input.before));
  const rows = await myRows(ctx, and(...filters)!, limit + 1);
  const page = rows.slice(0, limit);
  const items = await receiptsFor(ctx, page);
  const last = page.at(-1);
  return { items, nextBefore: rows.length > limit && last?.punchedAt ? last.punchedAt : null };
});

/** The receipt of one of my marks. Someone else's mark is `not_found`, as if it did not exist. */
export const receipt = defineQuery('timeclock.receipt', async (ctx, input: { journalId: Id }): Promise<ReceiptView> => {
  const [row] = await myRows(ctx, eq(timeclockJournal.id, input.journalId), 1);
  const [found] = row ? await receiptsFor(ctx, [row]) : [];
  if (!found) throw new HuvelaError('not_found', { params: { subject: 'timeclock_journal_entry' }, message: 'timeclock: no such punch among yours' });
  return found;
});

/** My receipts of one relationship from an instant on, newest first. */
export const receiptsSince = defineQuery('timeclock.receiptsSince', async (ctx, input: { relationshipId: Id; since: Instant }): Promise<readonly ReceiptView[]> => {
  const rows = await myRows(ctx, and(eq(timeclockJournal.relationshipId, input.relationshipId), gte(timeclockJournal.punchedAt, input.since))!, 500);
  return receiptsFor(ctx, rows);
});

/** One mark as `worktime` reads it: what was recorded, never how it is interpreted. */
export interface PunchMark {
  readonly journalId: Id;
  readonly recorderId: Id;
  readonly recorderName?: string;
  readonly relationshipId: Id;
  readonly punchedAt: Instant;
  readonly recordedAt: Instant;
  readonly localDate: LocalDate;
  readonly localTime: LocalTime;
  readonly timeZone: TimeZone;
  readonly collector: Collector | null;
  readonly transport: Transport | null;
  readonly online: boolean;
  readonly declaredDirection: Direction | null;
  readonly annotations: readonly PunchAnnotation[];
  /** The Recorder's classification code (`managerial`, `rep_c`), `null` under a pack without one. */
  readonly classification: string | null;
}

/**
 * The punches of relationships whose local date is in `[from, to]` (both inclusive), by
 * relationship and instant: the marks journalled with the relationship, and the imported marks
 * attributed to it later from the attribution inbox (with the local date and time of the
 * relationship's legal zone the attribution kept; the latest attribution of a mark wins).
 */
export const punches = defineQuery('timeclock.punches', async (ctx, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<readonly PunchMark[]> => {
  if (input.relationshipIds.length === 0) return [];
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const selection = { journal: timeclockJournal, classification: timeclockRecorder.classification, recorderName: timeclockRecorder.name };
  const joined = () => ctx.tx.select(selection).from(timeclockJournal)
    .innerJoin(timeclockRecorder, and(eq(timeclockRecorder.organizationId, timeclockJournal.organizationId), eq(timeclockRecorder.id, timeclockJournal.recorderId)));
  const rows = await joined()
    .where(and(
      eq(timeclockJournal.organizationId, ctx.organization.id),
      eq(timeclockJournal.kind, 'punch'),
      inArray(timeclockJournal.relationshipId, [...new Set(input.relationshipIds)]),
      gte(timeclockJournal.localDate, from),
      lte(timeclockJournal.localDate, to),
    ));
  const attributed = await attributedMarks(ctx, { relationshipIds: input.relationshipIds, from, to });
  const imported = attributed.length === 0
    ? []
    : await joined().where(and(eq(timeclockJournal.organizationId, ctx.organization.id), inArray(timeclockJournal.id, attributed.map(item => item.journalId))));
  const marks: PunchMark[] = [];
  const push = ({ journal, classification, recorderName }: typeof rows[number], place: { relationshipId: Id; localDate: LocalDate; localTime: LocalTime; timeZone: TimeZone }) => {
    if (journal.punchedAt === null) return;
    marks.push({
      journalId: journal.id,
      recorderId: journal.recorderId,
      recorderName,
      relationshipId: place.relationshipId,
      punchedAt: journal.punchedAt,
      recordedAt: journal.recordedAt,
      localDate: place.localDate,
      localTime: place.localTime,
      timeZone: place.timeZone,
      collector: journal.collector,
      transport: journal.transport,
      online: journal.online ?? true,
      declaredDirection: journal.declaredDirection,
      annotations: journal.annotations ?? [],
      classification,
    });
  };
  for (const row of rows) {
    const { journal } = row;
    if (journal.relationshipId === null || journal.localDate === null || journal.localTime === null || journal.timeZone === null) continue;
    push(row, { relationshipId: journal.relationshipId, localDate: journal.localDate, localTime: journal.localTime, timeZone: journal.timeZone });
  }
  const placeOf = new Map(attributed.map(item => [item.journalId, item]));
  for (const row of imported) {
    const { journal } = row;
    const place = placeOf.get(journal.id);
    if (place && journal.relationshipId === null) push(row, place);
  }
  return marks.sort((a, b) => a.relationshipId.localeCompare(b.relationshipId) || Instant.compare(a.punchedAt, b.punchedAt) || a.journalId.localeCompare(b.journalId));
});
