/**
 * Operation group `observations`'s share of the demo story: the manager persona's direct
 * assessments, visible in her team matrix with coverage counts; the employee persona's answer,
 * declaration and Reference Person label; training and hiring Observations. The whole story is
 * loaded as the development middleware loads it (the cast answers the people port).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { observations, referencePeople, standing, tagMappings } from '../../../server/areas/competencies';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { type TestContext, createTestContext, grantFor } from '../../support';
import { demoSeedsFor, registerDemoDefaults } from '../../support/demo';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

let undoDefaults: (() => void) | undefined;
afterAll(() => undoDefaults?.());

beforeAll(async () => {
  undoDefaults = registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: demoSeedsFor('competencies') });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
  await grantFor(t, t, { capabilities: ['huvela.competencies.view', 'huvela.competencies.manage'] });
}, 300_000);

describe('the demo\'s competency observations', () => {
  it('give the manager persona direct assessments of her reports, with a note each, and no low level for a persona', async () => {
    const employee = s.persona('employee');
    const view = await standing(ctx, { relationshipId: employee.relationshipId, date: s.anchor });
    const direct = view.entries.flatMap(entry => (entry.assessed?.source.kind === 'direct' ? [entry.assessed] : []));
    expect(direct.length).toBeGreaterThan(0);
    expect(direct.every(assessed => (assessed.note ?? '') !== '' && assessed.level >= 3)).toBe(true);
    expect(direct.some(assessed => assessed.response !== null)).toBe(true);
  });

  it('leave some of the manager persona\'s reports assessed directly and some not, so the matrix has both', async () => {
    const manager = s.persona('manager');
    const reports = s.relationships.filter(relationship => relationship.unitId === s.unit('unit:production').id
      && relationship.id !== manager.relationshipId
      && !relationship.draft
      && relationship.end === null);
    const assessedDirectly: boolean[] = [];
    for (const report of reports) {
      const view = await standing(ctx, { relationshipId: report.id, date: s.anchor });
      assessedDirectly.push(view.entries.some(entry => entry.assessed?.source.kind === 'direct' && entry.code === 'OPERACAO-SEGURA'));
    }
    expect(assessedDirectly.filter(Boolean).length).toBeGreaterThan(2);
    expect(assessedDirectly.filter(value => !value).length).toBeGreaterThan(0);
  });

  it('record the employee persona\'s declaration, training and hiring Observations, labels and tag mappings', async () => {
    const employee = s.persona('employee');
    const mine = await observations(ctx, { personId: employee.personId });
    expect(mine.observations.map(row => row.source)).toContain('self_declared');
    expect(mine.references.map(row => row.code)).toEqual(['OPERACAO-SEGURA']);
    const trained = await observations(ctx, { personId: s.relationship('relationship:operator-2').personId });
    expect(trained.observations.map(row => row.source)).toContain('learning_completed');
    const hire = await observations(ctx, { personId: s.relationship(s.cases.recentHireOnTrial).personId });
    expect(hire.observations.map(row => row.source)).toEqual(['selection', 'selection']);
    expect((await tagMappings(ctx, {})).map(row => row.tag)).toEqual(['empilhadeira', 'iso 9001']);
    const references = await referencePeople(ctx, { competencyId: s.id('competencies:competency:OPERACAO-SEGURA') });
    expect(references.map(row => row.personId)).toEqual([employee.personId]);
  });
});
