import { expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import { catalogue, evaluateBoard } from '../../../server/kernel/analytics';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor } from '../../support';

it('registers operational aggregates and never slices a Departure Factors release by unit', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.journeys.view', 'huvela.hiring.view', 'huvela.exit_interviews.read'], dataClasses: ['employment'] });
  expect((await catalogue(t.ctx, {})).releasedCells.filter(({ owner }) => owner === 'journeys').map(({ code }) => code)).toEqual([
    'journeys.cleared_on_time', 'journeys.departure_factors', 'journeys.early_exits', 'journeys.time_to_ready',
  ]);
  const query = { code: 'journeys.insights', on: LocalDate.parse('2026-10-31') };
  const unit = await evaluateBoard(t.ctx, { ...query, scope: { kind: 'unit', id: 'arbitrary-unit' } });
  expect(unit.tiles.find(tile => tile.key === 'departure_factors')).toMatchObject({ kind: 'error', error: { code: 'unsupported' } });
  const unregister = registerProcessingDeclarations(privacyDeclarations);
  try {
    const org = await evaluateBoard(t.ctx, query);
    expect(org.tiles.filter(tile => tile.kind === 'error')).toEqual([]);
    expect(org.tiles.find(tile => tile.key === 'departure_factors')).toMatchObject({ kind: 'released', cells: { cells: expect.arrayContaining([
      expect.objectContaining({ key: 'career_growth', state: 'suppressed', value: null }),
    ]) } });
  }
  finally {
    unregister();
  }
});
