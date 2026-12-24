import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { attributePunch, attributionInbox, importRecorderFile, journalSourceFile, saveProgramRegistration, saveRecorder } from '../../../server/areas/timeclock';
import { accessLog } from '../../../server/kernel/audit/schema';
import { identifiersOf, movementApplied } from '../../../server/areas/people';
import { observations, publishScale, saveCompetency, standingOfPerson } from '../../../server/areas/competencies';
import { defaults as competenciesDefaults } from '../../../server/areas/competencies/defaults';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { changeSession, correctRecord, publishItemVersion, recordAttendance, saveInstructor, saveItem, scheduleSession, sealSession } from '../../../server/areas/learning';
import { defaults as timeclockDefaults } from '../../../server/areas/timeclock/defaults';
import statementRoute from '../../../server/api/huvela/ui/worktime/me/statements/[sheetId].get';
import inspectionRoute from '../../../server/api/huvela/ui/worktime/inspection.post';
import {
  acceptHandoff, acknowledgeStatement, closeSheets, closedPeriodFacts, closingProgress, contestStatement, decideTreatment, drainDirtyMarks, exportHandoff, generateStatutoryFile, handoff, handoffDiff,
  inspectionExport, markReviewed, mySheetStatement, reopenSheet, registerAbsenceSource, requestTreatment, resolveTimeImpact, saveTimePeriodCalendar, timeImpacts,
  recompute, timePeriods, timeSheet, timeSheets, waiveGate,
} from '../../../server/areas/worktime';
import { defaults as worktimeDefaults } from '../../../server/areas/worktime/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { addCalendarDay } from '../../../server/kernel/calendar';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { defineCommand } from '../../../server/kernel/http';
import { newId, subjectKinds } from '../../../server/kernel/ids';
import { drainOutbox, publish } from '../../../server/kernel/outbox';
import { isWatched } from '../../../server/kernel/periods';
import { Duration } from '../../../server/kernel/quantities';
import { registerCandidateSource } from '../../../server/kernel/rules';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { getLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { serialiseAfd } from '../../../server/packs/br/timeclock/domain/afd';
import { describeAccessCases, expectAuditEvent, grantFor, recordTestAuditEvent } from '../../support';
import { administrator, brazilianEntity, hire, worker } from '../timeclock/world';
import { punchAt, sp } from './results-world';

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentDefaults);
registerDefaults('timeclock', timeclockDefaults);
registerDefaults('worktime', worktimeDefaults);
registerDefaults('org', orgDefaults);
registerDefaults('competencies', competenciesDefaults);

