/**
 * Reviewing, closing and reopening Time Sheets (ADR 0044).
 *
 * - `evaluateSheets(ctx, sheets)`: the gates of open sheets now (period ended, blocking findings,
 *   waiting treatment, open Contests, acquisition, the manager's review), each passed, waived or
 *   not, with the days they were read from.
 * - `markReviewed(ctx, { sheetIds })`: the manager of a current report (the area's own capability
 *   `huvela.time.review`; never their own sheet, which goes to their manager) or a holder of
 *   `huvela.time.close`.
 * - `waiveGate(ctx, { sheetId, gate, reason })`: HR waives the review (an absent manager) or the
 *   acquisition gate, with a reason. Findings, treatment and Contests are resolved, never waived.
 * - `closeSheets(ctx, { sheetIds })`: one transaction; per sheet whose gates pass: freezes the Day
 *   and Period Results, posts the hour bank (when a bank is registered), stores the statement as a
 *   Document and asks for its Acceptance, takes one Period Lock pinning the Arrangement, contract
 *   and Resolution readings and watching the declared streams; then one new hand-off revision per
 *   period touched. A sheet whose gates fail is reported back with its gates and left open.
 * - `reopenSheet(ctx, { sheetId, reason })`: Host Permission `huvela.time.reopen`; reopens the lock,
 *   reverses the bank postings, keeps the closed version and its statement and opens version n+1.
 *   Never reopens payroll: the hand-off gets a new revision when the sheet closes again.
 * - `resolveTimeImpact(ctx, { impactId, resolution, note? })`: `reopen` the sheet; `carry` the
 *   difference in quantities to the next open sheet as a Carried Difference (refused when the write
 *   changed marks: a punch, a treatment, Declared Time); or `no_effect`.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { bumpDataVersion } from '../../../kernel/analytics';
import { recordAuditEvent } from '../../../kernel/audit';
import { calendarOfRelationship, calendarWatches } from '../../../kernel/calendar';
import { withdrawAcceptanceFor } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import type { PeriodLockView, StreamWatch } from '../../../kernel/periods';
import { resolveRuleParameter } from '../../../kernel/rules';
import { LocalDate } from '../../../kernel/time';
import type { TimelineReading } from '../../../kernel/timeline';
import { facts } from '../../people';
import { punchStream } from '../../timeclock';
import { issueHandoffRevision } from '../handoff/issue';
import { CLOSED_PERIOD_SOURCE, computeResults } from '../results';
import { declaredTimeStream, openTreatmentItems, treatmentStream } from '../treatment';
import { actorId, cleanText } from '../treatment/shared';
import { type DayFacts, freezeSheet, sheetDays, unfreezeSheet, weeklyQuantities } from './adapters';
import { entityToday, findCalendar, findPeriod } from './calendars';
import { type GateOutcome, canClose, gates } from './domain/gates';
import { carriedDifferenceCreated, sheetClosed, sheetReopened } from './events';
import { CLOSE_CAPABILITY, REOPEN_PERMISSION, REVIEW_CAPABILITY, carriedDifferenceKind, timeSheetKind, worktimePeriods } from './kinds';
import { sheetReopenedType } from './notices';
import { closingBank, sheetWatchSources } from './ports';
import { type FrozenSheet, type WaivableGate, WAIVABLE_GATES, worktimeCarriedDifference, worktimeGateWaiver, worktimeTimePeriod, worktimeTimeSheet } from './schema';
import { type SheetRow, authorizeSheet, findSheet, isOpen, lockSheet, maySheet, refuse, sheetSubject } from './shared';
import { nextOpenSheet } from './sheets';
import { closingSheet, issueStatement } from './statement';

/** The streams whose writes change marks: an impact from them is resolved by reopening, never carried. */
export const MARK_STREAMS: readonly string[] = [punchStream.name, treatmentStream.name, declaredTimeStream.name];
/** The fact groups a closed sheet pins, beside the Rule Parameter Resolutions it used. */
const PINNED_GROUPS = ['status', 'contract_terms', 'work_setting', 'worktime.arrangement'];
const BULK_LIMIT = 500;

export interface SheetGates {
  readonly outcomes: readonly GateOutcome[];
  readonly days: readonly DayFacts[];
}

