/**
 * The Time Statement on the server: building its model from the record, issuing it at closing as a
 * Document with an Acceptance at the `acknowledgement` level, and the worker's response.
 *
 * - `buildStatement(ctx, sheet, { provisional })`: the model (`domain/statement.ts` renders it).
 * - `issueStatement(ctx, sheet)`: stores the HTML snapshot as a Document of class `time` attached to
 *   the sheet version (its hash goes into the evidence chain through the documents kernel) and asks
 *   the worker to acknowledge it. Closing stores it for the Organization under its own capability
 *   (`huvela.time.close`, checked by `closeSheets`), so the closer needs no `huvela.documents.manage`.
 *   A reopened sheet's next closing issues a successor statement for the new version; the earlier
 *   one and its Acceptance stay with their version.
 * - `acknowledgeStatement(ctx, { sheetId, contentHash, locale? })`: the worker acknowledges; seeing
 *   is not agreeing. Never a gate of closing.
 * - `contestStatement(ctx, { sheetId, day?, text })`: the worker contests the statement (or one of
 *   its days), through the `treatment` group's Contest.
 * - Silence never acknowledges: after `worktime.statement_response_days` (ten by default) the due
 *   work `worktime.statementResponseDue` records `not_acknowledged` with the date the statement was
 *   made available, unless the Acceptance was given meanwhile by another path.
 */
import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import { z } from 'zod';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { acceptDocument, acceptanceStatus, requestAcceptanceFor, storeDocumentFor } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { resolveRuleParameter } from '../../../kernel/rules';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate } from '../../../kernel/time';
import { facts } from '../../people';
import { punches } from '../../timeclock';
import { loadExpectedDays, statementResponseDays } from '../arrangements';
import { findScheduleVersion } from '../arrangements/catalogue';
import { approvedAuthorisations } from '../results/overtime';
import { openContest, treatmentInputs } from '../treatment';
import { worktimeTreatmentRequest } from '../treatment/schema';
import { relationshipSubject } from '../treatment/shared';
import { sheetDays, weeklyQuantities } from './adapters';
import { findPeriod } from './calendars';
import { type StatementDay, type StatementMark, type StatementModel, type StatementTimeline, renderStatement, statementLocale } from './domain/statement';
import { timeSheetKind } from './kinds';
import { closingBank } from './ports';
import { worktimeCarriedDifference, worktimeTimeSheet } from './schema';
import { type SheetRow, lockSheet, refuse, sheetSubject } from './shared';

/** The Document type statements are stored under (a starter item of the documents Catalog, from this group's defaults). */
export const STATEMENT_DOCUMENT_TYPE = 'time_statement';

/** The days a statement waits for an answer when no Rule Parameter resolves. */
const DEFAULT_RESPONSE_DAYS = 10;

/** The partition kinds whose sum is the time worked. */
const WORKED = ['regular', 'overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday'];

export const statementResponseWork = defineWorkKind('worktime.statementResponseDue', z.object({ sheetId: Id.schema }));

/** The sheet as the bank port sees it. */
export const closingSheet = (sheet: SheetRow) => ({
  id: sheet.id,
  relationshipId: sheet.relationshipId,
  personId: sheet.personId,
  legalEntityId: sheet.legalEntityId,
  startsOn: sheet.startsOn,
  endsOn: sheet.endsOn,
  sheetVersion: sheet.sheetVersion,
  final: sheet.final,
});