async function world(options: { startDay?: number; missingExit?: boolean; formal?: boolean } = {}) {
  const clock = manualClock(sp('2026-11-16', '12:00'));
  const t = await administrator({ clock });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.time.view', 'huvela.time.close', 'huvela.time.treat', 'huvela.time.export'] });
  const legalEntityId = await brazilianEntity(t);
  const start = '2026-11-12';
  const manager = await hire(t, { legalEntityId, start });
  const report = await hire(t, { legalEntityId, start, managerId: manager.relationshipId });
  const managerSession = await worker(t, manager);
  managerSession.session.grant('huvela.team.use', 'huvela.time.review', 'huvela.approvals.decide');
  const reportSession = await worker(t, report);
  reportSession.session.grant('huvela.time.request');
  const w = { t, clock, legalEntityId, manager, report, managerSession, reportSession };
  const marks = [sp(start, '08:00'), sp(start, '12:00'), sp(start, '13:00')];
  if (!options.missingExit) marks.push(sp(start, '17:00'));
  let originalAfd: string | undefined;
  if (options.formal) {
    const serial = '00000000000000001';
    const recorder = await saveRecorder(t.ctx, {
      legalEntityId, establishmentId: report.establishmentId, kind: 'external_device', name: 'Formal fixture', classification: 'rep_c',
      externalIdentity: { maker: null, model: null, serial, program: null },
    });
    const identifiers = await identifiersOf(t.ctx, { personId: report.personId });
    const cpf = identifiers.items[0]!.value!;
    const entity = await getLegalEntity(t.ctx, { id: legalEntityId });
    const date = LocalDate.parse(start);
    const bytes = serialiseAfd({ layout: 'afd', version: '003', employer: { taxId: entity.taxId, name: entity.legalName }, recorderNumber: serial,
      from: date, to: date, generatedAt: null, records: marks.map((at, index) => ({
        kind: 'punch', line: 0, sequence: index + 1, at, worker: { scheme: 'cpf', value: cpf }, recordedAt: null, collector: null, online: null, hash: null,
      })) }, { classification: 'rep_c', zone: TimeZone.parse('America/Sao_Paulo') });
    originalAfd = Buffer.from(bytes).toString('base64');
    const imported = await importRecorderFile(t.ctx, { recorderId: recorder.id, file: { name: 'original.txt', content: originalAfd } });
    await journalSourceFile(t.ctx, { sourceFileId: imported.sourceFile.id });
    const inbox = await attributionInbox(t.ctx, { recorderId: recorder.id });
    await attributePunch(t.ctx, { journalId: inbox.items[0]!.journalId, relationshipId: report.relationshipId, reason: 'Test certificate' });
  }
  else await punchAt(w, ...marks);
  await saveTimePeriodCalendar(t.ctx, {
    legalEntityId, effectiveFrom: LocalDate.parse(start), startDay: options.startDay ?? 13, competenceRule: 'end_month',
    reviewDays: 3, closingDays: 5, managerReviewGate: true,
  });
  const period = (await timePeriods(t.ctx, { legalEntityId })).find(item => item.startsOn <= start && item.endsOn >= start)!;
  const sheets = (await timeSheets(t.ctx, { lens: 'time', timePeriodId: period.id })).sheets;
  const ready = sheets.find(item => item.relationshipId === report.relationshipId)!;
  const blocked = sheets.find(item => item.relationshipId === manager.relationshipId)!;
  return { ...w, start, period, ready, blocked, originalAfd };
}

async function closeReport(w: Awaited<ReturnType<typeof world>>) {
  await waiveGate(w.t.ctx, { sheetId: w.ready.id, gate: 'manager_review', reason: 'Manager unavailable' });
  return expectAuditEvent(w.t, { action: 'worktime.time_sheet.closed', subject: { kind: 'worktime_time_sheet', id: w.ready.id } },
    () => closeSheets(w.t.ctx, { sheetIds: [w.ready.id, w.blocked.id] }));
}

