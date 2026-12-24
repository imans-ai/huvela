/**
 * Reads of the `treatment` group.
 *
 * Stable reads other groups bind to (no access projection: the caller decided access for its own
 * subject, as the people area's stable reads):
 * - `treatmentInputs(ctx, { relationshipIds, from, to })`: what the calculation applies (effective
 *   marks stage): applied inclusions, disregards and pairing hints, applied Justifications and
 *   Declared Time, by Operational Day.
 * - `openTreatmentItems(ctx, { relationshipIds, from, to })`: what blocks a Time Sheet's closing:
 *   requests waiting (`requested`, `needs_revision`, `approved` not yet applied), Declared Time
 *   waiting and open Contests.
 *
 * Lens reads (through the access module; a row whose `time` fields the viewer may not read is left
 * out and counted in `hidden`, so a screen says so):
 * - `myTreatments(ctx, { relationshipId? })`: the worker's requests, Declared Time and Contests.
 * - `adjustmentContext(ctx, { relationshipId?, day })`: what the worker's form needs to fix a day.
 * - `teamTreatmentQueue(ctx, {})`: the manager's queue: what current reports asked that waits on
 *   their line manager.
 * - `treatmentRequests(ctx, { state?, from?, to?, legalEntityId? })`: every request, Declared Time
 *   and Contest in a time specialist's population.
 */
import { type SQL, and, desc, eq, gte, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type CatalogLabels, catalogItems } from '../../../kernel/catalog';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type Instant, LocalDate, type LocalTime, type TimeZone } from '../../../kernel/time';
import { punches } from '../../timeclock';
import { justificationReason } from './catalogs';
import { blocksClosing } from './domain/requests';
import { contestKind, declaredTimeKind, treatmentRequestKind } from './kinds';
import {
  type Deviation, type Disposition, type MarkDirection, worktimeContest, worktimeDeclaredTime,
  worktimeJustification, worktimeTreatmentOperation, worktimeTreatmentRequest,
} from './schema';
import { VIEW_CAPABILITY, refusal } from './shared';
import { type ContestView, type DeclaredTimeView, type TreatmentRequestView, contestView, declaredView, namesOf, requestViews } from './views';

