import { expect, it } from 'vitest';
import { board, landing } from '../../../server/areas/insights';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor } from '../../support';

it('offers the Executive board, keeps cost access separate, and returns twelve labelled projection months', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const reader = await t.asUser({ id: 'executive-reader', name: 'Executive Reader' }, { permissions: ['huvela.insights.view'] });
  await grantFor(t, reader, { capabilities: ['huvela.insights.view'], dataClasses: ['directory', 'employment'] });
  expect((await landing(reader.ctx, {})).boards.map(({ code }) => code)).toContain('executive');
  const result = await board(reader.ctx, 'executive', LocalDate.parse('2026-11-14'));
  expect(result).toMatchObject({ code: 'insights.executive', labelKey: 'huvela.insights.boards.executive', reconciliation: null });
  expect(result.tiles).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'headcount', kind: 'metric' }),
    expect.objectContaining({ key: 'turnover_rate', kind: 'metric' }),
    expect.objectContaining({ key: 'cost_per_fte', kind: 'error' }),
  ]));
  const recorded = result.projections.find(({ method, metric }) => method === 'recorded_future' && metric === 'people.headcount');
  expect(recorded?.series[0]?.cells).toHaveLength(12);
  expect(recorded?.series[0]?.cells[0]).toMatchObject({ from: '2026-12-01', to: '2026-12-31', kind: 'projection' });
  expect(result.projections.every(({ metric }) => metric !== 'people.turnover_rate')).toBe(true);
  const outsider = await t.asUser({ id: 'executive-no-permission', name: 'No Board Permission' }, { permissions: [] });
  await expect(board(outsider.ctx, 'executive')).rejects.toMatchObject({ code: 'no_permission' });
}, 60_000);
