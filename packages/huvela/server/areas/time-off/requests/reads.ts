/**
 * The group's reads, the lenses of the For me and My team pages, each through
 * the access module:
 *
 * - `myTimeOff`: for each of the viewer's active relationships, the balance by type with what must
 *   be used by when, the types they may request or give notice of, upcoming and past absences, and
 *   their requests. A viewer with no linked Person gets `linked: false` (the page shows "nothing for
 *   you here").
 * - `previewRequest`: what the request form shows live while it is filled in: the quantity counted
 *   in the type's unit (with "assumed" when no work pattern answered), the balance before and after
 *   it, and who else is away; a refused period comes back as the rule's copy key rather than an
 *   error. It asks for the same authority as sending the request.
 * - `requestDetail`: one request with its periods, its approval trail, its phase and what the viewer
 *   may do with it.
 * - `teamTimeOff`: for a manager, who of their current reports is away in a range and which
 *   requests wait: the manager's reach over `time` is this projection, with the reporting-line
 *   rule's classes.
 * - `coverage`: who else under the same manager is away (and, for a manager or HR, has a request
 *   pending) in a range.
 *
 * The type of an absence or a request is shown only through its `shown_*` copy, which exists when
 * the type's manager visibility is `category` (as the absence core does), unless the reader holds
 * `health_occupational` for the record. A colleague sees dates only.
 */
import { type SQL, and, desc, eq, getTableColumns, inArray } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type CaseTrailView, caseTrail } from '../../../kernel/approvals';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, type LocalTime, TimeZone, today } from '../../../kernel/time';
import { type AwayEntry, type TypeFacts, type TypeName, away, typeFacts, typesOffered } from '../entitlements/absence-core';
import { type Lens, LENS_CAPABILITY, REQUEST, VIEW } from '../entitlements/access';
import { type TypeBalanceView, balancesFor } from '../entitlements/balances';
import { Quantity } from '../entitlements/domain/quantity';
import type { DayPart, Unit } from '../entitlements/domain/units';
import { type RelationshipAnchors, anchorsOf } from '../entitlements/lots';
import { checkDraw } from '../entitlements/reservations';
import {
  type CheckedPeriods, type PeriodInput, type PeriodRow, type RequestRow, actingFor, checkPeriods, firstDay, lastDay, needsVacationProgramming, relationshipFor,
} from './common';
import { type Phase, cancellableOn, may, phaseOf } from './domain/lifecycle';
import { refuse } from './errors';
import { requestKind } from './kinds';
import { timeOffRequest, timeOffRequestPeriod } from './schema';

const HORIZON_DAYS = 365;
const RECENT_REQUESTS = 50;
const TEAM_WINDOW_DAYS = 28;
const LONGEST_TEAM_RANGE = 120;

// ---------------------------------------------------------------------------------------------
// Shapes

export interface RequestableType {
  readonly code: string;
  readonly name: TypeName;
  readonly category: string;
  readonly unit: Unit;
  /** `request` goes to an approver; `notice` is recorded at once and confirmed by HR. */
  readonly mode: 'request' | 'notice';
  readonly partialDays: boolean;
  readonly evidence: 'none' | 'optional' | 'required';
}

export interface AbsenceItem {
  readonly absenceId: Id;
  /** `null` when the reader may see dates only. */
  readonly type: TypeName | null;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly coverage: 'full_day' | 'partial';
  readonly dayPart: DayPart;
  readonly startTime: LocalTime | null;
  readonly endTime: LocalTime | null;
  readonly state: 'reported' | 'confirmed';
}

export interface RequestSummary {
  readonly id: Id;
  readonly number: string;
  readonly kind: RequestRow['kind'];
  readonly state: RequestRow['state'];
  readonly phase: Phase | null;
  /** `null` when the reader may see dates only. */
  readonly type: TypeName | null;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly quantity: string;
  readonly unit: Unit;
  readonly quantityAssumed: boolean;
  readonly requestedBy: RequestRow['requestedBy'];
  readonly version: number;
}

export interface MyRelationshipTimeOff {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly balances: readonly TypeBalanceView[];
  readonly types: readonly RequestableType[];
  readonly upcoming: readonly AbsenceItem[];
  readonly past: readonly AbsenceItem[];
  readonly requests: readonly RequestSummary[];
}