interface RangeInput {
  readonly relationshipIds: readonly Id[];
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** An applied inclusion: a mark that was not recorded, source "included". */
export interface IncludedMark {
  readonly operationId: Id;
  readonly requestId: Id;
  readonly relationshipId: Id;
  readonly operationalDay: LocalDate;
  readonly instant: Instant;
  readonly timeZone: TimeZone;
  readonly direction: MarkDirection | null;
  readonly reasonCode: string | null;
}

/** An applied `disregard`: the original punch is kept and excluded from calculation. */
export interface DisregardedMark {
  readonly operationId: Id;
  readonly requestId: Id;
  readonly relationshipId: Id;
  readonly operationalDay: LocalDate;
  readonly journalId: Id;
  readonly reasonCode: string | null;
}

/** An applied `pair` hint: a direction or the Operational Day of an original punch; never a new instant. */
export interface PairingHint {
  readonly operationId: Id;
  readonly relationshipId: Id;
  readonly journalId: Id;
  readonly direction: MarkDirection | null;
  readonly pairDay: LocalDate | null;
}

export interface AppliedJustification {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly operationalDay: LocalDate;
  readonly deviation: Deviation;
  readonly reasonCode: string;
  readonly disposition: Disposition;
  readonly seconds: number | null;
}

export interface AppliedDeclaredTime {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly operationalDay: LocalDate;
  readonly startsAt: Instant;
  readonly endsAt: Instant;
  readonly timeZone: TimeZone;
  readonly reasonCode: string;
}

export interface TreatmentInputs {
  readonly included: readonly IncludedMark[];
  readonly disregarded: readonly DisregardedMark[];
  readonly pairings: readonly PairingHint[];
  readonly justifications: readonly AppliedJustification[];
  readonly declared: readonly AppliedDeclaredTime[];
  /** Every applied operation id and Declared Time id, for a Day Result's manifest. */
  readonly ids: readonly Id[];
}

/** What the calculation applies to the days `[from, to]` (both inclusive). Stable read; no access projection. */
export const treatmentInputs = defineQuery('worktime.treatmentInputs', async (ctx, input: RangeInput): Promise<TreatmentInputs> => {
  const ids = [...new Set(input.relationshipIds)];
  if (ids.length === 0) return { included: [], disregarded: [], pairings: [], justifications: [], declared: [], ids: [] };
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const operations = await ctx.tx.select().from(worktimeTreatmentOperation)
    .where(and(
      eq(worktimeTreatmentOperation.organizationId, ctx.organization.id),
      inArray(worktimeTreatmentOperation.relationshipId, ids),
      gte(worktimeTreatmentOperation.operationalDay, from),
      lte(worktimeTreatmentOperation.operationalDay, to),
      isNotNull(worktimeTreatmentOperation.appliedAt),
    ));
  const justifications = await ctx.tx.select().from(worktimeJustification)
    .where(and(
      eq(worktimeJustification.organizationId, ctx.organization.id),
      inArray(worktimeJustification.relationshipId, ids),
      gte(worktimeJustification.operationalDay, from),
      lte(worktimeJustification.operationalDay, to),
      isNotNull(worktimeJustification.appliedAt),
    ));
  const declared = await ctx.tx.select().from(worktimeDeclaredTime)
    .where(and(
      eq(worktimeDeclaredTime.organizationId, ctx.organization.id),
      inArray(worktimeDeclaredTime.relationshipId, ids),
      gte(worktimeDeclaredTime.operationalDay, from),
      lte(worktimeDeclaredTime.operationalDay, to),
      eq(worktimeDeclaredTime.state, 'applied'),
    ));
  const included: IncludedMark[] = [];
  const disregarded: DisregardedMark[] = [];
  const pairings: PairingHint[] = [];
  for (const operation of operations) {
    if (operation.kind === 'include' && operation.instant && operation.timeZone) {
      included.push({
        operationId: operation.id,
        requestId: operation.requestId,
        relationshipId: operation.relationshipId,
        operationalDay: operation.operationalDay,
        instant: operation.instant,
        timeZone: operation.timeZone,
        direction: operation.direction,
        reasonCode: operation.reasonCode,
      });
    }
    else if (operation.kind === 'disregard' && operation.targetJournalId) {
      disregarded.push({
        operationId: operation.id,
        requestId: operation.requestId,
        relationshipId: operation.relationshipId,
        operationalDay: operation.operationalDay,
        journalId: operation.targetJournalId,
        reasonCode: operation.reasonCode,
      });
    }
    else if (operation.kind === 'pair' && operation.targetJournalId) {
      pairings.push({ operationId: operation.id, relationshipId: operation.relationshipId, journalId: operation.targetJournalId, direction: operation.direction, pairDay: operation.pairDay });
    }
  }
  return {
    included,
    disregarded,
    pairings,
    justifications: justifications.map(row => ({
      id: row.id,
      relationshipId: row.relationshipId,
      operationalDay: row.operationalDay,
      deviation: row.deviation,
      reasonCode: row.reasonCode,
      disposition: row.disposition,
      seconds: row.seconds,
    })),
    declared: declared.map(row => ({
      id: row.id,
      relationshipId: row.relationshipId,
      operationalDay: row.operationalDay,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      timeZone: row.timeZone,
      reasonCode: row.reasonCode,
    })),
    ids: [...operations.map(row => row.id), ...justifications.map(row => row.id), ...declared.map(row => row.id)],
  };
});

export interface OpenTreatmentItem {
  readonly kind: 'request' | 'declared_time' | 'contest';
  readonly id: Id;
  readonly relationshipId: Id;
  readonly operationalDay: LocalDate | null;
  /** For a Contest of a statement: the Time Sheet contested. */
  readonly sheetId: Id | null;
}

/** What blocks closing in `[from, to]`: waiting requests and Declared Time, open Contests. Stable read. */
export const openTreatmentItems = defineQuery('worktime.openTreatmentItems', async (ctx, input: RangeInput): Promise<readonly OpenTreatmentItem[]> => {
  const ids = [...new Set(input.relationshipIds)];
  if (ids.length === 0) return [];
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const requests = await ctx.tx.select({ id: worktimeTreatmentRequest.id, relationshipId: worktimeTreatmentRequest.relationshipId, day: worktimeTreatmentRequest.operationalDay, state: worktimeTreatmentRequest.state })
    .from(worktimeTreatmentRequest)
    .where(and(
      eq(worktimeTreatmentRequest.organizationId, ctx.organization.id),
      inArray(worktimeTreatmentRequest.relationshipId, ids),
      gte(worktimeTreatmentRequest.operationalDay, from),
      lte(worktimeTreatmentRequest.operationalDay, to),
      inArray(worktimeTreatmentRequest.state, ['requested', 'needs_revision', 'approved']),
    ));
  const declared = await ctx.tx.select({ id: worktimeDeclaredTime.id, relationshipId: worktimeDeclaredTime.relationshipId, day: worktimeDeclaredTime.operationalDay })
    .from(worktimeDeclaredTime)
    .where(and(
      eq(worktimeDeclaredTime.organizationId, ctx.organization.id),
      inArray(worktimeDeclaredTime.relationshipId, ids),
      gte(worktimeDeclaredTime.operationalDay, from),
      lte(worktimeDeclaredTime.operationalDay, to),
      eq(worktimeDeclaredTime.state, 'requested'),
    ));
  const contests = await ctx.tx.select().from(worktimeContest)
    .where(and(
      eq(worktimeContest.organizationId, ctx.organization.id),
      inArray(worktimeContest.relationshipId, ids),
      eq(worktimeContest.state, 'open'),
      or(isNull(worktimeContest.operationalDay), and(gte(worktimeContest.operationalDay, from), lte(worktimeContest.operationalDay, to))),
    ));
  return [
    ...requests.filter(row => blocksClosing(row.state)).map(row => ({ kind: 'request' as const, id: row.id, relationshipId: row.relationshipId, operationalDay: row.day, sheetId: null })),
    ...declared.map(row => ({ kind: 'declared_time' as const, id: row.id, relationshipId: row.relationshipId, operationalDay: row.day, sheetId: null })),
    ...contests.map(row => ({
      kind: 'contest' as const,
      id: row.id,
      relationshipId: row.relationshipId,
      operationalDay: row.operationalDay,
      sheetId: row.target === 'statement' ? row.targetId : null,
    })),
  ];
});

// ---------------------------------------------------------------------------------------------
// Lens reads

export interface TreatmentLists {
  readonly requests: readonly TreatmentRequestView[];
  readonly declared: readonly DeclaredTimeView[];
  readonly contests: readonly ContestView[];
  /** Rows of the viewer's population whose time records their access does not include. */
  readonly hidden: number;
}

interface ListFilters {
  readonly request?: SQL | undefined;
  readonly declared?: SQL | undefined;
  /** `null`: the lens reads no Contests. */
  readonly contest?: SQL | undefined | null;
}

interface Visible {
  readonly ids: Id[];
  readonly hidden: number;
}

/** What a lens may read: its capability, and whether only the worker's own rows (no Grant) count. */
interface LensRead {
  readonly capability: PermissionCode;
  readonly selfOnly: boolean;
  readonly limit: number;
}

/** The ids of rows the viewer reads, through the access module, and how many were left out for hidden fields. */
function visible(rows: readonly { id: Id; accessHidden: readonly string[] }[]): Visible {
  return { ids: rows.filter(row => row.accessHidden.length === 0).map(row => row.id), hidden: rows.filter(row => row.accessHidden.length > 0).length };
}

async function visibleRequests(ctx: OperationContext, lens: LensRead, filter: SQL | undefined): Promise<Visible> {
  const table = worktimeTreatmentRequest;
  return visible(await readWithAccess(ctx, {
    capability: lens.capability,
    subjectKind: treatmentRequestKind,
    subject: { person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId },
    tables: table,
    selfOnly: lens.selfOnly,
    query: ({ where, select }) => ctx.tx.select({ id: table.id, operationalDay: table.operationalDay, ...select }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), filter, where))
      .orderBy(desc(table.operationalDay), desc(table.createdAt))
      .limit(lens.limit),
  }));
}