/** The gates of open sheets now, with the days read; closed and other sheets get no entry. */
export async function evaluateSheets(ctx: OperationContext, sheets: readonly SheetRow[]): Promise<Map<Id, SheetGates>> {
  const out = new Map<Id, SheetGates>();
  const open = sheets.filter(isOpen);
  if (open.length === 0) return out;
  const groups = new Map<string, SheetRow[]>();
  for (const sheet of open) {
    const key = `${sheet.startsOn}:${sheet.endsOn}`;
    groups.set(key, [...(groups.get(key) ?? []), sheet]);
  }
  const reviewGate = new Map<Id, boolean>();
  const todayOf = new Map<Id, LocalDate>();
  const waivers = await ctx.tx.select({ sheetId: worktimeGateWaiver.sheetId, gate: worktimeGateWaiver.gate }).from(worktimeGateWaiver)
    .where(and(eq(worktimeGateWaiver.organizationId, ctx.organization.id), inArray(worktimeGateWaiver.sheetId, open.map(sheet => sheet.id))));
  for (const group of groups.values()) {
    const first = group[0]!;
    const range = { relationshipIds: group.map(sheet => sheet.relationshipId), from: first.startsOn, to: first.endsOn };
    const days = await sheetDays(ctx, range);
    const items = await openTreatmentItems(ctx, range);
    for (const sheet of group) {
      if (!reviewGate.has(sheet.periodId)) {
        const period = await findPeriod(ctx, sheet.periodId);
        reviewGate.set(sheet.periodId, (await findCalendar(ctx, period.calendarId)).managerReviewGate);
      }
      if (!todayOf.has(sheet.legalEntityId)) todayOf.set(sheet.legalEntityId, await entityToday(ctx, sheet.legalEntityId));
      const mine = days.filter(day => day.relationshipId === sheet.relationshipId);
      const inSheet = items.filter(item => item.relationshipId === sheet.relationshipId);
      const contests = inSheet.filter(item => item.kind === 'contest' && (item.sheetId === sheet.id || (item.sheetId === null && item.operationalDay !== null)));
      out.set(sheet.id, {
        days: mine,
        outcomes: gates({
          ended: sheet.endsOn < todayOf.get(sheet.legalEntityId)!,
          blockingFindings: mine.flatMap(day => day.findings.filter(finding => finding.severity === 'blocks_closing').map(finding => ({ kind: finding.kind, day: day.day }))),
          pendingTreatments: inSheet.filter(item => item.kind !== 'contest').length,
          openContests: contests.length,
          acquisitionGaps: mine.filter(day => day.completeness === 'provisional' || day.findings.some(finding => finding.kind === 'acquisition_gap')).length,
          reviewed: sheet.state === 'reviewed',
          managerReviewRequired: reviewGate.get(sheet.periodId) ?? true,
          waived: waivers.filter(waiver => waiver.sheetId === sheet.id).map(waiver => waiver.gate),
        }),
      });
    }
  }
  return out;
}

export const markReviewed = defineCommand('worktime.markReviewed', async (ctx, input: { sheetIds: readonly Id[] }): Promise<{ reviewed: readonly Id[] }> => {
  if (input.sheetIds.length === 0 || input.sheetIds.length > BULK_LIMIT) throw refuse('invalid_input', 'bulk_size', 'sheetIds');
  const reviewed: Id[] = [];
  const reviewer = await linkedPersonOf(ctx);
  for (const id of [...new Set(input.sheetIds)].sort()) {
    const sheet = await lockSheet(ctx, id);
    if (reviewer === sheet.personId) throw refuse('no_access', 'own_review');
    // HR closes over its Grant; anyone else reviews over the reporting line, which never reaches oneself.
    if (!(await maySheet(ctx, sheet, CLOSE_CAPABILITY))) await authorizeSheet(ctx, sheet, REVIEW_CAPABILITY);
    if (!sheet.isCurrent || sheet.state !== 'open') continue;
    if (sheet.endsOn > await entityToday(ctx, sheet.legalEntityId)) throw refuse('domain_rule_violated', 'review_not_started');
    await ctx.tx.update(worktimeTimeSheet)
      .set({ state: 'reviewed', reviewedBy: actorId(ctx), reviewedAt: ctx.clock.now(), version: sheet.version + 1 })
      .where(eq(worktimeTimeSheet.id, sheet.id));
    await recordAuditEvent(ctx, {
      action: 'worktime.time_sheet.reviewed',
      subject: sheetSubject(sheet),
      changes: [{ table: worktimeTimeSheet, id: sheet.id, fields: [{ column: worktimeTimeSheet.state, from: 'open', to: 'reviewed' }] }],
    });
    reviewed.push(sheet.id);
  }
  if (reviewed.length === 0) {
    const first = await findSheet(ctx, input.sheetIds[0]!);
    await recordAuditEvent(ctx, { action: 'worktime.time_sheet.review_unchanged', subject: sheetSubject(first) });
  }
  return { reviewed };
});

