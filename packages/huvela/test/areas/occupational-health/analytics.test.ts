import { expect, it } from 'vitest';
import { openExam, recordPerformed } from '../../../server/areas/occupational-health';
import { createPerson, draftRelationship } from '../../../server/areas/people';
import { privacyDeclarations } from '../../../server/composition';
import { catalogue, evaluateBoard, registerDimension } from '../../../server/kernel/analytics';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor, testLegalEntities } from '../../support';
import { placementFacts, testEstablishment } from '../people/placement';

it.each(['health_clinical', 'protected'] as const)('refuses to register a %s dimension', (dataClass) => {
  expect(() => registerDimension({
    code: 'occupational-health.forbidden', version: 1, subject: 'relationship', dataClass, tier: 'sensitive',
    labelKey: 'huvela.occupational_health.analytics.board', supportsAsKnownAt: false, rows: async () => [],
  })).toThrow(/never enters analytics/);
});

it('releases exam compliance only as whole-establishment counts and rates, hiding small complements', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.people.manage', 'huvela.occupational_health.view', 'huvela.occupational_health.exams_manage'], dataClasses: ['directory', 'personal_identity', 'employment', 'health_occupational'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const establishmentId = await testEstablishment(t, legalEntityId!);
  const facts = await placementFacts(t, legalEntityId!);
  const start = LocalDate.parse('2026-09-01');
  const on = LocalDate.endOfMonth(start);
  const query = { code: 'occupational-health.insights', on, scope: { kind: 'establishment', id: establishmentId } as const };
  const unregister = registerProcessingDeclarations(privacyDeclarations);
  try {
    const entries = await catalogue(t.ctx, {});
    expect(entries.releasedCells.filter(({ owner }) => owner === 'occupational-health')).toHaveLength(3);
    expect(entries.metrics.some(({ owner }) => owner === 'occupational-health')).toBe(false);
    const read = () => evaluateBoard(t.ctx, query);
    expect((await read()).tiles.map(tile => tile.kind === 'released' && tile.cells.cells[0]?.state)).toEqual(Array(3).fill('not_applicable'));
    for (let index = 0; index < 10; index++) {
      // Recorded periodic exams, as in the Manaus demo; five performed on time and five due.
      const person = await createPerson(t.ctx, { civilIdentity: { legalName: `Fictional Worker ${index}`, givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-05-02') } });
      const { relationship } = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: legalEntityId!, kind: 'employee', start, contractTerms: { contractType: 'indefinite' }, facts });
      t.people.addRelationship({ personId: person.id, relationshipId: relationship.id, legalEntityId: legalEntityId!, establishmentId, start });
      const saved = await openExam(t.ctx, { relationshipId: relationship.id, purpose: 'periodic', anchor: 'opening', dueOn: on });
      if (index < 5) await recordPerformed(t.ctx, { examId: saved.id, performedOn: on, procedures: [] });
      if (index === 5) {
        expect((await read()).tiles.map(tile => tile.kind === 'released' && tile.cells.cells[0]?.state)).toEqual(Array(3).fill('suppressed'));
      }
    }
    expect((await read()).tiles.map(tile => tile.kind === 'released' && tile.cells.cells[0]?.value)).toEqual([50, 10, 5]);
    const outOfScope = await evaluateBoard(t.ctx, { ...query, scope: { kind: 'unit', id: establishmentId } });
    expect(outOfScope.tiles.every(tile => tile.kind === 'error' && tile.error.code === 'unsupported')).toBe(true);

    const viewer = await t.asUser({ id: 'analytics-viewer' }, { permissions: ['huvela.occupational_health.view'] });
    await grantFor(t, viewer, { capabilities: ['huvela.occupational_health.view'], dataClasses: ['employment'] });
    expect((await evaluateBoard(viewer.ctx, query)).tiles.map(tile => tile.kind === 'released' && tile.cells.cells)).toEqual([[], [], []]);
  }
  finally {
    unregister();
  }
});
