import { expect, it } from 'vitest';
import { closeStatisticsPeriod, reportOccurrence, triage } from '../../../server/areas/safety';
import { catalogue, evaluateBoard } from '../../../server/kernel/analytics';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor, testLegalEntities } from '../../support';
import { testEstablishment } from '../people/placement';

it('publishes the closed establishment month without inventing rates or a streak', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.safety.documents_manage', 'huvela.safety.occurrences_manage', 'huvela.safety.statistics_view'], dataClasses: ['employment', 'health_occupational'] });
  const [entity] = await testLegalEntities(t, 1);
  const establishmentId = await testEstablishment(t, entity!);
  const month = LocalDate.parse('2026-09-01');
  const on = LocalDate.endOfMonth(month);
  // Like the Manaus story: triage a near miss and close the month via the owner.
  const { id } = await reportOccurrence(t.ctx, { establishmentId, reportedAs: 'near_miss', on, account: 'A fictional crate slipped.' });
  await triage(t.ctx, { id, kind: 'near_miss', consequence: 'none', potentialSeverity: 'high' });
  await closeStatisticsPeriod(t.ctx, { establishmentId, month });

  const catalogueView = await catalogue(t.ctx, {});
  expect(catalogueView.releasedCells.filter(({ owner }) => owner === 'safety')).toHaveLength(4);
  expect(catalogueView.metrics.some(({ owner }) => owner === 'safety')).toBe(false);
  const query = { code: 'safety.insights', on };
  const result = await evaluateBoard(t.ctx, { ...query, scope: { kind: 'establishment', id: establishmentId } });
  expect(result.tiles).toMatchObject([
    { key: 'occurrences', kind: 'released', cells: { cells: [{ value: 1, state: 'value' }] } },
    { key: 'accident_frequency', kind: 'released', cells: { cells: [{ value: null, state: 'unavailable', coordinates: { multiplier: '×1000000' } }] } },
    { key: 'accident_severity', kind: 'released', cells: { cells: [{ value: null, state: 'unavailable', coordinates: { multiplier: '×1000000' } }] } },
    { key: 'days_since_lost_time', kind: 'released', cells: { cells: [{ value: null, state: 'unavailable' }] } },
  ]);
  for (const kind of ['person', 'manager', 'unit', 'fitness', 'restrictions', 'quota_eligibility']) {
    const result = await evaluateBoard(t.ctx, { ...query, scope: { kind, id: establishmentId } as never });
    expect(result.tiles.every(tile => tile.kind === 'error' && tile.error.code === 'unsupported')).toBe(true);
  }
});