export const waiveGate = defineCommand('worktime.waiveGate', async (ctx, input: { sheetId: Id; gate: WaivableGate; reason: string }): Promise<{ sheetId: Id; gate: WaivableGate }> => {
  if (!(WAIVABLE_GATES as readonly string[]).includes(input.gate)) throw refuse('invalid_input', 'gate_not_waivable', 'gate');
  const reason = cleanText(input.reason, 'reason');
  if (reason === null) throw refuse('invalid_input', 'reason_required', 'reason');
  if (!ctx.can(CLOSE_CAPABILITY)) throw refuse('no_access', 'close_required');
  const sheet = await lockSheet(ctx, input.sheetId);
  await authorizeSheet(ctx, sheet, CLOSE_CAPABILITY);
  if (!isOpen(sheet)) throw refuse('domain_rule_violated', 'sheet_not_open', 'sheetId');
  const [row] = await ctx.tx.insert(worktimeGateWaiver).values({
    organizationId: ctx.organization.id,
    sheetId: sheet.id,
    relationshipId: sheet.relationshipId,
    gate: input.gate,
    reason,
    waivedBy: actorId(ctx),
    waivedAt: ctx.clock.now(),
  }).onConflictDoNothing().returning();
  await recordAuditEvent(ctx, {
    action: row ? 'worktime.time_sheet.gate_waived' : 'worktime.time_sheet.gate_already_waived',
    subject: sheetSubject(sheet),
    reason,
    ...(row ? { changes: [{ table: worktimeGateWaiver, id: row.id, fields: [{ column: worktimeGateWaiver.gate, to: input.gate }] }] } : {}),
  });
  return { sheetId: sheet.id, gate: input.gate };
});

/** The Timeline readings a closed sheet pins: each day's fact groups and calculation rules. */
async function readingsOf(ctx: OperationContext, sheet: SheetRow, days: readonly DayFacts[]): Promise<{ uses: TimelineReading<unknown>[]; watches: StreamWatch[] }> {
  const dates = new Set<LocalDate>([sheet.startsOn, ...days.map(day => day.day)]);
  const weeklyFrom = sheet.frozen?.weeklyFrom;
  if (weeklyFrom && weeklyFrom < sheet.startsOn) {
    const employment = await people(ctx).employment(ctx, { relationshipId: sheet.relationshipId });
    const first = LocalDate.max(weeklyFrom, employment?.start ?? sheet.startsOn);
    for (let date = first; date < sheet.startsOn; date = LocalDate.addDays(date, 1)) dates.add(date);
  }
  const uses = new Map<string, TimelineReading<unknown>>();
  const watches = new Map<string, StreamWatch>();
  const pin = (reading: TimelineReading<unknown>) => {
    const key = reading.state === 'known' ? reading.id : reading.knownFrom;
    uses.set(JSON.stringify([reading.timeline, reading.subjectId, reading.state, key]), reading);
  };
  const watch = (item: StreamWatch) => watches.set(JSON.stringify([item.stream, item.subjectId]), item);
  for (const date of dates) {
    const read = await facts(ctx, { relationshipId: sheet.relationshipId, date, groups: PINNED_GROUPS });
    for (const reading of Object.values(read.groups)) {
      if (reading.state === 'known' || reading.state === 'unknown') pin(reading);
    }
    const calendar = await calendarOfRelationship(ctx, { relationshipId: sheet.relationshipId, date });
    calendarWatches(calendar).forEach(watch);
  }
  for (const day of days) {
    for (const key of new Set(day.parameterKeys)) {
      try {
        const resolution = await resolveRuleParameter(ctx, { parameter: key, relationshipId: sheet.relationshipId, date: day.day });
        resolution.readings.forEach(pin);
        resolution.watches.forEach(watch);
      }
      catch {
        // A calculation can leave a rule unresolved. The relationship and entity streams still catch later writes.
      }
    }
  }
  return { uses: [...uses.values()], watches: [...watches.values()] };
}