/** The statement's model, from the record as it stands (a closed sheet's days are pinned). */
export async function buildStatement(ctx: OperationContext, sheet: SheetRow, options: { provisional: boolean }): Promise<StatementModel> {
  const entity = await getLegalEntity(ctx, { id: sheet.legalEntityId });
  const names = await people(ctx).displayNames(ctx, { personIds: [sheet.personId], purpose: 'formal' });
  const relationship = await facts(ctx, { relationshipId: sheet.relationshipId, date: sheet.startsOn, groups: [] });
  const period = await findPeriod(ctx, sheet.periodId);
  const range = { relationshipIds: [sheet.relationshipId], from: sheet.startsOn, to: sheet.endsOn };
  const marks = await punches(ctx, { ...range, from: LocalDate.addDays(range.from, -1), to: LocalDate.addDays(range.to, 1) });
  const treatment = await treatmentInputs(ctx, range);
  const days = await sheetDays(ctx, range);
  const expected = await loadExpectedDays(ctx, range);
  const expectedByDay = expected.days.get(sheet.relationshipId);
  const arrangementsByDay = expected.arrangements.get(sheet.relationshipId);
  const schedules = new Map(await Promise.all([...new Set([...(arrangementsByDay?.values() ?? [])].flatMap(row => row?.scheduleVersionId ? [row.scheduleVersionId] : []))]
    .map(async versionId => [versionId, await findScheduleVersion(ctx, { versionId })] as const)));
  const requests = await ctx.tx.select({
    day: worktimeTreatmentRequest.operationalDay,
    origin: worktimeTreatmentRequest.origin,
    reason: worktimeTreatmentRequest.reason,
    author: worktimeTreatmentRequest.requestedBy,
    authorPerson: worktimeTreatmentRequest.requesterPersonId,
    approver: worktimeTreatmentRequest.appliedBy,
    approvalCase: worktimeTreatmentRequest.approvalCaseId,
  })
    .from(worktimeTreatmentRequest)
    .where(and(
      eq(worktimeTreatmentRequest.organizationId, ctx.organization.id),
      eq(worktimeTreatmentRequest.relationshipId, sheet.relationshipId),
      gte(worktimeTreatmentRequest.operationalDay, sheet.startsOn),
      lte(worktimeTreatmentRequest.operationalDay, sheet.endsOn),
      eq(worktimeTreatmentRequest.state, 'applied'),
    )).orderBy(asc(worktimeTreatmentRequest.createdAt), asc(worktimeTreatmentRequest.id));
  const authors = await people(ctx).displayNames(ctx, { personIds: [...new Set(requests.flatMap(row => row.authorPerson ? [row.authorPerson] : []))], purpose: 'formal' });
  const raw = new Map(marks.map(mark => [mark.journalId, mark]));
  const included = new Map<string, string | null>(treatment.included.map(item => [item.operationId, item.reasonCode]));
  const results = new Map(days.map(day => [day.day, day]));
  const arrangements: NonNullable<StatementModel['arrangements']>[number][] = [];
  const statementDays: StatementDay[] = [];
  let previousArrangement: typeof arrangements[number] | undefined;
  for (let day = sheet.startsOn; day <= sheet.endsOn; day = LocalDate.addDays(day, 1)) {
    const result = results.get(day);
    const expectedDay = expectedByDay?.get(day);
    const arrangement = arrangementsByDay?.get(day);
    const schedule = arrangement?.scheduleVersionId ? schedules.get(arrangement.scheduleVersionId) : null;
    if (arrangement && schedule) {
      const basis = (value: typeof arrangement.controlBasis) => value && { kind: value.kind, ref: value.ref, reasonCode: value.reasonCode };
      const reading = { schedule: schedule.name, scheduleVersion: schedule.versionNumber, controlMode: arrangement.controlMode, controlBasis: basis(arrangement.controlBasis), regimeBasis: basis(arrangement.regimeBasis) };
      const previous = previousArrangement && { ...previousArrangement, from: day, to: day };
      const current = { from: day, to: day, ...reading };
      if (previousArrangement && JSON.stringify(previous) === JSON.stringify(current)) {
        previousArrangement = { ...previousArrangement, to: day };
        arrangements[arrangements.length - 1] = previousArrangement;
      }
      else {
        previousArrangement = current;
        arrangements.push(current);
      }
    }
    else {
      previousArrangement = undefined;
    }
    const evidence: (StatementMark & { id: string; at: Instant })[] = [];
    const project = (id: string, at: Instant, source: StatementMark['source'], reason: string | null, punch?: typeof marks[number], direction?: 'in' | 'out') => {
      const zone = punch?.timeZone ?? expectedDay?.zone;
      if (!zone) return;
      const local = Instant.inZone(at, zone);
      evidence.push({ id, at, date: local.date, time: local.time, source, recorder: punch?.recorderName ?? punch?.recorderId ?? null, recorderId: punch?.recorderId ?? null, classification: punch?.classification ?? null, reason, direction });
    };
    const content = result?.content;
    const seen = new Set<string>();
    for (const mark of [...(content?.marks ?? []), ...(content?.derivedMarks ?? [])]) {
      if (seen.has(mark.id)) continue;
      seen.add(mark.id);
      project(mark.id, mark.at, mark.source === 'exception' ? 'predefined' : mark.source, included.get(mark.id) ?? null, mark.journalId ? raw.get(mark.journalId) : undefined);
    }
    for (const item of treatment.disregarded.filter(item => item.operationalDay === day)) {
      const punch = raw.get(item.journalId);
      if (punch) project(item.journalId, punch.punchedAt, 'disregarded', item.reasonCode, punch);
    }
    for (const item of treatment.declared.filter(item => item.operationalDay === day)) {
      project(`${item.id}:start`, item.startsAt, 'declared', item.reasonCode, undefined, 'in');
      project(`${item.id}:end`, item.endsAt, 'declared', item.reasonCode, undefined, 'out');
    }
    evidence.sort((a, b) => Instant.compare(a.at, b.at) || a.id.localeCompare(b.id));
    const timeline: StatementTimeline | null = content
      ? {
          relationshipId: sheet.relationshipId,
          date: day,
          fresh: result?.resultId ? 'stored' : 'computed',
          zone: content.zone,
          window: content.window,
          marks: evidence.map(({ id, at, source }) => ({ id, at, source: source === 'predefined' ? 'exception' : source })),
          derivedMarks: [],
          orphans: content.orphans,
          slices: content.slices.map(({ from, to, kind, tags }) => ({ from, to, kind, tags: { band: tags.band, night: tags.night, extension: tags.extension, dayKind: tags.dayKind, source: tags.source } })),
          quantities: content.quantities,
          findings: content.findings.map(({ kind, severity, anchor, pack }) => ({ kind, severity, anchor, pack, fingerprint: '', params: {}, acknowledged: false, acknowledgeable: false })),
          completeness: content.completeness,
          state: content.state,
          expected: expectedDay
            ? {
                state: expectedDay.state,
                reason: expectedDay.reason,
                kind: expectedDay.kind,
                remainingSeconds: expectedDay.remainingSeconds,
                segments: expectedDay.segments.map(({ kind, from, to }) => ({ kind, from, to })),
                excused: expectedDay.excused.map(({ from, to }) => ({ from, to })),
              }
            : null,
        }
      : null;
    const quantities = result?.quantities ?? {};
    statementDays.push({
      date: day,
      marks: evidence.map(({ at, date, time, source, recorder, recorderId, classification, reason, direction }) => ({ instant: at, date, time, source, recorder, recorderId, classification, reason, direction })),
      treatments: requests.filter(row => row.day === day).map(row => ({
        origin: row.origin,
        reason: row.reason,
        author: (row.authorPerson && authors.get(row.authorPerson)) || row.author,
        approver: row.approvalCase ? row.approver : null,
      })),
      timeline,
      expectedSeconds: result ? quantities.expected ?? 0 : null,
      workedSeconds: result ? quantities.worked ?? WORKED.reduce((sum, key) => sum + (quantities[key] ?? 0), 0) : null,
      quantities,
      findings: [...new Set([
        ...(result?.findings ?? []).filter(finding => finding.severity !== 'info').map(finding => finding.kind),
        ...(sheet.frozen?.bank?.findings ?? []).filter(finding => finding.day === day).map(finding => finding.kind),
      ])],
    });
  }
  const totals: Record<string, number> = { ...(sheet.frozen?.periodQuantities ?? {}) };
  if (sheet.frozen === null) {
    for (const day of days) {
      for (const [key, value] of Object.entries(day.quantities)) totals[key] = (totals[key] ?? 0) + value;
    }
    const weekly = await weeklyQuantities(ctx, sheet.relationshipId, sheet.startsOn, sheet.endsOn);
    for (const [key, value] of Object.entries(weekly.quantities)) totals[key] = (totals[key] ?? 0) + value;
  }
  const bank = await closingBank()?.statement(ctx, closingSheet(sheet), sheet.frozen?.bank?.findings ?? []) ?? null;
  const authorisations = (await approvedAuthorisations(ctx, range)).get(sheet.relationshipId) ?? [];
  const carried = await ctx.tx.select({ originCompetence: worktimeCarriedDifference.originCompetence, quantities: worktimeCarriedDifference.quantities })
    .from(worktimeCarriedDifference)
    .where(and(eq(worktimeCarriedDifference.organizationId, ctx.organization.id), eq(worktimeCarriedDifference.targetSheetId, sheet.id)))
    .orderBy(asc(worktimeCarriedDifference.createdAt));
  return {
    locale: statementLocale(ctx.organization.locales[0]),
    provisional: options.provisional,
    employer: { name: entity.legalName, taxId: entity.taxIdFormatted },
    worker: { name: names.get(sheet.personId) ?? '', registrationNumber: relationship.registrationNumber },
    period: { from: sheet.startsOn, to: sheet.endsOn, competence: period.competence },
    sheetVersion: sheet.sheetVersion,
    response: options.provisional ? null : sheet.workerResponse,
    days: statementDays,
    arrangements,
    authorisations: authorisations.map(({ from, to, maxSeconds }) => ({ from, to, maxSeconds })),
    totals,
    bank,
    carried,
  };
}

