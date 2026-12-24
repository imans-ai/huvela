import { describe, expect, it } from 'vitest';
import { activateGoal, closeCycle, correctIndicatorReading, draftGoal, goal, indicatorSeries, recordIndicatorReading, resultsFor, saveIndicator } from '../../../server/areas/goals';
import { goalPeriods } from '../../../server/areas/goals/closing/streams';
import { register } from '../../../server/composition/goals/indicators';
import { expectAuditEvent } from '../../support';
import { day, world } from './world';

register();

describe('Indicator Readings', () => {
  it('never accepts a person as an Indicator or Reading subject', async () => {
    const { t, ana } = await world();
    const base = { code: 'business', name: 'Business measure', kind: 'percentage', direction: 'higher_better', cadence: 'weekly' } as const;
    const person = { ...base, owner: { kind: 'organization' as const, relationshipId: ana.relationshipId } };
    await expect(saveIndicator(t.ctx, person)).rejects.toMatchObject({ code: 'invalid_input' });
    const indicator = await saveIndicator(t.ctx, { ...base, owner: { kind: 'organization' } });
    const reading = { indicatorId: indicator.id, observedOn: day('2026-11-01'), value: '8', source: { kind: 'manual' as const, ref: 'weekly' }, relationshipId: ana.relationshipId };
    await expect(recordIndicatorReading(t.ctx, reading)).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(saveIndicator(t.ctx, { ...base, id: indicator.id, owner: { kind: 'organization' } }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('keeps a superseded Reading in history and refuses future dates', async () => {
    const { t, ana } = await world();
    const indicator = await saveIndicator(t.ctx, { code: 'scrap', name: 'Refugo', kind: 'percentage', direction: 'lower_better', owner: { kind: 'organization' }, cadence: 'weekly' });
    const input = { indicatorId: indicator.id, observedOn: day('2026-11-01'), value: '8', source: { kind: 'manual' as const, ref: 'weekly' } };
    const first = await recordIndicatorReading(t.ctx, input);
    await expect(recordIndicatorReading(t.ctx, { ...input, observedOn: day('2099-01-01') })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(recordIndicatorReading(ana.user.ctx, { ...input, value: '2' })).rejects.toMatchObject({ code: 'no_access' });
    const second = await expectAuditEvent(t, { action: 'goals.indicator.reading_corrected' }, () => correctIndicatorReading(t.ctx, { indicatorId: indicator.id, readingId: first.id, value: '7', reason: 'Conferência da medição' }));
    expect(second.supersedesId).toBe(first.id);
    const series = await indicatorSeries(ana.user.ctx, { indicatorId: indicator.id, from: day('2026-11-01'), to: day('2026-11-30') });
    expect(series.readings.map(reading => reading.value)).toEqual(['7']);
    expect(series.history).toHaveLength(2);
  });

  it('reports a late Reading without changing the sealed Goal Result', async () => {
    const { t, ana, q4, steward } = await world();
    const indicator = await saveIndicator(t.ctx, { code: 'scrap', name: 'Refugo', kind: 'percentage', direction: 'lower_better', owner: { kind: 'organization' }, cadence: 'weekly' });
    const draft = await draftGoal(ana.user.ctx, { cycleId: q4.id, owner: { kind: 'relationship', relationshipId: ana.relationshipId }, definition: { title: 'Refugo', keyResults: [{ title: 'Taxa', kind: 'percentage', direction: 'decrease', startValue: '10', targetValue: '2', source: 'indicator', indicatorId: indicator.id, bindingMode: 'latest' }] } });
    await activateGoal(ana.user.ctx, { goalId: draft.id });
    const input = { indicatorId: indicator.id, observedOn: day('2026-11-01'), source: { kind: 'manual' as const, ref: 'weekly' } };
    await recordIndicatorReading(t.ctx, { ...input, value: '6' });
    expect((await goal(ana.user.ctx, { goalId: draft.id })).progress?.value).toBe(0.5);
    await closeCycle(steward.user.ctx, { cycleId: q4.id });
    const query = { subject: { relationshipId: ana.relationshipId }, cycleId: q4.id };
    const before = await resultsFor(ana.user.ctx, query);
    const late = await recordIndicatorReading(t.ctx, { ...input, observedOn: day('2026-11-02'), value: '2' });
    expect(await goalPeriods.impacts(t.ctx)).toEqual(expect.arrayContaining([expect.objectContaining({ stream: 'goals.indicator_reading', subjectId: indicator.id, cause: { kind: 'indicator_reading', id: late.id } })]));
    expect(await resultsFor(ana.user.ctx, query)).toEqual(before);
    expect((await goal(ana.user.ctx, { goalId: draft.id })).progress?.value).toBe(0.5);
  });
});