/** Takes the sheet version's Period Lock: its readings pinned, its streams watched. */
async function lockSheetVersion(ctx: CommandContext, sheet: SheetRow, days: readonly DayFacts[]): Promise<PeriodLockView> {
  const { uses, watches } = await readingsOf(ctx, sheet, days);
  const own: StreamWatch[] = [
    ...[punchStream.name, treatmentStream.name, declaredTimeStream.name].map(stream => ({ stream, subjectId: sheet.relationshipId })),
    { stream: 'rules.resolution', subjectId: sheet.legalEntityId },
    { stream: 'rules.resolution', subjectId: sheet.relationshipId },
    ...watches,
  ];
  for (const source of sheetWatchSources()) own.push(...await source.watches(ctx, closingSheet(sheet)));
  return worktimePeriods.lock(ctx, {
    kind: 'time_sheet',
    from: sheet.frozen?.weeklyFrom ?? sheet.startsOn,
    to: LocalDate.addDays(sheet.endsOn, 1),
    artifact: { kind: timeSheetKind, id: sheet.id },
    uses,
    watches: own,
  });
}

/** Closes one sheet whose gates passed. Internal: `closeSheets` checks and calls it. */
async function closeOne(ctx: CommandContext, sheet: SheetRow): Promise<void> {
  const { frozen: results, days } = await freezeSheet(ctx, sheet);
  const posting = await closingBank()?.post(ctx, closingSheet(sheet), days) ?? null;
  const frozen: FrozenSheet = { ...results, bank: posting };
  const now = ctx.clock.now();
  const by = actorId(ctx);
  await ctx.tx.update(worktimeTimeSheet).set({ state: 'closed', closedBy: by, closedAt: now, frozen }).where(eq(worktimeTimeSheet.id, sheet.id));
  const closing: SheetRow = { ...sheet, state: 'closed', closedBy: by, closedAt: now, frozen };
  const statement = await issueStatement(ctx, closing);
  const lock = await lockSheetVersion(ctx, closing, days);
  await ctx.tx.update(worktimeTimeSheet).set({
    frozen: { ...frozen, statement: statement.model },
    lockId: lock.id,
    statementDocumentId: statement.documentId,
    statementVersionId: statement.versionId,
    acceptanceRequestId: statement.acceptanceRequestId,
    availableAt: now,
    workerResponse: 'pending',
    version: sheet.version + 1,
  }).where(eq(worktimeTimeSheet.id, sheet.id));
  await recordAuditEvent(ctx, {
    action: 'worktime.time_sheet.closed',
    subject: sheetSubject(sheet),
    changes: [{ table: worktimeTimeSheet, id: sheet.id, fields: [{ column: worktimeTimeSheet.state, from: sheet.state, to: 'closed' }, worktimeTimeSheet.lockId, worktimeTimeSheet.statementVersionId, worktimeTimeSheet.frozen] }],
  });
  await publish(ctx, sheetClosed, {
    subject: { kind: timeSheetKind, id: sheet.id },
    legalEntityId: sheet.legalEntityId,
    data: { sheetId: sheet.id, relationshipId: sheet.relationshipId, periodId: sheet.periodId, sheetVersion: sheet.sheetVersion, final: sheet.final },
  });
  await bumpDataVersion(ctx, { sources: [CLOSED_PERIOD_SOURCE, 'worktime.hour_bank'] });
}

