/**
 * What the group lets others read about base pay.
 *
 * Stable reads for other areas' entry points (payroll's Input Source, compensation's `payFacts`,
 * benefits' transport share, obligations' admission facts), each batched: `basePay`,
 * `basePaySegments`, `payFacts`, `floorStatus`. Like the `people` area's `facts`, they run no
 * access projection: the calling area decides access for its own subject and never serves them
 * through a route as they are.
 *
 * Screens, through the access module with the relationship as subject (a manager sees nothing of
 * pay, the person sees their own):
 * - `payOf`: the Person Record tab **Pay** (history of every relationship's base pay), under
 *   `huvela.pay.view` and a Grant with `compensation`.
 * - `myPay`: "My pay", under `huvela.pay.view_own` and the self rule only (workers only).
 */
import { type SQL, and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Money } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import type { TimelineReading } from '../../../kernel/timeline';
import type { PayUnit } from './domain/base-pay';
import { type FloorStatus, uncheckedFloor } from './domain/floor';
import { type BasePayFact, entryOf, readBasePay } from './fact-group';
import { floorOf } from './floor-check';
import { payBaseKind, payToday } from './kinds';
import { payBase, paySchedule, paySubject } from './schema';
import { subjectsOf } from './subjects';
import { basePayTimeline } from './timelines';

// ---------------------------------------------------------------------------------------------
// Stable reads for other areas