export interface MyTimeOffView {
  readonly linked: boolean;
  readonly today: LocalDate;
  readonly relationships: readonly MyRelationshipTimeOff[];
}

/** A request row as the access module returns it: the type is absent for a reader without `health_occupational`. */
interface ReadRequest extends Omit<RequestRow, 'absenceTypeCode'> {
  readonly absenceTypeCode: string | null;
}

// ---------------------------------------------------------------------------------------------
// Helpers

const utcToday = (ctx: OperationContext) => today(ctx.clock, TimeZone.utc);

type TypeCache = Map<string, TypeFacts | null>;

async function typeOf(ctx: OperationContext, code: string, legalEntityId: Id, on: LocalDate, cache: TypeCache): Promise<TypeFacts | null> {
  const key = `${legalEntityId}:${code}`;
  if (!cache.has(key)) cache.set(key, await typeFacts(ctx, { code, legalEntityId, on }));
  return cache.get(key) ?? null;
}

async function nameOf(ctx: OperationContext, code: string | null, legalEntityId: Id, on: LocalDate, cache: TypeCache): Promise<TypeName | null> {
  return code ? (await typeOf(ctx, code, legalEntityId, on, cache))?.name ?? null : null;
}

function absenceItem(entry: AwayEntry, type: TypeName | null): AbsenceItem {
  return { absenceId: entry.absenceId, type, from: entry.from, to: entry.to, coverage: entry.coverage, dayPart: entry.dayPart, startTime: entry.startTime, endTime: entry.endTime, state: entry.state };
}

/** Requests through the access module under a lens; a row whose type is hidden keeps its shown copy. */
async function readRequests(ctx: OperationContext, lens: Lens, condition: SQL | undefined): Promise<ReadRequest[]> {
  const rows = await readWithAccess<RequestRow>(ctx, {
    capability: LENS_CAPABILITY[lens],
    subjectKind: requestKind,
    subject: { person: timeOffRequest.personId, relationship: timeOffRequest.relationshipId, legalEntity: timeOffRequest.legalEntityId },
    tables: timeOffRequest,
    ...(lens === 'self' ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(timeOffRequest), ...select }).from(timeOffRequest)
      .where(and(eq(timeOffRequest.organizationId, ctx.organization.id), condition, where))
      .orderBy(desc(timeOffRequest.createdAt))
      .limit(RECENT_REQUESTS),
  });
  const found: ReadRequest[] = [];
  for (const row of rows) {
    const hidden = row.accessHidden.filter(field => field !== 'absenceTypeCode');
    if (hidden.length > 0) continue;
    const full = row as unknown as RequestRow;
    found.push({ ...full, absenceTypeCode: row.accessHidden.includes('absenceTypeCode') ? null : full.absenceTypeCode });
  }
  return found;
}

async function periodsOf(ctx: OperationContext, requestIds: readonly Id[]): Promise<Map<Id, PeriodRow[]>> {
  const map = new Map<Id, PeriodRow[]>();
  if (requestIds.length === 0) return map;
  const rows = await ctx.tx.select().from(timeOffRequestPeriod)
    .where(and(eq(timeOffRequestPeriod.organizationId, ctx.organization.id), inArray(timeOffRequestPeriod.requestId, [...requestIds])));
  for (const row of rows) map.set(row.requestId, [...(map.get(row.requestId) ?? []), row].sort((a, b) => a.sequence - b.sequence));
  return map;
}

async function summaries(ctx: OperationContext, rows: readonly ReadRequest[], on: LocalDate, cache: TypeCache = new Map()): Promise<RequestSummary[]> {
  const periods = await periodsOf(ctx, rows.map(row => row.id));
  const found: RequestSummary[] = [];
  for (const row of rows) {
    const own = periods.get(row.id) ?? [];
    if (own.length === 0) continue;
    found.push({
      id: row.id,
      number: row.number,
      kind: row.kind,
      state: row.state,
      phase: row.state === 'approved' ? phaseOf(own, on) : null,
      type: await nameOf(ctx, row.absenceTypeCode ?? row.shownTypeCode, row.legalEntityId, firstDay(own), cache),
      from: firstDay(own),
      to: lastDay(own),
      quantity: row.quantity,
      unit: row.unit,
      quantityAssumed: row.quantityAssumed,
      requestedBy: row.requestedBy,
      version: row.version,
    });
  }
  return found;
}