async function visibleDeclared(ctx: OperationContext, lens: LensRead, filter: SQL | undefined): Promise<Visible> {
  const table = worktimeDeclaredTime;
  return visible(await readWithAccess(ctx, {
    capability: lens.capability,
    subjectKind: declaredTimeKind,
    subject: { person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId },
    tables: table,
    selfOnly: lens.selfOnly,
    query: ({ where, select }) => ctx.tx.select({ id: table.id, operationalDay: table.operationalDay, ...select }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), filter, where))
      .orderBy(desc(table.operationalDay), desc(table.createdAt))
      .limit(lens.limit),
  }));
}

async function visibleContests(ctx: OperationContext, lens: LensRead, filter: SQL | undefined): Promise<Visible> {
  const table = worktimeContest;
  return visible(await readWithAccess(ctx, {
    capability: lens.capability,
    subjectKind: contestKind,
    subject: { person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId },
    tables: table,
    selfOnly: lens.selfOnly,
    query: ({ where, select }) => ctx.tx.select({ id: table.id, text: table.text, ...select }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), filter, where))
      .orderBy(desc(table.openedAt))
      .limit(lens.limit),
  }));
}

/** The three lists a lens reads, newest day first. */
async function lists(ctx: OperationContext, lens: LensRead, filters: ListFilters): Promise<TreatmentLists> {
  const requests = await visibleRequests(ctx, lens, filters.request);
  const declared = await visibleDeclared(ctx, lens, filters.declared);
  const contests = filters.contest === null ? { ids: [], hidden: 0 } : await visibleContests(ctx, lens, filters.contest);
  const org = ctx.organization.id;
  const requestRows = requests.ids.length === 0
    ? []
    : await ctx.tx.select().from(worktimeTreatmentRequest)
        .where(and(eq(worktimeTreatmentRequest.organizationId, org), inArray(worktimeTreatmentRequest.id, requests.ids)))
        .orderBy(desc(worktimeTreatmentRequest.operationalDay), desc(worktimeTreatmentRequest.createdAt));
  const declaredRows = declared.ids.length === 0
    ? []
    : await ctx.tx.select().from(worktimeDeclaredTime)
        .where(and(eq(worktimeDeclaredTime.organizationId, org), inArray(worktimeDeclaredTime.id, declared.ids)))
        .orderBy(desc(worktimeDeclaredTime.operationalDay), desc(worktimeDeclaredTime.createdAt));
  const contestRows = contests.ids.length === 0
    ? []
    : await ctx.tx.select().from(worktimeContest)
        .where(and(eq(worktimeContest.organizationId, org), inArray(worktimeContest.id, contests.ids)))
        .orderBy(desc(worktimeContest.openedAt));
  const names = await namesOf(ctx, [...declaredRows.flatMap(row => [row.personId, row.requesterPersonId]), ...contestRows.map(row => row.personId)]);
  return {
    requests: await requestViews(ctx, requestRows),
    declared: declaredRows.map(row => declaredView(row, names)),
    contests: contestRows.map(row => contestView(row, names)),
    hidden: requests.hidden + declared.hidden + contests.hidden,
  };
}

