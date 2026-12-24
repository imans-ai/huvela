import { expect, it } from 'vitest';
import { absenceSegmentFacts, previewAbsenceChange, reconcile, recordAbsence } from '../../../server/areas/time-off';
import { checkMetricFixtures } from '../../../server/kernel/analytics';
import { grantFor } from '../../support';
import { day, hire, settle, world } from './world';

it('publishes category-only segment facts and evaluates each vacation fixture over fictional records', async () => {
  const w = await world();
  await grantFor(w.t, w.t, { capabilities: ['huvela.insights.view', 'huvela.time_off.view', 'huvela.time_off.backdate'] });
  const subject = await hire(w, { legalEntityId: w.brazil, start: '2025-02-03' });
  await settle(w);
  await reconcile(w.t.ctx, { relationshipId: subject.id });
  for (const [from, to] of [['2026-11-12', '2026-11-13'], ['2026-11-19', '2026-11-21']] as const) {
    const input = { relationshipId: subject.id, typeCode: 'br.vacation', startsOn: day(from), endsOn: day(to) };
    const preview = await previewAbsenceChange(w.t.ctx, { action: 'record', ...input });
    await recordAbsence(w.t.ctx, { ...input, previewToken: preview.token });
  }
  const facts = await absenceSegmentFacts(w.t.ctx, { relationshipIds: [subject.id], from: day('2026-11-01'), to: day('2026-11-30') });
  expect(facts).toEqual([
    { relationship: subject.id, from: '2026-11-12', to: '2026-11-13', category: 'vacation', day_part: 'full', starts_at: null, ends_at: null, status: 'settled' },
    { relationship: subject.id, from: '2026-11-19', to: '2026-11-21', category: 'vacation', day_part: 'full', starts_at: null, ends_at: null, status: 'settled' },
  ]);
  const metrics = ['vacation_balances', 'vacation_at_risk', 'vacation_days_taken', 'vacation_days_scheduled'].map(code => `time-off.${code}`);
  const fixtures = await checkMetricFixtures(w.t.ctx, { on: day('2026-11-14'), metrics });
  expect(fixtures).toHaveLength(metrics.length);
  expect(fixtures.filter(fixture => !fixture.matches)).toEqual([]);
});