/** The display names of some relationships' Persons, by relationship. */
async function namesOf(ctx: OperationContext, relationshipIds: readonly Id[]): Promise<Map<Id, { personId: Id; legalEntityId: Id; name: string }>> {
  const map = new Map<Id, { personId: Id; legalEntityId: Id; name: string }>();
  const found = new Map<Id, { personId: Id; legalEntityId: Id }>();
  for (const relationshipId of relationshipIds) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (facts) found.set(relationshipId, { personId: facts.personId, legalEntityId: facts.legalEntityId });
  }
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set([...found.values()].map(item => item.personId))], purpose: 'everyday' });
  for (const [relationshipId, item] of found) map.set(relationshipId, { ...item, name: names.get(item.personId) ?? '' });
  return map;
}

/**
 * The lens a viewer reads one relationship's time off through, refused like a write would be: their
 * own, a current report's, or a Grant's of `huvela.time_off.view`. The last refusal is the answer.
 */
async function lensFor(ctx: OperationContext, relationship: RelationshipAnchors): Promise<Lens> {
  const subject = { personId: relationship.personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId };
  if ((await linkedPersonOf(ctx)) === relationship.personId) {
    await authorize(ctx, { capability: REQUEST, subject, classes: ['time'], selfOnly: true });
    return 'self';
  }
  if (ctx.can(REQUEST)) {
    try {
      await authorize(ctx, { capability: REQUEST, subject, classes: ['time'] });
      return 'team';
    }
    catch (error) {
      if (!(error instanceof HuvelaError) || (error.code !== 'no_access' && error.code !== 'no_permission')) throw error;
    }
  }
  await authorize(ctx, { capability: VIEW, subject, classes: ['time'] });
  return 'hr';
}

// ---------------------------------------------------------------------------------------------
// For me

export const myTimeOff = defineQuery('time-off.myTimeOff', async (ctx, _input: Record<string, never>): Promise<MyTimeOffView> => {
  const on = utcToday(ctx);
  const personId = await linkedPersonOf(ctx);
  if (!personId) return { linked: false, today: on, relationships: [] };
  const relationships = ctx.can(REQUEST) ? await people(ctx).relationshipsOf(ctx, { personId, on }) : [];
  const views: MyRelationshipTimeOff[] = [];
  for (const relationship of relationships) {
    const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
    const local = today(ctx.clock, entity.timeZone);
    const balances = await balancesFor(ctx, { lens: 'self', relationshipId: relationship.relationshipId, asOf: local });
    const offered = await typesOffered(ctx, { legalEntityId: relationship.legalEntityId, on: local });
    const types: RequestableType[] = offered
      .filter(type => !needsVacationProgramming(type) && (type.requestMode === 'approval' || type.requestMode === 'notification'))
      .map(type => ({
        code: type.code,
        name: type.name,
        category: type.category,
        unit: type.unit,
        mode: type.protected || type.requestMode === 'notification' ? 'notice' as const : 'request' as const,
        partialDays: type.partialDays,
        evidence: type.evidence,
      }));
    const entries = (await away(ctx, {
      relationshipIds: [relationship.relationshipId],
      from: LocalDate.addDays(local, -HORIZON_DAYS),
      to: LocalDate.addDays(local, HORIZON_DAYS),
    })).get(relationship.relationshipId) ?? [];
    const cache: TypeCache = new Map();
    const items: AbsenceItem[] = [];
    for (const entry of entries) items.push(absenceItem(entry, await nameOf(ctx, entry.shownTypeCode, relationship.legalEntityId, entry.from, cache)));
    const requestRows = await readRequests(ctx, 'self', eq(timeOffRequest.relationshipId, relationship.relationshipId));
    views.push({
      relationshipId: relationship.relationshipId,
      legalEntityId: relationship.legalEntityId,
      legalEntityName: entity.displayName,
      balances: balances.types,
      types,
      upcoming: items.filter(item => LocalDate.compare(item.to, local) >= 0).sort((a, b) => LocalDate.compare(a.from, b.from)),
      past: items.filter(item => LocalDate.compare(item.to, local) < 0).sort((a, b) => LocalDate.compare(b.from, a.from)),
      requests: await summaries(ctx, requestRows, local, cache),
    });
  }
  return { linked: true, today: on, relationships: views };
});

