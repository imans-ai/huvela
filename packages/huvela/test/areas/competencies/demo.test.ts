/**
 * The `competencies` area's share of the demo story: the library with its Company Values, the two
 * scale families, profiles by organisation, leadership, Job Family, Job Level, family and level and
 * Job, and assessed levels under the source keys the `performance` demo uses. The whole story is
 * loaded as the development middleware loads it (the cast answers the people port).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { catalogue, competencyDetail, library, profiles, scales, standing } from '../../../server/areas/competencies';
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

let undoDefaults: (() => void) | undefined;
afterAll(() => undoDefaults?.());

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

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

describe('the demo\'s competencies', () => {
  it('hold fourteen competencies, three values citing the story\'s Company Values and one citing none', async () => {
    const view = await library(ctx, {});
    expect(view.competencies).toHaveLength(14);
    const values = view.competencies.filter(row => row.current.groupCode === 'values');
    expect(values.map(row => [row.code, row.current.companyValue?.code ?? null])).toEqual([
      ['JUNTOS', 'juntos'],
      ['RESPEITO', null],
      ['RESULTADO', 'resultado'],
      ['SEGURANCA', 'seguranca'],
    ]);
    const reworded = view.competencies.find(row => row.code === 'RESOLUCAO-PROBLEMAS')!;
    expect((await competencyDetail(ctx, { id: reworded.id })).versions).toHaveLength(2);
    expect(await catalogue(ctx, {})).toHaveLength(14);
  });

  it('rate them on two scale families, the second version of Proficiência comparable with the first', async () => {
    const families = await scales(ctx, {});
    expect(families.map(family => [family.family, family.versions.length])).toEqual(expect.arrayContaining([['proficiencia', 2], ['expectativa', 1]]));
    const proficiency = families.find(family => family.family === 'proficiencia')!;
    expect(proficiency.versions.find(version => version.number === 2)?.comparableWithPrevious).toBe(true);
  });

  it('expect levels by every scope kind, with a future-dated change of the leadership profile', async () => {
    const kinds = new Set((await profiles(ctx, { on: s.anchor })).map(profile => profile.scope.kind));
    expect([...kinds].sort()).toEqual(['family_level', 'job', 'job_family', 'job_level', 'leadership', 'organization']);
    const leadership = (await profiles(ctx, { on: s.anchor })).find(profile => profile.scope.kind === 'leadership')!;
    expect(leadership.nextChangeOn).not.toBeNull();
  });

  it('record assessed levels under the performance demo\'s source keys, never low for a persona', async () => {
    const persona = s.relationships.find(relationship => relationship.key === s.personas[0]!.relationshipKey)!;
    const view = await standing(ctx, { relationshipId: persona.id, date: s.anchor });
    const assessed = view.entries.filter(entry => entry.assessed !== null);
    expect(assessed.length).toBeGreaterThan(0);
    expect(assessed.every(entry => (entry.assessed?.level ?? 0) >= 3)).toBe(true);
    expect(assessed[0]?.assessed?.source.id).toBe(s.id(`performance:review:previous-year:${persona.key}`));
  });
});