const NOTHING: TreatmentLists = { requests: [], declared: [], contests: [], hidden: 0 };

/** The worker's own requests, Declared Time and Contests (one relationship, or all of theirs). */
export const myTreatments = defineQuery('worktime.myTreatments', async (ctx, input: { relationshipId?: Id }): Promise<TreatmentLists & { linked: boolean }> => {
  const me = await linkedPersonOf(ctx);
  if (me === null) return { linked: false, ...NOTHING };
  const own = input.relationshipId;
  const found = await lists(ctx, { capability: 'huvela.self.use', selfOnly: true, limit: 200 }, {
    request: and(eq(worktimeTreatmentRequest.personId, me), own ? eq(worktimeTreatmentRequest.relationshipId, own) : undefined),
    declared: and(eq(worktimeDeclaredTime.personId, me), own ? eq(worktimeDeclaredTime.relationshipId, own) : undefined),
    contest: and(eq(worktimeContest.personId, me), own ? eq(worktimeContest.relationshipId, own) : undefined),
  });
  return { linked: true, ...found };
});

export interface AdjustmentMark {
  readonly journalId: Id;
  readonly punchedAt: Instant;
  readonly localDate: LocalDate;
  readonly localTime: LocalTime;
  readonly timeZone: TimeZone;
}