/** Marks a period closed once every current sheet of it is closed. */
async function settlePeriod(ctx: CommandContext, periodId: Id): Promise<void> {
  const [left] = await ctx.tx.select({ id: worktimeTimeSheet.id }).from(worktimeTimeSheet)
    .where(and(
      eq(worktimeTimeSheet.organizationId, ctx.organization.id),
      eq(worktimeTimeSheet.periodId, periodId),
      eq(worktimeTimeSheet.isCurrent, true),
      inArray(worktimeTimeSheet.state, ['open', 'reviewed']),
    ))
    .limit(1);
  if (!left) await ctx.tx.update(worktimeTimePeriod).set({ closedAt: ctx.clock.now() }).where(eq(worktimeTimePeriod.id, periodId));
}

export interface CloseOutcome {
  readonly closed: readonly Id[];
  /** Sheets whose gates failed, with every gate: they stay open. */
  readonly refused: readonly { readonly sheetId: Id; readonly gates: readonly GateOutcome[] }[];
  /** The hand-off revisions issued, one per period that had sheets closed. */
  readonly handoffs: readonly Id[];
}

export const closeSheets = defineCommand('worktime.closeSheets', async (ctx, input: { sheetIds: readonly Id[] }): Promise<CloseOutcome> => {
  if (!ctx.can(CLOSE_CAPABILITY)) throw refuse('no_access', 'close_required');
  if (input.sheetIds.length === 0 || input.sheetIds.length > BULK_LIMIT) throw refuse('invalid_input', 'bulk_size', 'sheetIds');
  const closed: Id[] = [];
  const refused: { sheetId: Id; gates: readonly GateOutcome[] }[] = [];
  const periods = new Set<Id>();
  for (const id of [...new Set(input.sheetIds)].sort()) {
    const sheet = await lockSheet(ctx, id);
    await authorizeSheet(ctx, sheet, CLOSE_CAPABILITY);
    if (!isOpen(sheet)) continue;
    const evaluated = (await evaluateSheets(ctx, [sheet])).get(sheet.id);
    if (!evaluated || !canClose(evaluated.outcomes)) {
      refused.push({ sheetId: sheet.id, gates: evaluated?.outcomes ?? [] });
      continue;
    }
    await closeOne(ctx, sheet);
    closed.push(sheet.id);
    periods.add(sheet.periodId);
  }
  const handoffs: Id[] = [];
  for (const periodId of [...periods].sort()) {
    // Serialize the period-level decision and revision allocation across disjoint batches.
    await ctx.tx.select({ id: worktimeTimePeriod.id }).from(worktimeTimePeriod)
      .where(and(eq(worktimeTimePeriod.organizationId, ctx.organization.id), eq(worktimeTimePeriod.id, periodId))).for('update');
    await settlePeriod(ctx, periodId);
    handoffs.push(await issueHandoffRevision(ctx, { timePeriodId: periodId }));
  }
  if (closed.length === 0) {
    const first = await findSheet(ctx, input.sheetIds[0]!);
    await recordAuditEvent(ctx, { action: 'worktime.time_sheet.close_refused', subject: sheetSubject(first), reason: `${refused.length} sheets with open gates` });
  }
  return { closed, refused, handoffs };
});