/** Days to answer a statement: the resolved `worktime.statement_response_days`, else ten. */
async function responseDays(ctx: OperationContext, sheet: SheetRow): Promise<number> {
  try {
    const resolved = await resolveRuleParameter(ctx, { parameter: statementResponseDays, relationshipId: sheet.relationshipId, date: sheet.endsOn });
    if (resolved.status === 'resolved' && typeof resolved.value === 'number' && resolved.value > 0) return resolved.value;
  }
  catch {
    // No source answers for this relationship: the default applies.
  }
  return DEFAULT_RESPONSE_DAYS;
}

export interface IssuedStatement {
  readonly documentId: Id;
  readonly versionId: Id;
  readonly acceptanceRequestId: Id;
  readonly model: StatementModel;
}

/** Stores the statement of a closing sheet version, asks for the worker's acknowledgement and schedules the silence rule. */
export async function issueStatement(ctx: CommandContext, sheet: SheetRow): Promise<IssuedStatement> {
  const model = await buildStatement(ctx, sheet, { provisional: false });
  const html = renderStatement(model);
  const document = await storeDocumentFor(ctx, {
    type: STATEMENT_DOCUMENT_TYPE,
    relationshipId: sheet.relationshipId,
    subject: { kind: timeSheetKind, id: sheet.id },
    dataClass: 'time',
    title: `${sheet.startsOn} – ${sheet.endsOn} (v${sheet.sheetVersion})`,
    file: { name: `time-statement-${sheet.startsOn}-${sheet.endsOn}-v${sheet.sheetVersion}.html`, bytes: new TextEncoder().encode(html), generated: 'text/html' },
  });
  if (!document.current) throw new TypeError('The statement was stored without a version');
  const request = await requestAcceptanceFor(ctx, {
    documentId: document.id,
    personId: sheet.personId,
    relationshipId: sheet.relationshipId,
    level: 'acknowledgement',
    subject: { kind: timeSheetKind, id: sheet.id },
  });
  const zone = (await getLegalEntity(ctx, { id: sheet.legalEntityId })).timeZone;
  const due = LocalDate.addDays(Instant.inZone(ctx.clock.now(), zone).date, await responseDays(ctx, sheet));
  await schedule(ctx, statementResponseWork, {
    subject: { kind: timeSheetKind, id: sheet.id },
    key: sheet.id,
    due: { date: due, timeZone: zone },
    payload: { sheetId: sheet.id },
  });
  return { documentId: document.id, versionId: document.current.id, acceptanceRequestId: request.id, model };
}