export interface AdjustmentReason {
  readonly code: string;
  readonly labels: CatalogLabels;
  readonly labelKey: string | null;
}

export interface AdjustmentContext {
  readonly relationshipId: Id;
  readonly day: LocalDate;
  /** The zone of the day's marks, `null` when there are none (the form uses the viewer's). */
  readonly timeZone: TimeZone | null;
  /** The marks of the day and its neighbours, to name one to disregard or pair. */
  readonly marks: readonly AdjustmentMark[];
  /** The requests already on the day, which a new one would supersede while they wait. */
  readonly open: readonly TreatmentRequestView[];
  readonly reasons: readonly AdjustmentReason[];
}

/**
 * What the worker's form needs to fix one of their days: the marks of the day and its neighbours,
 * the requests already on it, and the justification reasons offered on the day.
 */
export const adjustmentContext = defineQuery('worktime.adjustmentContext', async (ctx, input: { relationshipId?: Id; day: LocalDate }): Promise<AdjustmentContext> => {
  const me = await linkedPersonOf(ctx);
  if (me === null) throw refusal('no_access', 'not_linked');
  const day = LocalDate.parse(input.day);
  const own = await people(ctx).relationshipsOf(ctx, { personId: me, on: day });
  const relationship = input.relationshipId ? own.find(item => item.relationshipId === input.relationshipId) : own.length === 1 ? own[0] : undefined;
  if (!relationship) throw refusal('invalid_input', input.relationshipId ? 'relationship_not_found' : 'choose_relationship', 'relationshipId');
  const found = await lists(ctx, { capability: 'huvela.self.use', selfOnly: true, limit: 50 }, {
    request: and(eq(worktimeTreatmentRequest.relationshipId, relationship.relationshipId), eq(worktimeTreatmentRequest.operationalDay, day)),
    declared: and(eq(worktimeDeclaredTime.relationshipId, relationship.relationshipId), eq(worktimeDeclaredTime.operationalDay, day)),
    contest: and(eq(worktimeContest.relationshipId, relationship.relationshipId), eq(worktimeContest.operationalDay, day)),
  });
  // The self rule decided access above (the lists read the worker's own rows); the punches are their own marks.
  const marks = await punches(ctx, { relationshipIds: [relationship.relationshipId], from: LocalDate.addDays(day, -1), to: LocalDate.addDays(day, 1) });
  const reasons = await catalogItems(ctx, { kind: justificationReason.key, on: day, legalEntityId: relationship.legalEntityId });
  return {
    relationshipId: relationship.relationshipId,
    day,
    timeZone: marks[0]?.timeZone ?? null,
    marks: marks.map(mark => ({ journalId: mark.journalId, punchedAt: mark.punchedAt, localDate: mark.localDate, localTime: mark.localTime, timeZone: mark.timeZone })),
    open: found.requests.filter(request => request.state !== 'superseded'),
    reasons: reasons.items.map(item => ({ code: item.code, labels: item.labels, labelKey: item.labelKey })),
  };
});

