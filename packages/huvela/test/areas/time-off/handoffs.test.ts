import { describe, expect, it } from 'vitest';
import { awayOn, classifyGap, payrollFacts, factsChangedSince } from '../../../server/areas/time-off';
import { reportDay } from '../../../server/areas/worktime';
import { LocalDate } from '../../../server/kernel/time';
import { newId } from '../../../server/kernel/ids';
import { createTestContext } from '../../support';
import { punchAt, resultsWorld, settle, sp } from '../worktime/results-world';

describe('time-off payroll hand-off', () => {
  it('returns a stable revision and an empty journal for an entity without facts', async () => {
    const { ctx } = await createTestContext();
    const legalEntityId = newId();
    const scope = { legalEntityId, from: LocalDate.parse('2026-11-01'), to: LocalDate.parse('2026-11-30') };
    const facts = await payrollFacts(ctx, scope);
    expect(facts.relationships).toEqual([]);
    expect(facts.revision).toMatch(/^[a-f0-9]{32}$/);
    expect((await payrollFacts(ctx, scope)).revision).toBe(facts.revision);
    expect(await factsChangedSince(ctx, { legalEntityId })).toEqual({ items: [], next: null });
  });
});

describe('attendance hand-off', () => {
  it('hands back no absence and records an unjustified gap which changes the expected day and payroll facts', async () => {
    const w = await resultsWorld();
    const relationshipId = w.report.relationshipId;
    const first = LocalDate.parse('2026-11-11');
    const second = LocalDate.parse('2026-11-09');
    await punchAt(w, sp('2026-11-10', '08:00'), sp('2026-11-10', '17:00'));
    await settle(w);
    async function gap(date: LocalDate) {
      const day = await reportDay(w.managerSession.ctx, { relationshipId, date });
      const missing = day.findings.find(item => item.kind === 'no_marks_expected_day');
      if (!missing) throw new Error(`Expected a gap on ${date}`);
      return { relationshipId, date, gapKey: `${relationshipId}:${date}`, revision: missing.fingerprint };
    }
    const firstInput = await gap(first);
    await expect(classifyGap(w.managerSession.ctx, { ...firstInput, revision: 'stale', decision: 'no_absence' })).rejects.toMatchObject({ code: 'version_conflict' });
    expect(await classifyGap(w.managerSession.ctx, { ...firstInput, decision: 'no_absence' })).toMatchObject({ absenceId: null });
    expect((await reportDay(w.managerSession.ctx, { relationshipId, date: first })).findings).toContainEqual(expect.objectContaining({ kind: 'no_marks_expected_day', acknowledged: true }));
    const result = await classifyGap(w.managerSession.ctx, { ...await gap(second), decision: 'unjustified' });
    expect(result.absenceId).not.toBeNull();
    await settle(w);
    expect((await reportDay(w.managerSession.ctx, { relationshipId, date: second })).findings.map(item => item.kind)).not.toContain('no_marks_expected_day');
    expect(await awayOn(w.t.ctx, { relationshipIds: [relationshipId], from: second, to: first })).toMatchObject([{ reasonClass: 'unjustified', absenceId: result.absenceId }]);
    const reading = await payrollFacts(w.t.ctx, { legalEntityId: w.legalEntityId, from: second, to: first });
    expect(reading.relationships).toMatchObject([{ relationshipId, unjustifiedDates: [second] }]);
    expect((await factsChangedSince(w.t.ctx, { legalEntityId: w.legalEntityId })).items).toContainEqual(expect.objectContaining({ factId: result.absenceId, change: 'added' }));
  });
});
