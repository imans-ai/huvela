import { expect, it } from 'vitest';
import { saveSettings, settings } from '../../../server/areas/insights';
import { saveSpineSettings } from '../../../server/areas/people';
import { peoplePerson } from '../../../server/areas/people/identity/persons/schema';
import { peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import { peopleSpine } from '../../../server/areas/people/spine/schema';
import { previewAbsenceChange, recordAbsence } from '../../../server/areas/time-off';
import { evaluate } from '../../../server/kernel/analytics';
import { randomId } from '../../../server/kernel/ids';
import { Instant, fixedClock } from '../../../server/kernel/time';
import { createTestContext, grantFor, testLegalEntities } from '../../support';
import { day, hire, settle, world } from '../time-off/world';

const query = {
  scope: { kind: 'organization' }, granularity: 'total',
  period: { from: day('2026-11-09'), to: day('2026-11-10') },
} as const;

it('counts scheduled time before absences and refuses unplanned absence without its entitlement', async () => {
  const w = await world();
  await grantFor(w.t, w.t, { capabilities: ['huvela.insights.view', 'huvela.time_off.view', 'huvela.time_off.backdate'] });
  const worker = await hire(w, { legalEntityId: w.brazil, start: '2025-02-03' });
  await settle(w);
  const input = { relationshipId: worker.id, typeCode: 'br.sickness', startsOn: query.period.from, endsOn: query.period.from };
  const preview = await previewAbsenceChange(w.t.ctx, { ...input, action: 'record' });
  await recordAbsence(w.t.ctx, { ...input, previewToken: preview.token });
  const result = await evaluate(w.t.ctx, { ...query, metric: 'insights.absence_rate' });
  expect(result.cells[0]).toMatchObject({ state: 'value', value: 50, provisional: true });
  await expect(evaluate(w.t.ctx, { ...query, metric: 'insights.unplanned_absence_rate' })).rejects.toMatchObject({ code: 'no_access' });
});

it('has no applicable absence rate without scheduled exposure', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const personId = randomId();
  const relationshipId = randomId();
  const organizationId = t.organization.id;
  await t.db.insert(peoplePerson).values({ id: personId, organizationId });
  await t.db.insert(peopleRelationship).values({ id: relationshipId, organizationId, personId, legalEntityId: legalEntityId!, kind: 'employee', recordState: 'confirmed', startDate: query.period.from });
  await t.db.insert(peopleSpine).values({ organizationId, relationshipId, validFrom: query.period.from, countsAsHeadcount: true });
  await grantFor(t, t, { capabilities: ['huvela.insights.view'] });
  const result = await evaluate(t.ctx, { ...query, metric: 'insights.absence_rate' });
  expect(result.cells[0]).toMatchObject({ state: 'not_applicable', reason: 'zero_denominator', value: null });
  expect(result.explanation.exclusions).toEqual([{ code: 'insights.absence_days:missing_schedule', labelKey: 'huvela.insights.absence.coverage_missing', count: 1 }]);
});

it('saves the Organization grace period with version and permission checks', async () => {
  const t = await createTestContext({ clock: fixedClock(Instant.parse('2026-11-08T12:00:00Z')), permissions: ['huvela.insights.configure', 'huvela.insights.view'] });
  await grantFor(t, t, { capabilities: ['huvela.insights.view'], dataClasses: ['employment'] });
  const october = { ...query, metric: 'people.headcount', period: { from: day('2026-10-01'), to: day('2026-10-31') } };
  expect(await settings(t.ctx, {})).toEqual({ graceDays: 5, version: 0 });
  expect((await evaluate(t.ctx, october)).cells[0]?.provisional).toBe(false);
  await saveSettings(t.ctx, { graceDays: 10 }, { expectedVersion: 0 });
  expect(await settings(t.ctx, {})).toEqual({ graceDays: 10, version: 1 });
  expect((await evaluate(t.ctx, october)).cells[0]?.provisional).toBe(true);
  await expect(saveSpineSettings(t.ctx, { workforceStatistics: false })).rejects.toMatchObject({ code: 'no_permission' });
  await expect(saveSettings(t.ctx, { graceDays: 5 }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  const viewer = await t.asUser({ id: 'absence-viewer' }, { permissions: ['huvela.insights.view'] });
  await expect(saveSettings(viewer.ctx, { graceDays: 5 })).rejects.toMatchObject({ code: 'no_permission' });
});