/** Records the worker's response on a sheet version, with its audit event. */
async function respond(ctx: CommandContext, row: SheetRow, response: 'acknowledged' | 'contested' | 'not_acknowledged'): Promise<void> {
  await ctx.tx.update(worktimeTimeSheet).set({ workerResponse: response, responseAt: ctx.clock.now(), version: row.version + 1 }).where(eq(worktimeTimeSheet.id, row.id));
  await recordAuditEvent(ctx, {
    action: `worktime.statement.${response}`,
    subject: sheetSubject(row),
    changes: [{ table: worktimeTimeSheet, id: row.id, fields: [{ column: worktimeTimeSheet.workerResponse, from: row.workerResponse, to: response }] }],
  });
}

/**
 * Due work: a statement nobody answered is `not_acknowledged` (the sheet keeps `availableAt`, the
 * date it was made available). Silence never acknowledges; an Acceptance given meanwhile by another
 * path is recorded as `acknowledged` instead.
 */
export async function markNotAcknowledged(ctx: CommandContext, work: { readonly payload: { sheetId: Id } }): Promise<void> {
  const [row] = await ctx.tx.select().from(worktimeTimeSheet)
    .where(and(eq(worktimeTimeSheet.organizationId, ctx.organization.id), eq(worktimeTimeSheet.id, work.payload.sheetId)))
    .for('update');
  if (!row || row.workerResponse !== 'pending' || row.state !== 'closed') {
    if (row) await recordAuditEvent(ctx, { action: 'worktime.statement.response_due_unchanged', subject: sheetSubject(row) });
    return;
  }
  const accepted = row.acceptanceRequestId ? (await acceptanceStatus(ctx, { requestId: row.acceptanceRequestId })).state === 'accepted' : false;
  await respond(ctx, row, accepted ? 'acknowledged' : 'not_acknowledged');
}