it('credits only the unpunched part of statutory training and records an impact when corrected after closing', async () => {
  const w = await world();
  const { t, report, manager, legalEntityId, start } = w;
  await grantFor(t, t, { capabilities: ['huvela.learning.record', 'huvela.learning.correct'], dataClasses: ['development'] });
  await grantFor(t, t, { capabilities: ['huvela.competencies.view'], dataClasses: ['development', 'employment'] });
  const copy = (text: string) => ({ 'pt-br': text });
  const scale = await publishScale(t.ctx, { family: 'proficiencia', name: copy('Proficiência'), levels: ['Básico', 'Avançado'].map(name => ({ name: copy(name), anchor: copy(`Nível ${name}`) })) });
  const competency = await saveCompetency(t.ctx, { code: 'ALTURA', name: copy('Altura'), kind: 'skill', groupCode: 'technical', scaleVersionId: scale.id });
  const standingBefore = await standingOfPerson(t.ctx, { personId: report.personId });
  const instructor = await saveInstructor(t.ctx, { personId: manager.personId, name: 'Instrutor', qualification: 'Treinamento de segurança' });
  const draft = await saveItem(t.ctx, { code: 'height', definition: { title: 'Trabalho em altura', trainingStandard: 'nr_35_height', competencyIds: [competency.id], activities: [
    { key: 'roll_call', kind: 'session_attendance', required: true },
  ] } });
  const itemVersion = await publishItemVersion(t.ctx, { itemId: draft.id });
  const date = { from: sp(start, '11:00'), to: sp(start, '14:00'), place: 'Fábrica', zone: TimeZone.parse('America/Sao_Paulo') };
  const session = await scheduleSession(t.ctx, { itemVersionId: itemVersion.id, legalEntityId, dates: [date], seats: 8, instructorIds: [instructor.id] });
  const open = await changeSession(t.ctx, { ...session.plan, sessionId: session.id, state: 'open' });
  await recordAttendance(t.ctx, { sessionId: session.id, sessionDateId: open.plan.dates[0]!.id, rows: [{ relationshipId: report.relationshipId, mark: { state: 'present' } }] });
  const closed = await changeSession(t.ctx, { ...open.plan, sessionId: session.id, state: 'closed' });
  await changeSession(t.ctx, { ...closed.plan, sessionId: session.id, state: 'held' });
  const { recordIds: [recordId] } = await sealSession(t.ctx, { sessionId: session.id });
  await drainOutbox(t.ctx);
  expect((await observations(t.ctx, { personId: report.personId })).observations).toMatchObject([
    { code: 'ALTURA', source: 'learning_completed', competencyVersionId: itemVersion.definition.competencyVersionIds?.[0], ref: { id: recordId } },
  ]);
  expect(await standingOfPerson(t.ctx, { personId: report.personId })).toEqual(standingBefore);
  await closeReport(w);
  const statement = () => mySheetStatement(w.reportSession.ctx, { sheetId: w.ready.id });
  expect((await statement()).model.totals.worked).toBe(32_400);
  await correctRecord(t.ctx, { recordId: recordId!, reason: 'A turma não compareceu', intervals: [] });
  await drainOutbox(t.ctx);
  expect((await timeImpacts(t.ctx, { timePeriodId: w.period.id })).items).toContainEqual(expect.objectContaining({ sheetId: w.ready.id, stream: 'worktime.declared_time' }));
  expect((await statement()).model.totals.worked).toBe(32_400);
});