// ---------------------------------------------------------------------------------------------
// Coverage

export interface CoverageEntry {
  readonly relationshipId: Id;
  readonly name: string;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly kind: 'away' | 'pending';
}

/** Who else under the same manager is away, or (for a manager or HR) has a request pending, in a range. */
async function coverageFor(ctx: OperationContext, input: { relationshipId: Id; from: LocalDate; to: LocalDate; lens: Lens }): Promise<CoverageEntry[]> {
  const on = utcToday(ctx);
  const manager = await people(ctx).managerOf(ctx, { relationshipId: input.relationshipId, on });
  if (!manager.relationshipId) return [];
  const peers = (await people(ctx).reports(ctx, { managerRelationshipId: manager.relationshipId, on, depth: 1 })).filter(id => id !== input.relationshipId);
  if (peers.length === 0) return [];
  const names = await namesOf(ctx, peers);
  const entries: CoverageEntry[] = [];
  for (const [relationshipId, list] of await away(ctx, { relationshipIds: peers, from: input.from, to: input.to })) {
    for (const entry of list) {
      if (entry.coverage !== 'full_day') continue;
      entries.push({ relationshipId, name: names.get(relationshipId)?.name ?? '', from: entry.from, to: entry.to, kind: 'away' });
    }
  }
  if (input.lens !== 'self') {
    const pending = await readRequests(ctx, input.lens, and(inArray(timeOffRequest.relationshipId, peers), eq(timeOffRequest.state, 'pending')));
    const periods = await periodsOf(ctx, pending.map(row => row.id));
    for (const row of pending) {
      const own = periods.get(row.id) ?? [];
      if (own.length === 0) continue;
      const from = firstDay(own);
      const to = lastDay(own);
      if (LocalDate.compare(to, input.from) < 0 || LocalDate.compare(input.to, from) < 0) continue;
      entries.push({ relationshipId: row.relationshipId, name: names.get(row.relationshipId)?.name ?? '', from, to, kind: 'pending' });
    }
  }
  return entries.sort((a, b) => LocalDate.compare(a.from, b.from) || a.name.localeCompare(b.name));
}

export const coverage = defineQuery('time-off.coverage', async (ctx, input: { relationshipId: Id; from: LocalDate; to: LocalDate }): Promise<readonly CoverageEntry[]> => {
  if (LocalDate.compare(input.to, input.from) < 0 || LocalDate.daysBetween(input.from, input.to) > LONGEST_TEAM_RANGE) throw refuse('invalid_input', 'range_too_long', ['to']);
  const relationship = await anchorsOf(ctx, input.relationshipId);
  const lens = await lensFor(ctx, relationship);
  return coverageFor(ctx, { relationshipId: relationship.id, from: input.from, to: input.to, lens });
});

// ---------------------------------------------------------------------------------------------
// The request form's live check

export interface RequestPreview {
  /** The rule's copy key when the periods are refused; nothing else is filled then. */
  readonly problemKey: string | null;
  readonly problemParams: Readonly<Record<string, string | number>>;
  readonly quantity: string | null;
  readonly unit: Unit | null;
  readonly assumed: boolean;
  readonly mode: 'request' | 'notice' | null;
  /** `ok`, `negative` (allowed by the policy), `shortfall` (refused on sending), `no_entitlement` (the type draws on no balance). */
  readonly balance: 'ok' | 'negative' | 'shortfall' | 'no_entitlement' | null;
  readonly availableBefore: string | null;
  readonly availableAfter: string | null;
  readonly coverage: readonly CoverageEntry[];
}

const emptyPreview = (problemKey: string, problemParams: Readonly<Record<string, string | number>> = {}): RequestPreview => ({
  problemKey, problemParams, quantity: null, unit: null, assumed: false, mode: null, balance: null, availableBefore: null, availableAfter: null, coverage: [],
});

const LENS_OF_REQUESTER: Readonly<Record<RequestRow['requestedBy'], Lens>> = { self: 'self', manager: 'team', hr: 'hr' };

