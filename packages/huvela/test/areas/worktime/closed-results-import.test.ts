import { expect, it } from 'vitest';
import { relationshipsIn } from '../../../server/areas/people';
import { closedPeriodCoverage, closedPeriodFacts } from '../../../server/areas/worktime';
import { worktimeImportedPeriodResult } from '../../../server/areas/worktime/schema';
import { huvelaSchema } from '../../../server/db/schema/columns';
import { checkMetricFixtures, evaluate } from '../../../server/kernel/analytics';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, previewRun, registerImportJobs, revertRun, startRun, validateRun } from '../../../server/kernel/import';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { getLegalEntity } from '../../../server/kernel/structure';
import { grantFor, migrationOf, schemaDrift } from '../../support';
import { LocalDate, administrator, brazilianEntity, hire } from '../timeclock/world';

it('matches the migration to the imported Period Result schema', async () => {
  expect(await schemaDrift({ huvelaSchema, worktimeImportedPeriodResult }, migrationOf(['worktime_imported_period_result']))).toEqual([]);
});

it('validates, previews, commits and reverts historical results without fabricating Time Sheets', async () => {
  const t = await administrator();
  await grantFor(t, t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit', 'huvela.time.close', 'huvela.people.view', 'huvela.insights.view', 'huvela.time.view'], dataClasses: ['time', 'employment', 'directory'] });
  const legalEntityId = await brazilianEntity(t);
  const worker = await hire(t, { legalEntityId });
  const entity = await getLegalEntity(t.ctx, { id: legalEntityId });
  const relationships = await relationshipsIn(t.ctx, { legalEntityIds: [legalEntityId], on: LocalDate.parse('2025-01-01'), reader: 'organization' });
  const number = relationships.find(row => row.id === worker.relationshipId)?.registrationNumber;
  expect(number).toBeTruthy();
  registerImportJobs({ clock: t.clock, provide: [providePeoplePort(t.people)] });
  const sheet = 'worktime.closed-period-results';
  const period = { from: LocalDate.parse('2025-01-01'), to: LocalDate.parse('2025-01-31') };
  const cutoverDate = LocalDate.parse('2025-02-01');
  const read = () => closedPeriodFacts(t.ctx, { relationshipIds: [worker.relationshipId], period });
  const stage = async (worked: number, cutover = cutoverDate) => {
    const csv = `Country [legal_entity_country],Tax ID [legal_entity_tax_id],Number [registration_number],Month [month],Scheduled [scheduled_seconds],Worked [worked_seconds],Deficit [deficit_seconds],Late [late_seconds],Overtime [overtime_band_1]\nBR,${entity.taxId},${number},${period.from},576000,${worked},36000,3600,7200`;
    const run = await startRun(t.ctx, { mode: 'changes', cutoverDate: cutover, files: [{ name: `${sheet}.csv`, content: Buffer.from(csv).toString('base64') }] });
    await validateRun(t.ctx, { runId: run.id }, { expectedVersion: run.version });
    await t.jobs.run({ name: VALIDATE_JOB });
    return getRun(t.ctx, { runId: run.id });
  };
  const invalid = await stage(-1);
  expect((await previewRun(t.ctx, { runId: invalid.id, sheet })).rows[0]?.issues).not.toHaveLength(0);
  const tooRecent = await stage(540000, LocalDate.parse('2025-01-15'));
  expect((await previewRun(t.ctx, { runId: tooRecent.id, sheet })).rows[0]?.issues).not.toHaveLength(0);

  const valid = await stage(540000);
  expect((await previewRun(t.ctx, { runId: valid.id, sheet })).rows).toMatchObject([{ action: 'create', issues: [] }]);
  expect(await read()).toEqual([]);
  await commitRun(t.ctx, { runId: valid.id }, { expectedVersion: valid.version });
  await t.jobs.run({ name: COMMIT_JOB });
  const committed = await getRun(t.ctx, { runId: valid.id });
  expect(committed, JSON.stringify(committed.failure)).toMatchObject({ state: 'committed' });
  expect(await read()).toMatchObject([{ ...period, origin: 'imported', scheduled_seconds: 576000, worked_seconds: 540000 }]);
  const scope = { kind: 'organization' } as const;
  expect((await closedPeriodCoverage(t.ctx, { scope, period })).notes).toContain('huvela.worktime.analytics.includesImported');
  const result = await evaluate(t.ctx, { metric: 'worktime.scheduled_hours', period, scope, granularity: 'month' });
  expect(result.cells).toMatchObject([{ state: 'value', value: 160 }]);
  const metrics = ['scheduled_hours', 'worked_hours', 'deficit_hours', 'late_hours', 'overtime_band_1_hours', 'overtime_band_2_hours', 'overtime_rest_day_hours', 'overtime_holiday_hours', 'bank_balance', 'bank_lots_expiring'].map(code => `worktime.${code}`);
  const fixtures = await checkMetricFixtures(t.ctx, { on: cutoverDate, metrics });
  expect(fixtures).toHaveLength(metrics.length);
  expect(fixtures.filter(fixture => !fixture.matches)).toEqual([]);
  const duplicate = await stage(540000);
  expect((await previewRun(t.ctx, { runId: duplicate.id, sheet })).rows).toMatchObject([{ action: 'unchanged' }]);
  const conflict = await stage(550000);
  expect((await previewRun(t.ctx, { runId: conflict.id, sheet })).rows[0]?.issues).not.toHaveLength(0);
  expect((await revertRun(t.ctx, { runId: committed.id }, { expectedVersion: committed.version })).state).toBe('reverted');
  expect(await read()).toEqual([]);
  expect((await closedPeriodCoverage(t.ctx, { scope, period })).notes).not.toContain('huvela.worktime.analytics.includesImported');
});