describe('closing a Time Period', () => {
  it('lists open sheets with a month of missing results without repeating employment reads per parameter', async () => {
    const t = await administrator({ clock: manualClock(sp('2026-11-16', '12:00')) });
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: ['huvela.time.view'] });
    const legalEntityId = await brazilianEntity(t);
    for (let i = 0; i < 4; i++) await hire(t, { legalEntityId });
    const from = LocalDate.parse('2026-10-01');
    await saveTimePeriodCalendar(t.ctx, {
      legalEntityId, effectiveFrom: from, startDay: 1, competenceRule: 'end_month',
      reviewDays: 3, closingDays: 5, managerReviewGate: true,
    });
    const period = (await timePeriods(t.ctx, { legalEntityId })).find(item => item.startsOn === from)!;
    const employment = vi.spyOn(t.people, 'employment');
    try {
      const list = await timeSheets(t.ctx, { lens: 'time', timePeriodId: period.id });
      expect(list.sheets.map(sheet => sheet.computedState)).toEqual(Array(4).fill('blocked'));
      // Visibility and rule resolution may each read a relationship, but not on every day.
      expect(employment.mock.calls.length).toBeLessThanOrEqual(8);
    }
    finally {
      employment.mockRestore();
    }
  }, 30_000);

  it('loads progress and the sheet list without reclassifying clean days when the latest day is missing', async () => {
    const w = await world();
    const from = LocalDate.parse('2026-11-13');
    const lastStored = LocalDate.parse('2026-11-15');
    const missing = LocalDate.parse('2026-11-16');
    const period = (await timePeriods(w.t.ctx, { legalEntityId: w.legalEntityId })).find(item => item.startsOn === from)!;
    await defineCommand('test.prepareClosingRead', async (ctx) => {
      await drainDirtyMarks(ctx, w.legalEntityId);
      await recompute(ctx, { relationshipIds: [w.manager.relationshipId, w.report.relationshipId], from, to: lastStored });
    })(w.t.ctx, {});
    const dates = new Set<LocalDate>();
    const unregister = registerCandidateSource({
      name: 'test.closingRead',
      async gather(_ctx, input) {
        if (input.parameter.key.startsWith('worktime.')) dates.add(input.date);
        return { candidates: [], readings: [] };
      },
    });
    try {
      const scope = { timePeriodId: period.id };
      const [progress, list] = await Promise.all([
        closingProgress(w.t.ctx, scope),
        timeSheets(w.t.ctx, { lens: 'time', ...scope }),
      ]);
      expect(progress.totals.counts.blocked).toBe(2);
      expect(list.sheets.map(sheet => sheet.computedState)).toEqual(['blocked', 'blocked']);
      expect(progress.sheets).toEqual(list.sheets);
      expect([...dates]).toEqual([missing]);
    }
    finally {
      unregister();
    }
  });

  it('attributes a split week once, to the sheet containing the end of the legal week', async () => {
    const w = await world();
    const boundary = LocalDate.parse('2026-11-13');
    const unregister = registerAbsenceSource({
      id: 'test.closingAbsence',
      excused: async (_ctx, input) => {
        const intervals = [];
        if (input.relationshipIds.includes(w.report.relationshipId)) {
          for (let date = LocalDate.max(input.from, LocalDate.parse(w.start)); date <= input.to; date = LocalDate.addDays(date, 1)) {
            intervals.push({ relationshipId: w.report.relationshipId, date, wholeDay: true, from: null, to: null, paid: date !== w.start, countsAsWorked: false, reasonClass: date === w.start ? 'unjustified' : 'vacation', provisional: false, sourceRef: `test-absence:${date}` });
          }
        }
        return { state: 'known', intervals };
      },
    });
    try {
      const next = (await timePeriods(w.t.ctx, { legalEntityId: w.legalEntityId })).find(item => item.startsOn === boundary)!;
      const later = (await timeSheets(w.t.ctx, { lens: 'time', timePeriodId: next.id })).sheets.find(item => item.relationshipId === w.report.relationshipId)!;
      expect((await mySheetStatement(w.reportSession.ctx, { sheetId: w.ready.id })).model.totals.weekly_rest_lost_days).toBeUndefined();
      expect((await mySheetStatement(w.reportSession.ctx, { sheetId: later.id })).model.totals.weekly_rest_lost_days).toBe(1);
      expect((await closeReport(w)).closed).toEqual([w.ready.id]);
      // A full-day absence zeroes the remaining expectation, but not the scheduled denominator.
      expect(await closedPeriodFacts(w.t.ctx, { relationshipIds: [w.report.relationshipId], period: { from: LocalDate.parse(w.start), to: LocalDate.parse(w.start) } }))
        .toMatchObject([{ origin: 'native', scheduled_seconds: 28800 }]);
      w.clock.set(sp('2026-12-17', '12:00'));
      await waiveGate(w.t.ctx, { sheetId: later.id, gate: 'manager_review', reason: 'Manager unavailable' });
      expect(await closeSheets(w.t.ctx, { sheetIds: [later.id] })).toMatchObject({ closed: [later.id], refused: [] });
      const first = await handoff(w.t.ctx, { legalEntityId: w.legalEntityId, timePeriodId: w.period.id });
      const second = await handoff(w.t.ctx, { legalEntityId: w.legalEntityId, timePeriodId: next.id });
      expect(first.quantities.filter(item => item.kind === 'weekly_rest_lost')).toEqual([]);
      expect(second.quantities.filter(item => item.kind === 'weekly_rest_lost')).toEqual([expect.objectContaining({ value: 1 })]);
      await punchAt(w, sp(w.start, '17:15'));
      expect((await timeImpacts(w.t.ctx, { timePeriodId: next.id })).items).toContainEqual(expect.objectContaining({ sheetId: later.id, stream: 'timeclock.punch' }));
    }
    finally {
      unregister();
    }
  }, 90_000);

  it('shows an included mark, its reason and the treatment decision in the issued evidence', async () => {
    const w = await world({ missingExit: true });
    const asked = await requestTreatment(w.reportSession.ctx, {
      relationshipId: w.report.relationshipId,
      day: LocalDate.parse(w.start),
      operations: [{ kind: 'include', direction: 'out', instant: sp(w.start, '17:00'), timeZone: TimeZone.parse('America/Sao_Paulo'), reasonCode: 'forgot_to_punch' }],
      justifications: [],
      reason: 'Saída informada às 17h <revisada>.',
    });
    await decideTreatment(w.managerSession.ctx, { requestId: asked.id, outcome: 'approve' });
    expect((await closeReport(w)).closed).toEqual([w.ready.id]);
    const issued = await mySheetStatement(w.reportSession.ctx, { sheetId: w.ready.id });
    expect(issued.model.days[0]).toMatchObject({
      marks: expect.arrayContaining([expect.objectContaining({ source: 'included', time: '17:00:00', reason: 'forgot_to_punch', recorder: null })]),
      treatments: [{ author: expect.stringContaining('Marta Prado'), approver: w.managerSession.session.user.id }],
    });
    expect(issued.html).toContain('&lt;revisada&gt;');
    expect(issued.html).not.toContain('<revisada>');
  });

  it('maps a closed REP-C sheet to AEJ pairs and re-exports the original AFD bytes', async () => {
    const w = await world({ formal: true });
    await waiveGate(w.t.ctx, { sheetId: w.ready.id, gate: 'acquisition', reason: 'Only one day in the fixture' });
    expect((await closeReport(w)).closed).toEqual([w.ready.id]);
    await grantFor(w.t, w.t, { capabilities: ['huvela.timeclock.inspect'] });
    const result = await inspectionExport(w.t.ctx, { establishmentId: w.report.establishmentId, timePeriodId: w.period.id });
    expect(result.artifact.sheetVersions).toEqual([w.ready.id]);
    const contents = Buffer.from(result.artifact.content, 'base64').toString('latin1');
    expect(contents).toContain('02|1|1|00000000000000001');
    expect(contents.match(/\r\n05\|[^\r]+/g)).toEqual([expect.stringContaining('|1|E|1|O|'), expect.stringContaining('|1|S|1|O|'), expect.stringContaining('|1|E|2|O|'), expect.stringContaining('|1|S|2|O|')]);
    expect(result.files.find(file => file.name.endsWith('-original.txt'))?.content).toBe(w.originalAfd);
  });

  it('issues an immutable inspection draft without managerial marks and hashes every member of the bundle', async () => {
    const w = await world();
    await closeReport(w);
    const input = { establishmentId: w.report.establishmentId, timePeriodId: w.period.id };
    await expect(inspectionExport(w.reportSession.ctx, input)).rejects.toMatchObject({ code: 'no_permission' });
    const scoped = await w.t.asUser({ id: 'inspection-unscoped' }, { permissions: ['huvela.timeclock.inspect'] });
    await expect(inspectionExport(scoped.ctx, input)).rejects.toMatchObject({ code: 'no_access' });
    await grantFor(w.t, w.t, { capabilities: ['huvela.timeclock.inspect'] });
    await expectAuditEvent(w.t, { action: 'timeclock.program.registered' }, () => saveProgramRegistration(w.t.ctx, {
      legalEntityId: w.legalEntityId, program: 'treatment',
      details: { name: 'Fictional Program', release: 'demo', developerKind: 'cnpj', developerNumber: '00000000000000', developerName: 'Fictional Developer', email: 'test@example.invalid' },
    }));
    const aej = await generateStatutoryFile(w.t.ctx, { ...input, kind: 'aej' });
    expect(aej).toMatchObject({ draft: true, signature: null, sheetVersions: [], exclusions: expect.arrayContaining([{ relationshipId: w.report.relationshipId, reason: 'managerial_recorder' }]) });
    expect(aej.name).toMatch(/-DRAFT\.txt$/);
    expect(Buffer.from(aej.content, 'base64').toString('latin1')).toMatch(/\r\n08\|Fictional Program\|demo\|/);
    expect(Buffer.from(aej.content, 'base64').toString('latin1')).not.toMatch(/\r\n05\|/);
    const result = await expectAuditEvent(w.t, { action: 'worktime.inspection.exported' }, () => inspectionExport(w.t.ctx, input));
    expect(result.id).not.toBe(aej.id);
    expect(result.files.map(file => file.name)).toContain(`statement-${w.ready.id}.html`);
    expect(result.manifest.files).toEqual(result.files.map(({ name, content }) => ({ name, sha256: createHash('sha256').update(Buffer.from(content, 'base64')).digest('hex') })));
    const logs = await w.t.db.select().from(accessLog).where(eq(accessLog.organizationId, w.t.organization.id));
    expect(logs).toEqual(expect.arrayContaining([expect.objectContaining({ access: 'aggregate' })]));
  });

  it('lets a manager review their report, refuses their own sheet, and blocks closing on a worker contest', async () => {
    const w = await world();
    await expect(markReviewed(w.managerSession.ctx, { sheetIds: [w.blocked.id] })).rejects.toMatchObject({ code: 'no_access' });
    await expectAuditEvent(w.t, { action: 'worktime.time_sheet.reviewed', subject: { id: w.ready.id } },
      () => markReviewed(w.managerSession.ctx, { sheetIds: [w.ready.id] }));
    await contestStatement(w.reportSession.ctx, { sheetId: w.ready.id, day: LocalDate.parse(w.start), text: 'O horário precisa ser conferido.' });
    const outcome = await closeSheets(w.t.ctx, { sheetIds: [w.ready.id] });
    expect(outcome.closed).toEqual([]);
    expect(outcome.refused[0]?.gates).toContainEqual(expect.objectContaining({ gate: 'open_contest', passed: false }));
  });

  it('freezes the sheet that passes, reports the blocked sheet, and preserves the statement through reopening', async () => {
    const w = await world();
    expect(w.ready.gates).toContainEqual(expect.objectContaining({ gate: 'manager_review', passed: false }));
    const provisional = await mySheetStatement(w.reportSession.ctx, { sheetId: w.ready.id });
    expect(provisional.html).toContain('Standard week');
    expect(provisional.model.days.find(item => item.date === w.start)).toMatchObject({
      timeline: { quantities: { worked: 28_800 } },
      marks: expect.arrayContaining([expect.objectContaining({ source: 'original', recorder: expect.any(String), classification: 'managerial' })]),
    });
    const closed = await closeReport(w);
    expect(closed.closed).toEqual([w.ready.id]);
    expect(closed.refused).toEqual([expect.objectContaining({ sheetId: w.blocked.id, gates: expect.arrayContaining([expect.objectContaining({ gate: 'blocking_findings', passed: false })]) })]);

    const issued = await mySheetStatement(w.reportSession.ctx, { sheetId: w.ready.id });
    expect(issued).toMatchObject({ provisional: false, workerResponse: 'pending', acknowledgement: { contentHash: expect.any(String) } });
    expect(issued.html).toContain('Standard week');
    await expect(mySheetStatement(w.managerSession.ctx, { sheetId: w.ready.id })).rejects.toMatchObject({ code: 'not_found' });
    await acknowledgeStatement(w.reportSession.ctx, { sheetId: w.ready.id, contentHash: issued.acknowledgement!.contentHash, locale: issued.acknowledgement!.locale });
    const current = await timeSheet(w.t.ctx, { lens: 'time', sheetId: w.ready.id });
    await expect(reopenSheet(w.t.ctx, { sheetId: w.ready.id, reason: 'Correction' }, { expectedVersion: current.version - 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    const reopened = await reopenSheet(w.t.ctx, { sheetId: w.ready.id, reason: 'Correction' }, { expectedVersion: current.version });
    expect(reopened).toMatchObject({ sheetVersion: 2 });
    expect(await mySheetStatement(w.reportSession.ctx, { sheetId: w.ready.id })).toMatchObject({ html: issued.html, isCurrent: false, workerResponse: 'acknowledged' });
  });

  it('records silence separately and exposes a late mark as a Period Impact', async () => {
    const w = await world();
    await closeReport(w);
    await punchAt(w, sp(w.start, '17:15'));
    const { items } = await timeImpacts(w.t.ctx, { timePeriodId: w.period.id });
    expect(items).toContainEqual(expect.objectContaining({ sheetId: w.ready.id, stream: 'timeclock.punch' }));
    const impact = items.find(item => item.stream === 'timeclock.punch')!;
    await expect(resolveTimeImpact(w.t.ctx, { impactId: impact.id, resolution: 'carry' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'impact_changes_marks' } });
    const interval = { from: LocalDate.parse(w.start), to: LocalDate.addDays(LocalDate.parse(w.start), 1) };
    for (const [stream, subjectId] of [
      ['worktime.treatment', w.report.relationshipId], ['worktime.declared_time', w.report.relationshipId],
      ['calendar.day', w.legalEntityId], ['rules.resolution', w.report.relationshipId],
    ] as const) {
      expect(await isWatched(w.t.ctx, { stream, subjectId, interval }), stream).toBe(true);
    }
    w.clock.advance(Duration.hours(24 * 15));
    await runDue(w.t.ctx);
    expect(await mySheetStatement(w.reportSession.ctx, { sheetId: w.ready.id })).toMatchObject({ workerResponse: 'not_acknowledged', availableAt: expect.any(String) });
  });

  it('raises an impact when HR applies a treatment to a closed day', async () => {
    const w = await world();
    await closeReport(w);
    await requestTreatment(w.t.ctx, {
      relationshipId: w.report.relationshipId, day: LocalDate.parse(w.start),
      operations: [{ kind: 'include', direction: 'out', instant: sp(w.start, '17:15'), timeZone: TimeZone.parse('America/Sao_Paulo'), reasonCode: 'forgot_to_punch' }],
      justifications: [], reason: 'O horário de saída foi informado ao RH.',
    });
    const { items } = await timeImpacts(w.t.ctx, { timePeriodId: w.period.id });
    const impact = items.find(item => item.stream === 'worktime.treatment');
    expect(impact).toMatchObject({ sheetId: w.ready.id });
    await expect(resolveTimeImpact(w.t.ctx, { impactId: impact!.id, resolution: 'reopen', note: 'Conferir a marca incluída.' }))
      .resolves.toMatchObject({ resolution: 'reopened' });
  });

  it('carries a retroactive holiday classification to the next open sheet without changing the issued revision', async () => {
    const w = await world();
    await closeReport(w);
    await addCalendarDay(w.t.ctx, { legalEntityId: w.legalEntityId, date: LocalDate.parse(w.start), kind: 'public_holiday', label: 'Feriado local' });
    const { items } = await timeImpacts(w.t.ctx, { timePeriodId: w.period.id });
    const impact = items.find(item => item.stream === 'calendar.day');
    expect(impact).toMatchObject({ sheetId: w.ready.id });
    await expect(resolveTimeImpact(w.t.ctx, { impactId: impact!.id, resolution: 'carry' }))
      .resolves.toMatchObject({ resolution: 'adjusted', carriedDifferenceId: expect.any(String) });
    const periods = await timePeriods(w.t.ctx, { legalEntityId: w.legalEntityId });
    const next = periods.find(item => item.startsOn > w.start)!;
    const target = (await timeSheets(w.t.ctx, { lens: 'time', timePeriodId: next.id })).sheets.find(item => item.relationshipId === w.report.relationshipId)!;
    expect((await mySheetStatement(w.reportSession.ctx, { sheetId: target.id })).model.carried).toContainEqual({
      originCompetence: w.period.competence, quantities: expect.objectContaining({ regular: -28_800, overtime_holiday: 28_800 }),
    });
    expect(await handoff(w.t.ctx, { legalEntityId: w.legalEntityId, timePeriodId: w.period.id })).toMatchObject({ revision: 1, sheetIds: [w.ready.id] });
  });
});

const publishTermination = defineCommand('test.closingTermination', async (ctx, input: Pick<Awaited<ReturnType<typeof world>>, 'report' | 'start'>) => {
  await publish(ctx, movementApplied, {
    subject: { kind: subjectKinds.parse('employment_relationship'), id: input.report.relationshipId }, legalEntityId: input.report.legalEntityId,
    data: {
      movementId: newId(), relationshipId: input.report.relationshipId, personId: input.report.personId, legalEntityId: input.report.legalEntityId,
      type: 'termination', effectiveDate: LocalDate.addDays(LocalDate.parse(input.start), 1), reasonClass: null, factGroups: ['status'], correctsMovementId: null, batchId: null,
    },
  });
  await recordTestAuditEvent(ctx);
});

it('closes the termination sheet ahead of the regular cycle and flags its hand-off as final', async () => {
  const w = await world({ startDay: 1 });
  w.t.people.addRelationship({ ...w.report, start: LocalDate.parse(w.start), end: LocalDate.parse(w.start), managerId: w.manager.relationshipId });
  await publishTermination(w.t.ctx, w);
  await drainOutbox(w.t.ctx);
  expect(await timeSheet(w.t.ctx, { lens: 'time', sheetId: w.ready.id })).toMatchObject({ final: true, endsOn: w.start });
  await closeReport(w);
  expect(await handoff(w.t.ctx, { legalEntityId: w.legalEntityId, timePeriodId: w.period.id })).toMatchObject({ finalSheets: 1, sheetIds: [w.ready.id] });
});

describe('the payroll hand-off contract', () => {
  it('pulls quantities by period, records which revision payroll took, and compares the next immutable revision', async () => {
    const w = await world();
    await closeReport(w);
    const key = { legalEntityId: w.legalEntityId, timePeriodId: w.period.id };
    const first = await handoff(w.t.ctx, key);
    expect(first).toMatchObject({ revision: 1, competence: '2026-11', accepted: null, sheetIds: [w.ready.id] });
    expect(first.quantities).toContainEqual(expect.objectContaining({
      relationshipId: w.report.relationshipId, sheetVersion: 1, kind: 'regular', unit: 'second', value: 28_800, origin: 'computed',
    }));
    expect((await exportHandoff(w.t.ctx, { handoffId: first.id })).content).toMatch(/not a statutory file/i);
    expect(await handoff(w.t.ctx, key)).toMatchObject({ accepted: null });
    await acceptHandoff(w.t.ctx, { handoffId: first.id, note: 'Taken by payroll' });

    const reopened = await reopenSheet(w.t.ctx, { sheetId: w.ready.id, reason: 'Review again' });
    await waiveGate(w.t.ctx, { sheetId: reopened.sheetId, gate: 'manager_review', reason: 'Manager unavailable' });
    await closeSheets(w.t.ctx, { sheetIds: [reopened.sheetId] });
    const second = await handoff(w.t.ctx, key);
    expect(second).toMatchObject({ revision: 2, accepted: null, sheetIds: [reopened.sheetId] });
    expect(await handoff(w.t.ctx, { ...key, revision: 1 })).toMatchObject({ id: first.id, accepted: { note: 'Taken by payroll' } });
    expect(await handoffDiff(w.t.ctx, { from: first.id, to: second.id })).toMatchObject({ rows: [] });
  });
});

describeAccessCases({
  name: 'POST inspection bundle',
  route: inspectionRoute,
  arrange: async (t) => {
    const legalEntityId = await brazilianEntity(t);
    const start = LocalDate.parse('2026-11-12');
    const hired = await hire(t, { legalEntityId, start });
    await saveTimePeriodCalendar(t.ctx, { legalEntityId, effectiveFrom: start, startDay: 1, competenceRule: 'end_month', reviewDays: 3, closingDays: 5 });
    const [period] = await timePeriods(t.ctx, { legalEntityId });
    return { method: 'POST', body: { establishmentId: hired.establishmentId, timePeriodId: period!.id } };
  },
});

describeAccessCases({
  name: 'GET my Time Sheet statement',
  route: statementRoute,
  arrange: async (t) => {
    const legalEntityId = await brazilianEntity(t);
    const start = LocalDate.parse('2026-11-12');
    const hired = await hire(t, { legalEntityId, start });
    await saveTimePeriodCalendar(t.ctx, {
      legalEntityId, effectiveFrom: start, startDay: 1, competenceRule: 'end_month', reviewDays: 3, closingDays: 5,
    });
    const [period] = await timePeriods(t.ctx, { legalEntityId });
    const listed = await timeSheets(t.ctx, { lens: 'time', timePeriodId: period!.id });
    const created = listed.sheets.find(sheet => sheet.relationshipId === hired.relationshipId);
    expect(created).toBeDefined();
    return { params: { sheetId: created!.id } };
  },
});