export const previewRequest = defineQuery('time-off.previewRequest', async (ctx, input: { relationshipId?: Id | null; absenceTypeCode: string; periods: readonly PeriodInput[]; requestId?: Id | null }): Promise<RequestPreview> => {
  const relationship = await relationshipFor(ctx, input.relationshipId);
  const acting = await actingFor(ctx, relationship);
  let checked: CheckedPeriods;
  try {
    checked = await checkPeriods(ctx, { relationship, absenceTypeCode: input.absenceTypeCode, periods: input.periods, excludeRequestId: input.requestId ?? null });
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'invalid_input' || error.code === 'domain_rule_violated')) {
      return emptyPreview(error.i18nKey, error.params);
    }
    throw error;
  }
  const startsOn = firstDay(checked.periods);
  const draw = await checkDraw(ctx, { relationshipId: relationship.id, absenceTypeCode: checked.type.code, quantity: checked.quantity, on: startsOn, excludeRequestId: input.requestId ?? null });
  const balance = !draw.hasLots ? 'no_entitlement' : draw.state === 'shortfall' ? 'shortfall' : Quantity.isPositive(draw.negative) ? 'negative' : 'ok';
  return {
    problemKey: null,
    problemParams: {},
    quantity: checked.quantity,
    unit: checked.type.unit,
    assumed: checked.assumed,
    mode: checked.type.protected || checked.type.requestMode === 'notification' ? 'notice' : 'request',
    balance,
    availableBefore: draw.hasLots ? draw.available : null,
    availableAfter: draw.hasLots ? Quantity.minus(draw.available, checked.quantity) : null,
    coverage: await coverageFor(ctx, { relationshipId: relationship.id, from: startsOn, to: lastDay(checked.periods), lens: LENS_OF_REQUESTER[acting.requestedBy] }),
  };
});

// ---------------------------------------------------------------------------------------------
// One request

export interface RequestDetailView extends RequestSummary {
  readonly relationshipId: Id;
  readonly personName: string | null;
  readonly note: string | null;
  readonly fulfilment: RequestRow['fulfilment'];
  readonly periods: readonly { readonly startsOn: LocalDate; readonly endsOn: LocalDate; readonly dayPart: DayPart; readonly startTime: LocalTime | null; readonly endTime: LocalTime | null; readonly quantity: string }[];
  readonly trail: CaseTrailView | null;
  readonly caseId: Id | null;
  readonly endReason: string | null;
  readonly actions: { readonly edit: boolean; readonly submit: boolean; readonly withdraw: boolean; readonly cancel: boolean };
  readonly coverage: readonly CoverageEntry[];
  readonly viewerIs: Lens;
}

/** The lenses a viewer may read through, in order: their own, their reports', their Grant's. */
function lensesOf(ctx: OperationContext): Lens[] {
  return (['self', 'team', 'hr'] as const).filter(lens => ctx.can(LENS_CAPABILITY[lens]));
}

export const requestDetail = defineQuery('time-off.requestDetail', async (ctx, input: { requestId: Id }): Promise<RequestDetailView> => {
  let found: { row: ReadRequest; lens: Lens } | null = null;
  for (const lens of lensesOf(ctx)) {
    const [row] = await readRequests(ctx, lens, eq(timeOffRequest.id, input.requestId));
    if (row) {
      found = { row, lens };
      break;
    }
  }
  if (!found) throw new HuvelaError('not_found', { params: { subject: 'time_off_request' }, message: 'time-off requests: no request in the viewer\'s reach' });
  const { row, lens } = found;
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const on = today(ctx.clock, entity.timeZone);
  const [summary] = await summaries(ctx, [row], on);
  const periods = (await periodsOf(ctx, [row.id])).get(row.id) ?? [];
  if (!summary) throw new HuvelaError('not_found', { params: { subject: 'time_off_request' }, message: 'time-off requests: a request without periods' });
  let trail: CaseTrailView | null = null;
  if (row.approvalCaseId) {
    try {
      trail = await caseTrail(ctx, { caseId: row.approvalCaseId });
    }
    catch (error) {
      if (!(error instanceof HuvelaError)) throw error;
    }
  }
  const names = await people(ctx).displayNames(ctx, { personIds: [row.personId], purpose: 'everyday' });
  const own = lens === 'self';
  // The worker, HR and the manager who asked on the worker's behalf act on the request.
  const acting = own || lens === 'hr' || row.requestedBy !== 'self';
  return {
    ...summary,
    relationshipId: row.relationshipId,
    personName: names.get(row.personId) ?? null,
    note: own || lens === 'hr' ? row.note : null,
    fulfilment: row.fulfilment,
    periods: periods.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn, dayPart: period.dayPart, startTime: period.startTime, endTime: period.endTime, quantity: period.quantity })),
    trail,
    caseId: row.approvalCaseId,
    endReason: row.endReason,
    actions: {
      edit: acting && row.kind === 'request' && may('edit', row.state),
      submit: acting && row.kind === 'request' && may('submit', row.state),
      withdraw: acting && row.kind === 'request' && may('withdraw', row.state),
      cancel: acting && row.kind === 'request' && may('cancel', row.state) && cancellableOn(periods, on),
    },
    coverage: periods.length > 0 ? await coverageFor(ctx, { relationshipId: row.relationshipId, from: firstDay(periods), to: lastDay(periods), lens }) : [],
    viewerIs: lens,
  };
});