/** Base pay of one relationship on a date: `known` with its row, or `unknown` with where it starts. */
export const basePay = defineQuery('pay.basePay', async (ctx, input: { relationshipId: Id; date: LocalDate; asKnownAt?: Instant }): Promise<TimelineReading<BasePayFact>> => {
  const readings = await readBasePay(ctx, { relationshipIds: [input.relationshipId], date: LocalDate.parse(input.date), ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
  return readings.get(input.relationshipId) ?? { state: 'unknown', timeline: basePayTimeline.name, subjectId: input.relationshipId, knownFrom: null };
});

/** Base pay of many relationships on a date. */
export const basePayMany = defineQuery('pay.basePayMany', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, TimelineReading<BasePayFact>>> =>
  readBasePay(ctx, { relationshipIds: input.relationshipIds, date: LocalDate.parse(input.date), ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) }));

/** One dated segment of base pay: a row's value over the part of the window it covers. */
export interface BasePaySegment {
  readonly from: LocalDate;
  /** The last day the value holds inside the window, inclusive. */
  readonly to: LocalDate;
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit;
  readonly unitDescription: string | null;
  readonly payScheduleId: Id;
  /** The Timeline row, for a Period Lock or a Movement's "based on". */
  readonly rowId: Id;
  readonly movementId: Id | null;
  readonly importRunId: Id | null;
  /** The days of the window the segment covers (dated segments and day counts, never prorated amounts). */
  readonly days: number;
}

/**
 * The dated segments of base pay of many relationships over a window (both days included), as
 * known now or at an instant: what payroll's Input Source sends as `pay.base_segment` and what
 * compensation's Reference Pay reads. A relationship with nothing recorded has no segment; a gap
 * stays a gap.
 */
export const basePaySegments = defineQuery('pay.basePaySegments', async (ctx, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, readonly BasePaySegment[]>> => {
  const from = LocalDate.parse(input.from);
  const to = LocalDate.parse(input.to);
  const out = new Map<Id, BasePaySegment[]>();
  for (const relationshipId of [...new Set(input.relationshipIds)]) {
    const history = await basePayTimeline.history(ctx, { subjectId: relationshipId, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
    const segments: BasePaySegment[] = [];
    for (const raw of history.rows) {
      const entry = entryOf(raw as Parameters<typeof entryOf>[0]);
      const last = entry.to === null ? to : LocalDate.min(to, LocalDate.addDays(entry.to, -1));
      const first = LocalDate.max(from, entry.from);
      if (LocalDate.compare(first, last) > 0) continue;
      segments.push({
        from: first,
        to: last,
        amount: entry.value.amount,
        currency: entry.value.currency,
        payUnit: entry.value.payUnit,
        unitDescription: entry.value.unitDescription,
        payScheduleId: entry.value.payScheduleId!,
        rowId: entry.id,
        movementId: entry.origin?.movementId ?? null,
        importRunId: entry.origin?.importRunId ?? null,
        days: LocalDate.daysBetween(first, last) + 1,
      });
    }
    out.set(relationshipId, segments);
  }
  return out;
});

/**
 * The floor status of many relationships' base pay on a date, for worklists and for payroll's
 * blocking findings (the refusal itself lives in the fact group's validation): `below`,
 * `at_or_above`, `needs_review` or `not_checked` with its reason. A relationship with no base pay
 * on the date has no entry. No access projection, like the other stable reads: the caller decides
 * access for its own subject.
 */
export const floorStatus = defineQuery('pay.floorStatus', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate }): Promise<ReadonlyMap<Id, FloorStatus>> => {
  const date = LocalDate.parse(input.date);
  const readings = await readBasePay(ctx, { relationshipIds: input.relationshipIds, date });
  const subjects = await subjectsOf(ctx, input.relationshipIds);
  const countries = new Map<Id, string>();
  const out = new Map<Id, FloorStatus>();
  for (const [relationshipId, reading] of readings) {
    if (reading.state !== 'known') continue;
    const subject = subjects.get(relationshipId);
    if (!subject) {
      out.set(relationshipId, uncheckedFloor(reading.value.amount));
      continue;
    }
    if (!countries.has(subject.legalEntityId)) countries.set(subject.legalEntityId, (await getLegalEntity(ctx, { id: subject.legalEntityId })).country);
    out.set(relationshipId, await floorOf(ctx, { relationshipId, country: countries.get(subject.legalEntityId)!, date, value: reading.value }));
  }
  return out;
});

// ---------------------------------------------------------------------------------------------
// Screens

/** One believed row of a relationship's base pay history, as a screen shows it. */
export interface BasePayEntry {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly from: LocalDate;
  /** The last day, inclusive; `null` while open. */
  readonly to: LocalDate | null;
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit;
  readonly unitDescription: string | null;
  readonly payScheduleId: Id;
  readonly payScheduleName: string;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  /** `movement` or `import`: where the value came from. */
  readonly origin: 'movement' | 'import' | 'none';
  readonly movementId: Id | null;
  readonly current: boolean;
  readonly future: boolean;
}

/** What a screen receives: the entries it may see, and whether some fields were held back. */
export interface PayView {
  readonly personId: Id;
  readonly relationships: readonly {
    readonly relationshipId: Id;
    readonly legalEntityId: Id;
    readonly legalEntityName: string;
    readonly current: BasePayEntry | null;
    readonly history: readonly BasePayEntry[];
  }[];
  /** Fields the viewer's rule does not cover (the amount, for a viewer without `compensation`). */
  readonly hidden: readonly string[];
}

interface HistoryRow {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly baseAmount: string | null;
  readonly baseCurrency: string | null;
  readonly payUnit: PayUnit;
  readonly unitDescription: string | null;
  readonly payScheduleId: Id;
  readonly payScheduleName: string;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly movementId: Id | null;
  readonly importRunId: Id | null;
}

const subject = { person: paySubject.personId, relationship: paySubject.relationshipId, legalEntity: paySubject.legalEntityId };

/** The believed base pay rows of the subjects matching `where`, newest first, through the access module. */
async function readHistory(ctx: OperationContext, request: { capability: PermissionCode; selfOnly: boolean; where: SQL; describe: { personId: Id } }) {
  return readWithAccess<HistoryRow>(ctx, {
    capability: request.capability,
    subjectKind: payBaseKind,
    subject,
    selfOnly: request.selfOnly,
    tables: [payBase, paySubject],
    fields: { payScheduleName: [] },
    describe: request.describe,
    query: ({ where, select }) => ctx.tx.select({
      id: payBase.id,
      relationshipId: paySubject.relationshipId,
      legalEntityId: paySubject.legalEntityId,
      validFrom: payBase.validFrom,
      validTo: payBase.validTo,
      baseAmount: payBase.baseAmount,
      baseCurrency: payBase.baseCurrency,
      payUnit: payBase.payUnit,
      unitDescription: payBase.unitDescription,
      payScheduleId: payBase.payScheduleId,
      payScheduleName: paySchedule.name,
      kind: payBase.kind,
      reason: payBase.reason,
      movementId: payBase.movementId,
      importRunId: payBase.importRunId,
      ...select,
    })
      .from(payBase)
      .innerJoin(paySubject, and(eq(paySubject.organizationId, payBase.organizationId), eq(paySubject.relationshipId, payBase.subjectId)))
      .innerJoin(paySchedule, and(eq(paySchedule.organizationId, payBase.organizationId), eq(paySchedule.id, payBase.payScheduleId)))
      .where(and(eq(payBase.organizationId, ctx.organization.id), isNull(payBase.supersededAt), request.where, where))
      .orderBy(asc(paySubject.relationshipId), asc(payBase.validFrom)) as unknown as Promise<readonly HistoryRow[]>,
  });
}

/** Builds the view from the projected rows: per relationship, the current row and the history, newest first. */
async function viewOf(ctx: OperationContext, personId: Id, rows: Awaited<ReturnType<typeof readHistory>>): Promise<PayView> {
  const today = payToday(ctx);
  const hidden = new Set<string>();
  const byRelationship = new Map<Id, BasePayEntry[]>();
  for (const row of rows) {
    for (const field of row.accessHidden) hidden.add(field);
    if (!row.relationshipId || !row.legalEntityId || !row.validFrom || !row.payUnit || !row.payScheduleId) continue;
    const from = row.validFrom;
    const to = row.validTo ? LocalDate.addDays(row.validTo, -1) : null;
    const entry: BasePayEntry = {
      id: row.id,
      relationshipId: row.relationshipId,
      legalEntityId: row.legalEntityId,
      from,
      to,
      amount: row.baseAmount && row.baseCurrency ? Money.parse(row.baseAmount, row.baseCurrency).toDecimalString() : row.baseAmount ?? null,
      currency: row.baseCurrency ?? null,
      payUnit: row.payUnit,
      unitDescription: row.unitDescription ?? null,
      payScheduleId: row.payScheduleId,
      payScheduleName: row.payScheduleName ?? '',
      kind: row.kind ?? 'change',
      reason: row.reason ?? null,
      origin: row.movementId ? 'movement' : row.importRunId ? 'import' : 'none',
      movementId: row.movementId ?? null,
      current: LocalDate.compare(from, today) <= 0 && (to === null || LocalDate.compare(today, to) <= 0),
      future: LocalDate.compare(from, today) > 0,
    };
    byRelationship.set(row.relationshipId, [...(byRelationship.get(row.relationshipId) ?? []), entry]);
  }
  const names = new Map<Id, string>();
  const relationships = [];
  for (const [relationshipId, entries] of byRelationship) {
    const legalEntityId = entries[0]!.legalEntityId;
    if (!names.has(legalEntityId)) names.set(legalEntityId, (await getLegalEntity(ctx, { id: legalEntityId })).displayName);
    relationships.push({
      relationshipId,
      legalEntityId,
      legalEntityName: names.get(legalEntityId)!,
      current: entries.find(entry => entry.current) ?? null,
      history: [...entries].reverse(),
    });
  }
  return { personId, relationships, hidden: [...hidden] };
}

/** The Pay tab of a Person Record: base pay of every relationship the viewer reaches, with history. */
export const payOf = defineQuery('pay.payOf', async (ctx, input: { personId: Id }): Promise<PayView> => {
  const rows = await readHistory(ctx, {
    capability: 'huvela.pay.view',
    selfOnly: false,
    where: eq(paySubject.personId, input.personId),
    describe: { personId: input.personId },
  });
  return viewOf(ctx, input.personId, rows);
});

/** "My pay": the person's own base pay, and whether the user is linked to a Person at all. */
export interface MyPayView {
  readonly linked: boolean;
  readonly relationships: PayView['relationships'];
  readonly hidden: readonly string[];
}

/**
 * "My pay": the signed-in person's own base pay with its history, under the self rule only. A user
 * linked to no Person gets `linked: false`. Former workers keep it.
 */
export const myPay = defineQuery('pay.myPay', async (ctx, _input: Record<string, never>): Promise<MyPayView> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return { linked: false, relationships: [], hidden: [] };
  const rows = await readHistory(ctx, {
    capability: 'huvela.pay.view_own',
    selfOnly: true,
    where: eq(paySubject.personId, personId),
    describe: { personId },
  });
  const view = await viewOf(ctx, personId, rows);
  return { linked: true, relationships: view.relationships, hidden: view.hidden };
});

/** Which of the relationships have any base pay row (the people area's "is pay recorded"). */
export const hasBasePay = defineQuery('pay.hasBasePay', async (ctx, relationshipIds: readonly Id[]): Promise<ReadonlySet<Id>> => {
  if (relationshipIds.length === 0) return new Set();
  const rows = await ctx.tx.select({ id: payBase.subjectId }).from(payBase)
    .where(and(eq(payBase.organizationId, ctx.organization.id), inArray(payBase.subjectId, [...relationshipIds]), isNull(payBase.supersededAt)));
  return new Set(rows.map(row => row.id));
});