/**
 * The manager's queue: what current reports asked that waits on their line manager (a worker's own
 * Treatment Request or Declared Time), newest day first. A manager's own requests go to their
 * manager and never appear here; a Contest goes to HR.
 */
export const teamTreatmentQueue = defineQuery('worktime.teamTreatmentQueue', async (ctx, _input: Record<string, never>): Promise<TreatmentLists> => {
  const me = await linkedPersonOf(ctx);
  if (me === null) return NOTHING;
  const found = await lists(ctx, { capability: 'huvela.team.use', selfOnly: false, limit: 200 }, {
    request: and(eq(worktimeTreatmentRequest.state, 'requested'), eq(worktimeTreatmentRequest.origin, 'worker')),
    declared: and(eq(worktimeDeclaredTime.state, 'requested'), eq(worktimeDeclaredTime.origin, 'worker')),
    contest: null,
  });
  return {
    requests: found.requests.filter(request => request.personId !== me),
    declared: found.declared.filter(item => item.personId !== me),
    contests: [],
    hidden: found.hidden,
  };
});

export interface RequestFilters {
  readonly state?: 'open' | 'closed' | 'all';
  readonly from?: LocalDate;
  readonly to?: LocalDate;
  readonly legalEntityId?: Id;
}

const OPEN_REQUESTS = ['draft', 'requested', 'needs_revision', 'approved'] as const;
const CLOSED_REQUESTS = ['applied', 'rejected', 'withdrawn', 'superseded'] as const;

/** Every request, Declared Time and Contest in a time specialist's population (open by default). */
export const treatmentRequests = defineQuery('worktime.treatmentRequests', async (ctx, input: RequestFilters): Promise<TreatmentLists> => {
  const state = input.state ?? 'open';
  const from = input.from ? LocalDate.parse(input.from) : undefined;
  const to = input.to ? LocalDate.parse(input.to) : undefined;
  return lists(ctx, { capability: VIEW_CAPABILITY, selfOnly: false, limit: 500 }, {
    request: and(
      state === 'open' ? inArray(worktimeTreatmentRequest.state, [...OPEN_REQUESTS]) : state === 'closed' ? inArray(worktimeTreatmentRequest.state, [...CLOSED_REQUESTS]) : undefined,
      from ? gte(worktimeTreatmentRequest.operationalDay, from) : undefined,
      to ? lte(worktimeTreatmentRequest.operationalDay, to) : undefined,
      input.legalEntityId ? eq(worktimeTreatmentRequest.legalEntityId, input.legalEntityId) : undefined,
    ),
    declared: and(
      state === 'open' ? eq(worktimeDeclaredTime.state, 'requested') : state === 'closed' ? inArray(worktimeDeclaredTime.state, ['applied', 'rejected', 'withdrawn']) : undefined,
      from ? gte(worktimeDeclaredTime.operationalDay, from) : undefined,
      to ? lte(worktimeDeclaredTime.operationalDay, to) : undefined,
      input.legalEntityId ? eq(worktimeDeclaredTime.legalEntityId, input.legalEntityId) : undefined,
    ),
    contest: and(
      state === 'open' ? eq(worktimeContest.state, 'open') : state === 'closed' ? inArray(worktimeContest.state, ['upheld', 'partly_upheld', 'dismissed', 'withdrawn']) : undefined,
      from ? or(isNull(worktimeContest.operationalDay), gte(worktimeContest.operationalDay, from)) : undefined,
      to ? or(isNull(worktimeContest.operationalDay), lte(worktimeContest.operationalDay, to)) : undefined,
      input.legalEntityId ? eq(worktimeContest.legalEntityId, input.legalEntityId) : undefined,
    ),
  });
});
