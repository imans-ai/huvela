import { expect, it } from 'vitest';
import { closeStatisticsPeriod, periodicDuties, safetyMetricSettings, saveDuty, saveSafetyMetric, statistics } from '../../../server/areas/safety';
import { LocalDate } from '../../../server/kernel/time';
import { specialisedServiceSizing } from '../../../server/packs/br/safety/programmes';
import { createTestContext, expectAuditEvent, grantFor, testLegalEntities } from '../../support';
import { testEstablishment } from '../people/placement';

it('uses NR-4 Annex II grade, headcount and employment hours', () => {
  expect(specialisedServiceSizing(4, 49)).toEqual([]);
  expect(specialisedServiceSizing(4, 50)).toEqual([{ specialty: 'safety_technician', positions: 1, weeklyHours: 44 }]);
  expect(specialisedServiceSizing(3, 501)).toContainEqual({ specialty: 'safety_engineer', positions: 1, weeklyHours: 15 });
});

it('records a periodic duty and freezes a statistics month, leaving rates unavailable without hours', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.safety.view', 'huvela.safety.documents_manage', 'huvela.safety.statistics_view', 'huvela.safety.configure'], dataClasses: ['employment'] });
  const entity = (await testLegalEntities(t, 1))[0]!;
  const establishmentId = await testEstablishment(t, entity);
  const month = LocalDate.parse('2026-09-01');
  const to = LocalDate.endOfMonth(month);
  const duty = await saveDuty(t.ctx, { establishmentId, code: 'emergency_drill', from: month, to, due: to });
  expect(await periodicDuties(t.ctx, { establishmentId })).toMatchObject([{ id: duty.id, state: 'open' }]);
  const input = { scope: { establishmentId }, period: { month }, view: 'staff' as const };
  expect(await statistics(t.ctx, input)).toMatchObject({ frequency: { state: 'unavailable' }, definition: { multiplier: 1000000 } });
  await expectAuditEvent(t, { action: 'safety.programme.statistics_closed' }, () => closeStatisticsPeriod(t.ctx, { establishmentId, month, enteredHours: { hours: 800, basis: 'Approved monthly register' } }));
  await expect(closeStatisticsPeriod(t.ctx, { establishmentId, month })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  expect(await statistics(t.ctx, input)).toMatchObject({ revision: 1, corrected: false, frequency: { state: 'available', value: 0 }, exposure: { source: 'entered', hours: 800 } });
  const definition = { multiplier: 200000, consequences: ['lost_time' as const], commuting: false, thirdParties: false, deaths: false, reason: 'Updated measurement policy' };
  await expectAuditEvent(t, { action: 'safety.metric.saved' }, () => saveSafetyMetric(t.ctx, definition, { expectedVersion: 0 }));
  expect(await safetyMetricSettings(t.ctx, {})).toMatchObject({ version: 1, definition: { multiplier: 200000 } });
  await expect(saveSafetyMetric(t.ctx, definition, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  expect(await statistics(t.ctx, input)).toMatchObject({ definition: { multiplier: 1000000 } });
  expect(await statistics(t.ctx, { ...input, period: { month: LocalDate.addMonths(month, 1) } })).toMatchObject({ definition: { multiplier: 200000 }, definitionVersion: 'organization:1' });
});