// ---------------------------------------------------------------------------------------------
// The team

export interface TeamMember {
  readonly relationshipId: Id;
  readonly name: string;
}

export interface TeamAwayItem extends AbsenceItem {
  readonly relationshipId: Id;
  readonly name: string;
}

export interface TeamRequestItem extends RequestSummary {
  readonly relationshipId: Id;
  readonly name: string;
  readonly caseId: Id | null;
}

export interface TeamTimeOffView {
  readonly hasReports: boolean;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly today: LocalDate;
  readonly members: readonly TeamMember[];
  /** Whole-day and partial absences of reports in the range, by start date. */
  readonly away: readonly TeamAwayItem[];
  /** Requests of reports that wait for a decision. */
  readonly pending: readonly TeamRequestItem[];
}

/** A manager's lens on time off: who of their current reports is away in a range (default the next four weeks) and what waits. */
export const teamTimeOff = defineQuery('time-off.teamTimeOff', async (ctx, input: { from?: LocalDate | null; to?: LocalDate | null }): Promise<TeamTimeOffView> => {
  const on = utcToday(ctx);
  const from = input.from ?? on;
  const to = input.to ?? LocalDate.addDays(from, TEAM_WINDOW_DAYS - 1);
  if (LocalDate.compare(to, from) < 0 || LocalDate.daysBetween(from, to) > LONGEST_TEAM_RANGE) throw refuse('invalid_input', 'range_too_long', ['to']);
  const empty: TeamTimeOffView = { hasReports: false, from, to, today: on, members: [], away: [], pending: [] };
  const personId = await linkedPersonOf(ctx);
  if (!personId || !ctx.can(REQUEST)) return empty;
  const reports = new Set<Id>();
  for (const relationship of await people(ctx).relationshipsOf(ctx, { personId, on })) {
    for (const id of await people(ctx).reports(ctx, { managerRelationshipId: relationship.relationshipId, on, depth: 1 })) reports.add(id);
  }
  if (reports.size === 0) return empty;
  const ids = [...reports];
  const names = await namesOf(ctx, ids);
  const cache: TypeCache = new Map();
  const awayItems: TeamAwayItem[] = [];
  for (const [relationshipId, list] of await away(ctx, { relationshipIds: ids, from, to })) {
    const member = names.get(relationshipId);
    if (!member) continue;
    for (const entry of list) {
      const type = await nameOf(ctx, entry.shownTypeCode, member.legalEntityId, entry.from, cache);
      awayItems.push({ ...absenceItem(entry, type), relationshipId, name: member.name });
    }
  }
  const pendingRows = await readRequests(ctx, 'team', and(inArray(timeOffRequest.relationshipId, ids), eq(timeOffRequest.state, 'pending')));
  const rowsById = new Map(pendingRows.map(row => [row.id, row]));
  const pending: TeamRequestItem[] = [];
  for (const summary of await summaries(ctx, pendingRows, on, cache)) {
    const row = rowsById.get(summary.id);
    if (!row) continue;
    pending.push({ ...summary, relationshipId: row.relationshipId, name: names.get(row.relationshipId)?.name ?? '', caseId: row.approvalCaseId });
  }
  return {
    hasReports: true,
    from,
    to,
    today: on,
    members: ids.map(id => ({ relationshipId: id, name: names.get(id)?.name ?? '' })).sort((a, b) => a.name.localeCompare(b.name)),
    away: awayItems.sort((a, b) => LocalDate.compare(a.from, b.from) || a.name.localeCompare(b.name)),
    pending: pending.sort((a, b) => LocalDate.compare(a.from, b.from)),
  };
});