/** The viewer's own sheet, locked; another person's is refused. */
async function ownSheet(ctx: CommandContext, sheetId: Id): Promise<SheetRow> {
  const row = await lockSheet(ctx, sheetId);
  const me = await linkedPersonOf(ctx);
  if (me === null || me !== row.personId) throw refuse('no_access', 'not_your_statement', 'sheetId');
  return row;
}

export const acknowledgeStatement = defineCommand('worktime.acknowledgeStatement', async (ctx, input: { sheetId: Id; contentHash: string; locale?: string | null }): Promise<{ sheetId: Id; response: 'acknowledged' }> => {
  const row = await ownSheet(ctx, input.sheetId);
  if (row.state !== 'closed' || row.acceptanceRequestId === null) throw refuse('domain_rule_violated', 'statement_not_issued', 'sheetId');
  if (row.workerResponse === 'acknowledged') throw refuse('domain_rule_violated', 'already_acknowledged', 'sheetId');
  await acceptDocument(ctx, { requestId: row.acceptanceRequestId, contentHash: input.contentHash, locale: input.locale ?? null, confirmed: true });
  await respond(ctx, row, 'acknowledged');
  return { sheetId: row.id, response: 'acknowledged' };
});

export const contestStatement = defineCommand('worktime.contestStatement', async (ctx, input: { sheetId: Id; day?: LocalDate | null; text: string }): Promise<{ sheetId: Id; contestId: Id }> => {
  const row = await ownSheet(ctx, input.sheetId);
  if (!row.isCurrent || row.state === 'discarded') throw refuse('domain_rule_violated', 'sheet_not_current', 'sheetId');
  const day = input.day ? LocalDate.parse(input.day) : null;
  if (day !== null && (day < row.startsOn || day > row.endsOn)) throw refuse('invalid_input', 'day_outside_sheet', 'day');
  const contest = await openContest(ctx, {
    subject: await relationshipSubject(ctx, row.relationshipId),
    target: 'statement',
    targetId: row.id,
    day,
    text: input.text,
    contestedAuthor: row.closedBy,
  });
  if (row.state === 'closed' && row.workerResponse !== 'contested') await respond(ctx, row, 'contested');
  return { sheetId: row.id, contestId: contest.id };
});

/** Sheets by id. */
export async function sheetsById(ctx: OperationContext, ids: readonly Id[]): Promise<SheetRow[]> {
  if (ids.length === 0) return [];
  return ctx.tx.select().from(worktimeTimeSheet)
    .where(and(eq(worktimeTimeSheet.organizationId, ctx.organization.id), inArray(worktimeTimeSheet.id, [...ids])));
}