/** Reopens a closed sheet version as version n+1; the closed version and its statement stay. */
async function reopen(ctx: CommandContext, sheet: SheetRow, reason: string): Promise<SheetRow> {
  if (!sheet.isCurrent || sheet.state !== 'closed' || sheet.lockId === null) throw refuse('domain_rule_violated', 'sheet_not_closed', 'sheetId');
  await worktimePeriods.reopen(ctx, { lockId: sheet.lockId, reason });
  await closingBank()?.reverse(ctx, closingSheet(sheet), reason);
  if (sheet.acceptanceRequestId) await withdrawAcceptanceFor(ctx, { requestId: sheet.acceptanceRequestId, reason });
  await ctx.tx.update(worktimeTimeSheet).set({ isCurrent: false, state: 'superseded', version: sheet.version + 1 }).where(eq(worktimeTimeSheet.id, sheet.id));
  await unfreezeSheet(ctx, sheet);
  const [next] = await ctx.tx.insert(worktimeTimeSheet).values({
    organizationId: ctx.organization.id,
    personId: sheet.personId,
    relationshipId: sheet.relationshipId,
    legalEntityId: sheet.legalEntityId,
    establishmentId: sheet.establishmentId,
    periodId: sheet.periodId,
    seriesId: sheet.seriesId,
    sheetVersion: sheet.sheetVersion + 1,
    isCurrent: true,
    startsOn: sheet.startsOn,
    endsOn: sheet.endsOn,
    state: 'open',
    workerResponse: 'pending',
    final: sheet.final,
    reopenReason: reason,
  }).returning();
  if (!next) throw new TypeError('The reopened sheet version was not inserted');
  await ctx.tx.update(worktimeTimePeriod).set({ closedAt: null }).where(eq(worktimeTimePeriod.id, sheet.periodId));
  await recordAuditEvent(ctx, {
    action: 'worktime.time_sheet.reopened',
    subject: sheetSubject(sheet),
    reason,
    changes: [
      { table: worktimeTimeSheet, id: sheet.id, fields: [{ column: worktimeTimeSheet.state, from: 'closed', to: 'superseded' }] },
      { table: worktimeTimeSheet, id: next.id, fields: [{ column: worktimeTimeSheet.sheetVersion, to: next.sheetVersion }] },
    ],
  });
  await publish(ctx, sheetReopened, {
    subject: { kind: timeSheetKind, id: next.id },
    legalEntityId: sheet.legalEntityId,
    data: { sheetId: next.id, previousSheetId: sheet.id, relationshipId: sheet.relationshipId, periodId: sheet.periodId },
  });
  await bumpDataVersion(ctx, { sources: [CLOSED_PERIOD_SOURCE, 'worktime.hour_bank'] });
  await emit(ctx, {
    type: sheetReopenedType,
    recipients: [{ personId: sheet.personId }],
    subject: { kind: timeSheetKind, id: next.id, personId: sheet.personId, relationshipId: sheet.relationshipId, legalEntityId: sheet.legalEntityId },
    params: { fromOn: sheet.startsOn, toOn: sheet.endsOn },
    key: `worktime.sheet_reopened:${sheet.id}`,
  });
  return next;
}

export const reopenSheet = defineCommand('worktime.reopenSheet', async (ctx, input: { sheetId: Id; reason: string }): Promise<{ sheetId: Id; sheetVersion: number }> => {
  if (!ctx.can(REOPEN_PERMISSION)) throw refuse('no_access', 'reopen_required');
  const reason = cleanText(input.reason, 'reason');
  if (reason === null) throw refuse('invalid_input', 'reason_required', 'reason');
  const sheet = await lockSheet(ctx, input.sheetId);
  ctx.expectVersion(sheet.version);
  await authorizeSheet(ctx, sheet, CLOSE_CAPABILITY);
  const next = await reopen(ctx, sheet, reason);
  return { sheetId: next.id, sheetVersion: next.sheetVersion };
});

/** The difference by quantity kind between the sheet's days computed now and what its closed version froze. */
async function quantityDifference(ctx: OperationContext, sheet: SheetRow): Promise<Record<string, number>> {
  const computed = await computeResults(ctx, { relationshipIds: [sheet.relationshipId], from: sheet.startsOn, to: sheet.endsOn });
  const now: Record<string, number> = {};
  for (const day of computed.days) {
    for (const [key, value] of Object.entries(day.content.quantities)) {
      if (typeof value === 'number') now[key] = (now[key] ?? 0) + value;
    }
  }
  const frozen = sheet.frozen?.periodQuantities ?? {};
  // Older snapshots used the whole-week-only rule. Do not introduce weekly deltas to those versions.
  if (sheet.frozen?.weeklyFrom) {
    const weekly = await weeklyQuantities(ctx, sheet.relationshipId, sheet.startsOn, sheet.endsOn);
    Object.assign(now, weekly.quantities);
  }
  const difference: Record<string, number> = {};
  for (const key of new Set([...Object.keys(now), ...Object.keys(frozen)])) {
    if (!sheet.frozen?.weeklyFrom && (key.endsWith('_weekly') || key.endsWith('_days'))) continue;
    const delta = (now[key] ?? 0) - (frozen[key] ?? 0);
    if (delta !== 0) difference[key] = delta;
  }
  return difference;
}

