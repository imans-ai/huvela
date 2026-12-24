/**
 * The `arrangements` group of `worktime` through the area's entry point: the catalogue with its
 * versions, the Working-time Arrangement written by Movements through the fact group, the Expected
 * Days over holidays and the absence port, the contractual schedule, the Time tab with its access,
 * typed errors and audit events.
 */
import { describe, expect, it } from 'vitest';
import {
  ARRANGEMENT_GROUP, arrangement, contractualSchedule, ensureStandardSchedule, expectedDay, expectedDays, registerAbsenceSource, saveCrew, saveSchedule,
  saveShiftTemplate, scheduleChoices, timeTab, workPattern, workingTimeCatalogue,
} from '../../../server/areas/worktime';
import { facts } from '../../../server/areas/people';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { LocalTime } from '../../../server/kernel/time';
import { type TestContext, auditEventsOf, expectAuditEvent, grantFor, recordTestAuditEvent } from '../../support';
import { testEstablishment } from '../people/placement';
import { administrator, applyChange, brazilianEntity, day, hire, portugueseEntity } from './world';

const at = (time: string, next: 0 | 1 = 0) => ({ day: next, time: LocalTime.parse(time) });
const officeDay = (end = '17:00') => ({
  segments: [
    { kind: 'work' as const, from: at('08:00'), to: at('12:00') },
    { kind: 'break' as const, from: at('12:00'), to: at('13:00'), durationSeconds: 3600, paid: false, recording: 'punched' as const },
    { kind: 'work' as const, from: at('13:00'), to: at(end) },
  ],
  attribution: 'start_date' as const,
  punchWindow: { leadSeconds: 3600, lagSeconds: 3600 },
  holidayTreatment: 'off' as const,
});
const twelveHours = { ...officeDay(), segments: [{ kind: 'work' as const, from: at('07:00'), to: at('19:00') }], holidayTreatment: 'worked_as_normal' as const };

/** A template and a five-day weekly schedule of it. */
async function weekly(t: TestContext, code: string, end = '17:00') {
  const template = await saveShiftTemplate(t.ctx, { code: `${code}_day`, name: `Dia ${code}`, content: officeDay(end) });
  const schedule = await saveSchedule(t.ctx, { code, name: `Semana ${code}`, content: { kind: 'pattern', cycle: [template.id, template.id, template.id, template.id, template.id, null, null] } });
  return { template, schedule };
}

const ensureStandard = defineCommand('worktime-test.ensureStandard', async (ctx, _input: Record<string, never>) => {
  const found = await ensureStandardSchedule(ctx);
  // A second call changes nothing; the command still records its own event, as every command does.
  await recordTestAuditEvent(ctx);
  return found;
});

describe('the working-time catalogue', () => {
  it('saves a Shift Template with a new version only when its content changes, audited', async () => {
    const t = await administrator();
    const created = await expectAuditEvent(t, { action: 'worktime.shift_template.created', subject: { kind: 'worktime_shift_template' } }, () =>
      saveShiftTemplate(t.ctx, { code: 'Escritorio_Dia', name: 'Escritório — dia', content: officeDay() }));
    expect(created).toMatchObject({ code: 'escritorio_dia', number: 1, version: 1, contractualSeconds: 8 * 3600 });
    const renamed = await saveShiftTemplate(t.ctx, { id: created.id, code: 'escritorio_dia', name: 'Escritório', content: officeDay() }, { expectedVersion: 1 });
    expect(renamed).toMatchObject({ number: 1, version: 2, currentVersionId: created.currentVersionId, name: 'Escritório' });
    const longer = await expectAuditEvent(t, { action: 'worktime.shift_template.changed', subject: { kind: 'worktime_shift_template', id: created.id } }, () =>
      saveShiftTemplate(t.ctx, { id: created.id, code: 'escritorio_dia', name: 'Escritório', content: officeDay('17:48') }, { expectedVersion: 2 }));
    expect(longer).toMatchObject({ number: 2, version: 3, contractualSeconds: 8 * 3600 + 48 * 60 });
    expect(longer.currentVersionId).not.toBe(created.currentVersionId);
    await expect(saveShiftTemplate(t.ctx, { id: created.id, code: 'escritorio_dia', name: 'X', content: officeDay() }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('pins the templates\' current versions in a schedule, which keeps its version until saved again', async () => {
    const t = await administrator();
    const { template, schedule } = await weekly(t, 'semana_40h');
    expect(schedule).toMatchObject({ kind: 'pattern', number: 1, weeklySeconds: 40 * 3600 });
    expect(schedule.cycle[0]).toMatchObject({ templateId: template.id, templateVersionId: template.currentVersionId, outdated: false });
    await saveShiftTemplate(t.ctx, { id: template.id, code: template.code, name: template.name, content: officeDay('18:00') }, { expectedVersion: template.version });
    const [stale] = (await workingTimeCatalogue(t.ctx, {})).schedules;
    expect(stale).toMatchObject({ number: 1, weeklySeconds: 40 * 3600 });
    expect(stale!.cycle[0]!.outdated).toBe(true);
    const resaved = await saveSchedule(t.ctx, { id: schedule.id, code: schedule.code, name: schedule.name, content: { kind: 'pattern', cycle: [template.id, template.id, template.id, template.id, template.id, null, null] } }, { expectedVersion: schedule.version });
    expect(resaved).toMatchObject({ number: 2, weeklySeconds: 45 * 3600 });
    expect((await auditEventsOf(t)).map(event => event.action)).toContain('worktime.schedule.changed');
  });

  it('keeps a schedule\'s kind and codes unique, and refuses a malformed shift with the field it is about', async () => {
    const t = await administrator();
    const { schedule } = await weekly(t, 'semana');
    await expect(saveSchedule(t.ctx, { id: schedule.id, code: 'semana', name: 'Semana', content: { kind: 'as_worked' } }, { expectedVersion: schedule.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.worktime.arrangements.errors.kind_fixed' });
    await expect(saveSchedule(t.ctx, { code: 'semana', name: 'Outra', content: { kind: 'as_worked' } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.worktime.arrangements.errors.duplicate_code', params: { code: 'semana' } });
    await expect(saveShiftTemplate(t.ctx, { code: 'torto', name: 'Torto', content: { ...officeDay(), segments: [{ kind: 'work', from: at('12:00'), to: at('08:00') }] } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['content', 'segments', 0] }] } });
    await expect(saveSchedule(t.ctx, { code: 'nada', name: 'Nada', content: { kind: 'pattern', cycle: ['00000000-0000-4000-8000-000000000001' as Id] } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.worktime.arrangements.errors.unknown_template' });
  });

  it('makes the standard schedule once, which cannot be switched off', async () => {
    const t = await administrator();
    const first = await ensureStandard(t.ctx, {});
    expect(await ensureStandard(t.ctx, {})).toEqual(first);
    const standard = (await workingTimeCatalogue(t.ctx, {})).schedules.find(item => item.builtin === 'standard')!;
    expect(standard).toMatchObject({ kind: 'pattern', weeklySeconds: 40 * 3600 });
    await expect(saveSchedule(t.ctx, { id: standard.id, code: standard.code, name: standard.name, content: { kind: 'pattern', cycle: standard.cycle.map(entry => entry.templateId) }, active: false }, { expectedVersion: standard.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.worktime.arrangements.errors.builtin_stays_active' });
  });

  it('saves a Crew at an Establishment, versioned and audited', async () => {
    const t = await administrator();
    const legalEntityId = await brazilianEntity(t);
    const worker = await hire(t, { legalEntityId });
    const crew = await expectAuditEvent(t, { action: 'worktime.crew.created', subject: { kind: 'worktime_crew' } }, () =>
      saveCrew(t.ctx, { establishmentId: worker.establishmentId, code: 'turma_a', name: 'Turma A', anchorDate: day('2026-11-09'), activeFrom: day('2025-01-01') }));
    expect(crew).toMatchObject({ code: 'turma_a', version: 1, establishmentId: worker.establishmentId });
    const moved = await saveCrew(t.ctx, { id: crew.id, establishmentId: worker.establishmentId, code: 'turma_a', name: 'Turma A', anchorDate: day('2026-11-10'), activeFrom: day('2025-01-01') }, { expectedVersion: 1 });
    expect(moved).toMatchObject({ version: 2, anchorDate: '2026-11-10' });
    await expect(saveCrew(t.ctx, { establishmentId: worker.establishmentId, code: 'turma_b', name: 'B', anchorDate: day('2026-11-09'), activeFrom: day('2026-01-01'), activeUntil: day('2025-01-01') }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.worktime.arrangements.errors.crew_dates' });
    expect((await scheduleChoices(t.ctx, { establishmentId: worker.establishmentId })).crews.map(item => item.id)).toEqual([crew.id]);
  });
});

describe('the Working-time Arrangement, written by Movements', () => {
  it('gives a hire without a schedule the standard one, on a cycle anchored on the Monday of the start', async () => {
    const t = await administrator();
    const worker = await hire(t, { legalEntityId: await brazilianEntity(t), start: '2024-01-04' });
    const value = await arrangement(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-14') });
    const standard = (await workingTimeCatalogue(t.ctx, {})).schedules.find(item => item.builtin === 'standard')!;
    expect(value).toMatchObject({ scheduleVersionId: standard.currentVersionId, controlMode: 'punch', crewId: null, anchorDate: '2024-01-01' });
    const view = await facts(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-14'), groups: [ARRANGEMENT_GROUP] });
    expect(view.groups[ARRANGEMENT_GROUP]).toMatchObject({ state: 'known', value: { controlMode: 'punch' }, origin: { movementId: expect.any(String) } });
  });

  it('writes a named schedule and Crew on the hire, and a contract change moves the person to another mode from its date', async () => {
    const t = await administrator();
    const legalEntityId = await brazilianEntity(t);
    const { schedule } = await weekly(t, 'escritorio');
    const crew = await saveCrew(t.ctx, { establishmentId: await testEstablishment(t, legalEntityId), code: 'turma', name: 'Turma', anchorDate: day('2026-11-11'), activeFrom: day('2020-01-01') });
    const worker = await hire(t, { legalEntityId, arrangement: { scheduleId: schedule.id, crewId: crew.id } });
    expect(await arrangement(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-14') })).toMatchObject({ scheduleVersionId: schedule.currentVersionId, crewId: crew.id, anchorDate: null });

    const changed = await expectAuditEvent(t, { action: 'worktime.arrangement.changed' }, () => applyChange(t, {
      relationshipId: worker.relationshipId,
      type: 'contract_change',
      effectiveDate: '2026-12-01',
      changes: { contract_terms: { contractType: 'indefinite', weeklyHours: 40 }, [ARRANGEMENT_GROUP]: { controlMode: 'exception', controlBasis: { kind: 'agreement_clause', ref: crew.id, reasonCode: 'art74_4' } } },
    }));
    expect(changed).toMatchObject({ applied: true });
    expect(await arrangement(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-30') })).toMatchObject({ controlMode: 'punch' });
    expect(await arrangement(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-12-01') })).toMatchObject({
      controlMode: 'exception', scheduleVersionId: schedule.currentVersionId, crewId: crew.id, controlBasis: { kind: 'agreement_clause', reasonCode: 'art74_4' },
    });
  });

  it('refuses what the Brazilian pack blocks: exception recording without a basis, 12x36 without a regime basis', async () => {
    const t = await administrator();
    const legalEntityId = await brazilianEntity(t);
    const worker = await hire(t, { legalEntityId });
    const exception = await applyChange(t, {
      relationshipId: worker.relationshipId, type: 'contract_change', effectiveDate: '2026-12-01', changes: { contract_terms: { contractType: 'indefinite', weeklyHours: 40 }, [ARRANGEMENT_GROUP]: { controlMode: 'exception' } },
    });
    expect(exception).toMatchObject({ applied: false, errors: [{ group: ARRANGEMENT_GROUP, field: ['controlBasis'], labelKey: 'huvela.worktime.arrangements.findings.exception_without_basis' }] });
    const template = await saveShiftTemplate(t.ctx, { code: 'doze', name: 'Doze horas', content: twelveHours });
    const cycle = await saveSchedule(t.ctx, { code: 'doze_trinta_seis', name: '12x36', content: { kind: 'pattern', cycle: [template.id, null] } });
    const regime = await applyChange(t, {
      relationshipId: worker.relationshipId, type: 'transfer', effectiveDate: '2026-12-01', changes: { [ARRANGEMENT_GROUP]: { scheduleId: cycle.id } },
    });
    expect(regime).toMatchObject({ applied: false, errors: [{ field: ['regimeBasis'], labelKey: 'huvela.worktime.arrangements.findings.regime_basis_required' }] });
    const based = await applyChange(t, {
      relationshipId: worker.relationshipId, type: 'transfer', effectiveDate: '2026-12-01', changes: { [ARRANGEMENT_GROUP]: { scheduleId: cycle.id, anchorDate: '2026-12-02', regimeBasis: { kind: 'acceptance', ref: template.id, reasonCode: null } } },
    });
    expect(based).toMatchObject({ applied: true });
    expect(await arrangement(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-12-01') })).toMatchObject({ anchorDate: '2026-12-02', regimeBasis: { kind: 'acceptance' } });
  });

  it('gives typed issues for a schedule of another Legal Entity, an unknown Crew and a malformed basis', async () => {
    const t = await administrator();
    const legalEntityId = await brazilianEntity(t);
    const other = await brazilianEntity(t);
    const worker = await hire(t, { legalEntityId });
    const template = await saveShiftTemplate(t.ctx, { code: 'outra', name: 'Outra', content: officeDay() });
    const theirs = await saveSchedule(t.ctx, { code: 'deles', name: 'Deles', legalEntityId: other, content: { kind: 'pattern', cycle: [template.id] } });
    const result = await applyChange(t, {
      relationshipId: worker.relationshipId,
      type: 'transfer',
      effectiveDate: '2026-12-01',
      changes: { [ARRANGEMENT_GROUP]: { scheduleId: theirs.id, crewId: template.id, controlMode: 'exempt', controlBasis: { kind: 'oath', ref: 'x' } } },
    });
    expect(result.errors.map(error => error.labelKey)).toEqual([
      'huvela.worktime.arrangements.errors.schedule_other_entity',
      'huvela.worktime.arrangements.errors.crew_not_found',
      'huvela.worktime.arrangements.errors.basis_shape',
    ]);
  });
});

describe('the Expected Day', () => {
  it('reads a week with a national holiday and no recorded absences', async () => {
    const t = await administrator();
    const worker = await hire(t, { legalEntityId: await brazilianEntity(t) });
    const days = await expectedDays(t.ctx, { relationshipIds: [worker.relationshipId], from: day('2026-11-16'), to: day('2026-11-22') });
    expect(days.map(item => [item.date, item.state, item.kind, item.contractualSeconds])).toEqual([
      ['2026-11-16', 'known', 'work', 8 * 3600],
      ['2026-11-17', 'known', 'work', 8 * 3600],
      ['2026-11-18', 'known', 'work', 8 * 3600],
      ['2026-11-19', 'known', 'work', 8 * 3600],
      ['2026-11-20', 'known', 'holiday', 0],
      ['2026-11-21', 'known', 'rest', 0],
      ['2026-11-22', 'known', 'rest', 0],
    ]);
    expect(days[0]!.segments[0]).toMatchObject({ kind: 'work', from: '2026-11-16T11:00:00.000Z', to: '2026-11-16T15:00:00.000Z' });
    expect(days[0]!.provenance).not.toContainEqual({ layer: 'absences', ref: null, note: 'no_source' });
    expect(days[4]!.pins.calendarVersions.length).toBeGreaterThan(0);
  });

  it('subtracts what the absence port excuses, and is unknown when the port cannot answer', async () => {
    const t = await administrator();
    const worker = await hire(t, { legalEntityId: await brazilianEntity(t) });
    const unregister = registerAbsenceSource({
      id: 'test.absences',
      excused: async (_ctx, input) => ({
        state: 'known',
        intervals: input.relationshipIds.map(relationshipId => ({
          relationshipId, date: day('2026-11-17'), wholeDay: true, from: null, to: null, paid: true, countsAsWorked: false, reasonClass: 'sick_leave', sourceRef: 'absence-1', provisional: false,
        })),
      }),
    });
    try {
      expect(await expectedDay(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-17') })).toMatchObject({ state: 'known', excusedSeconds: 8 * 3600, remainingSeconds: 0 });
      const pattern = await workPattern(t.ctx, { relationshipId: worker.relationshipId, from: day('2026-11-17'), to: day('2026-11-17') });
      expect(pattern).toEqual([{ date: '2026-11-17', state: 'known', kind: 'work', contractualSeconds: 8 * 3600, holiday: false }]);
    }
    finally {
      unregister();
    }
    const failing = registerAbsenceSource({ id: 'test.failing', excused: async () => ({ state: 'unavailable' }) });
    try {
      expect(await expectedDay(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-17') })).toMatchObject({ state: 'unknown', reason: 'absences_unavailable' });
    }
    finally {
      failing();
    }
  });

  it('is unknown before the relationship has an Arrangement, and refuses a backwards or too long range', async () => {
    const t = await administrator();
    const worker = await hire(t, { legalEntityId: await brazilianEntity(t), start: '2026-11-18' });
    expect(await expectedDay(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-16') })).toMatchObject({ state: 'unknown', reason: 'no_arrangement' });
    expect(await expectedDay(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-18') })).toMatchObject({ state: 'known', kind: 'work' });
    await expect(expectedDays(t.ctx, { relationshipIds: [worker.relationshipId], from: day('2026-11-18'), to: day('2026-11-16') })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.worktime.arrangements.errors.range_order' });
    await expect(expectedDays(t.ctx, { relationshipIds: [worker.relationshipId], from: day('2026-01-01'), to: day('2027-12-31') })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.worktime.arrangements.errors.range_too_long' });
  });

  it('follows a Crew\'s anchor through a 12x36 cycle', async () => {
    const t = await administrator();
    const legalEntityId = await brazilianEntity(t);
    const worker = await hire(t, { legalEntityId });
    const template = await saveShiftTemplate(t.ctx, { code: 'doze', name: 'Doze horas', content: twelveHours });
    const cycle = await saveSchedule(t.ctx, { code: 'doze_trinta_seis', name: '12x36', content: { kind: 'pattern', cycle: [template.id, null] } });
    const crew = await saveCrew(t.ctx, { establishmentId: worker.establishmentId, code: 'manutencao', name: 'Manutenção', anchorDate: day('2026-11-18'), activeFrom: day('2020-01-01') });
    await applyChange(t, {
      relationshipId: worker.relationshipId, type: 'transfer', effectiveDate: '2026-11-16', changes: { [ARRANGEMENT_GROUP]: { scheduleId: cycle.id, crewId: crew.id, regimeBasis: { kind: 'acceptance', ref: template.id } } },
    });
    const days = await expectedDays(t.ctx, { relationshipIds: [worker.relationshipId], from: day('2026-11-16'), to: day('2026-11-20') });
    expect(days.map(item => item.kind)).toEqual(['work', 'rest', 'work', 'rest', 'work']);
    expect(days[4]).toMatchObject({ holiday: { treatment: 'worked_as_normal' }, contractualSeconds: 12 * 3600 });
  });
});

describe('the contractual schedule', () => {
  it('gives payroll the schedule as contracted, day by day, with the contracted weekly hours', async () => {
    const t = await administrator();
    const legalEntityId = await brazilianEntity(t);
    const { schedule } = await weekly(t, 'escritorio_44h', '17:48');
    const worker = await hire(t, { legalEntityId, weeklyHours: 44, arrangement: { scheduleId: schedule.id } });
    const found = await contractualSchedule(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-14') });
    expect(found).toMatchObject({
      state: 'known', scheduleId: schedule.id, scheduleKind: 'pattern', controlMode: 'punch', cycleLength: 7, anchorDate: '2024-01-01',
      scheduleWeeklySeconds: 44 * 3600, contractedWeeklySeconds: 44 * 3600,
    });
    if (found.state !== 'known') throw new Error('known');
    expect(found.days[0]).toEqual({ index: 0, rest: false, start: '08:00:00', end: '17:48:00', endsNextDay: false, breakSeconds: 3600, contractualSeconds: 8 * 3600 + 48 * 60 });
    expect(found.days[6]).toMatchObject({ rest: true });
    expect(await contractualSchedule(t.ctx, { relationshipId: worker.relationshipId, date: day('2023-01-01') })).toMatchObject({ state: 'unknown', reason: 'no_arrangement' });
  });
});

describe('the Person Record\'s Time tab', () => {
  it('shows the Arrangement, this week and what the pack warns, under a Grant with huvela.time.view', async () => {
    const t = await administrator();
    const legalEntityId = await brazilianEntity(t);
    const worker = await hire(t, { legalEntityId, weeklyHours: 44 });
    const view = await timeTab(t.ctx, { personId: worker.personId, date: day('2026-11-18') });
    expect(view.relationships).toHaveLength(1);
    const [relationship] = view.relationships;
    expect(relationship).toMatchObject({ relationshipId: worker.relationshipId, current: { controlMode: 'punch', scheduleBuiltin: 'standard', weeklySeconds: 40 * 3600 } });
    expect(relationship!.week.map(item => item.date)).toEqual(['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22']);
    expect(relationship!.warnings).toEqual([expect.objectContaining({ code: 'contract_mismatch', severity: 'warn' })]);
  });

  it('shows nothing to a viewer whose Grant covers another Legal Entity, and the relationship to one over its own', async () => {
    const t = await administrator();
    const legalEntityId = await brazilianEntity(t);
    const other = await portugueseEntity(t);
    const worker = await hire(t, { legalEntityId });
    const outside = await t.asUser({ id: 'time-viewer-outside' }, { permissions: ['huvela.time.view'] });
    await grantFor(t, outside, { capabilities: ['huvela.time.view'], legalEntityIds: [other] });
    expect((await timeTab(outside.ctx, { personId: worker.personId })).relationships).toEqual([]);
    const inside = await t.asUser({ id: 'time-viewer-inside' }, { permissions: ['huvela.time.view'] });
    await grantFor(t, inside, { capabilities: ['huvela.time.view'], legalEntityIds: [legalEntityId] });
    expect((await timeTab(inside.ctx, { personId: worker.personId })).relationships.map(item => item.relationshipId)).toEqual([worker.relationshipId]);
  });
});