export type ImpactResolutionInput = 'reopen' | 'carry' | 'no_effect';

export const resolveTimeImpact = defineCommand('worktime.resolveTimeImpact', async (ctx, input: { impactId: Id; resolution: ImpactResolutionInput; note?: string | null }): Promise<{ impactId: Id; resolution: 'reopened' | 'adjusted' | 'no_effect'; sheetId: Id; carriedDifferenceId: Id | null }> => {
  if (!ctx.can(CLOSE_CAPABILITY)) throw refuse('no_access', 'close_required');
  const note = cleanText(input.note, 'note');
  const impact = (await worktimePeriods.impacts(ctx, { state: 'open' })).find(item => item.id === input.impactId);
  if (!impact) throw refuse('not_found', 'impact_not_found', 'impactId');
  const sheet = await lockSheet(ctx, impact.lock.artifact.id);
  await authorizeSheet(ctx, sheet, CLOSE_CAPABILITY);
  if (input.resolution === 'reopen') {
    if (!ctx.can(REOPEN_PERMISSION)) throw refuse('no_access', 'reopen_required');
    const next = await reopen(ctx, sheet, note ?? 'period_impact');
    return { impactId: impact.id, resolution: 'reopened', sheetId: next.id, carriedDifferenceId: null };
  }
  if (input.resolution === 'no_effect') {
    await worktimePeriods.resolveImpact(ctx, { impactId: impact.id, resolution: 'no_effect', ...(note ? { note } : {}) });
    await recordAuditEvent(ctx, { action: 'worktime.time_impact.no_effect', subject: sheetSubject(sheet), ...(note ? { reason: note } : {}) });
    return { impactId: impact.id, resolution: 'no_effect', sheetId: sheet.id, carriedDifferenceId: null };
  }
  if (input.resolution !== 'carry') throw refuse('invalid_input', 'resolution_unknown', 'resolution');
  if (impact.stream !== null && MARK_STREAMS.includes(impact.stream)) throw refuse('domain_rule_violated', 'impact_changes_marks', 'resolution');
  const difference = await quantityDifference(ctx, sheet);
  if (Object.keys(difference).length === 0) throw refuse('domain_rule_violated', 'nothing_to_carry', 'resolution');
  const target = await nextOpenSheet(ctx, sheet.relationshipId, LocalDate.addDays(sheet.endsOn, 1));
  if (!target) throw refuse('domain_rule_violated', 'no_open_sheet', 'resolution');
  const period = await findPeriod(ctx, sheet.periodId);
  const [row] = await ctx.tx.insert(worktimeCarriedDifference).values({
    organizationId: ctx.organization.id,
    personId: sheet.personId,
    relationshipId: sheet.relationshipId,
    legalEntityId: sheet.legalEntityId,
    targetSheetId: target.id,
    originSheetId: sheet.id,
    originDay: LocalDate.max(impact.touched.from, sheet.startsOn),
    originCompetence: period.competence,
    impactId: impact.id,
    cause: impact.stream ?? impact.timeline ?? 'change',
    quantities: difference,
    createdBy: actorId(ctx),
  }).returning();
  if (!row) throw new TypeError('The Carried Difference was not inserted');
  await worktimePeriods.resolveImpact(ctx, { impactId: impact.id, resolution: 'adjusted', note: note ?? `carried:${row.id}` });
  await recordAuditEvent(ctx, {
    action: 'worktime.carried_difference.created',
    subject: { kind: carriedDifferenceKind, id: row.id, personId: sheet.personId, employmentRelationshipId: sheet.relationshipId, legalEntityId: sheet.legalEntityId },
    changes: [{ table: worktimeCarriedDifference, id: row.id, fields: [worktimeCarriedDifference.quantities, worktimeCarriedDifference.targetSheetId] }],
  });
  await publish(ctx, carriedDifferenceCreated, {
    subject: { kind: carriedDifferenceKind, id: row.id },
    legalEntityId: sheet.legalEntityId,
    data: { carriedDifferenceId: row.id, relationshipId: sheet.relationshipId, targetSheetId: target.id },
  });
  return { impactId: impact.id, resolution: 'adjusted', sheetId: sheet.id, carriedDifferenceId: row.id };
});
