/**
 * The `performance` spine's share of the demo story: the Rating Scale and templates, the first
 * cycle launched three weeks before the anchor, and its reviews at every stage. The
 * story is loaded as the development middleware loads it (the cast answers the people port), with
 * the seeds of the kernel, `org`, `people`, `competencies` and `performance` only, so another
 * area's seed cannot hide this one.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { cycleReviews, cycles, programmes, ratingScales, review, templates } from '../../../server/areas/performance';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDemoDefaults } from '../../support/demo';
import { type TestContext, createTestContext, grantFor } from '../../support';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

beforeAll(async () => {
  registerProcessingDeclarations(privacyDeclarations);
  // The reference defaults the development load inserts first: the Access Profiles the personas'
  // Grants carry (with the performance capabilities) and the Result Document's type.
  registerDemoDefaults();
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const upToPeople = demoSeeds.findIndex(entry => entry.module === 'people');
  const seeds = demoSeeds.filter((entry, index) => index <= upToPeople || entry.module === 'competencies' || entry.module === 'performance');
  const loaded = await loadDemo(ctx, { seeds });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
  await grantFor(t, t, { capabilities: ['huvela.performance.view', 'huvela.performance.manage', 'huvela.performance.configure'] });
}, 300_000);

const reviewOf = async (cycleId: string, key: string) => {
  const rows = await cycleReviews(ctx, { cycleId: cycleId as never });
  return rows.find(row => row.relationshipId === s.relationship(`relationship:${key}`).id);
};

describe('the demo\'s performance reviews', () => {
  it('shows the employee’s measured, unmeasured and context goals in a review', async () => {
    const [entry] = await cycleReviews(ctx, { cycleId: s.id('performance:cycle:goals-review') });
    const view = await review(ctx, { reviewId: entry!.id });
    expect(view.goals?.snapshot).toMatchObject({
      goals: [{ attainment: 0.8, final: false }, { attainment: null, final: false }],
      context: [{ title: 'Reduzir paradas na linha de produção' }],
    });
  });
  it('publishes the reference templates and keeps the early-tenure template as a draft', async () => {
    expect((await ratingScales(ctx, {})).map(scale => [scale.family, scale.labels.length])).toEqual([['desempenho', 4]]);
    const rows = await templates(ctx, {});
    expect(rows.map(row => [row.code, row.state])).toEqual(expect.arrayContaining([['annual_180', 'published'], ['early_tenure', 'draft'], ['leadership_360', 'published'], ['operational_90', 'published']]));
  });

  it('run the first cycle over the plant and three people of the People unit, with a draft cycle beside it', async () => {
    const all = await cycles(ctx, {});
    const annual = all.find(entry => /^Avaliação anual \d{4}$/.test(entry.name))!;
    expect(annual.name).toMatch(/^Avaliação anual \d{4}$/);
    expect(annual.counts).toMatchObject({ released: 4, ready: 2 });
    expect(annual.counts.concluding).toBeGreaterThanOrEqual(2);
    expect(annual.counts.collecting).toBeGreaterThan(0);
    expect(all.some(entry => entry.state === 'draft')).toBe(true);
    expect((await reviewOf(annual.id, 'operator-2'))).toMatchObject({ state: 'ready', selfState: 'not_available' });
  });

  it('show a Decided Rating above the suggestion with its justification, and a returned form sent again', async () => {
    const annual = (await cycles(ctx, {})).find(entry => /^Avaliação anual \d{4}$/.test(entry.name))!;
    const hr = await review(ctx, { reviewId: (await reviewOf(annual.id, 'hr-analyst'))!.id });
    expect(hr).toMatchObject({ state: 'released', conclusion: { decided: { code: 'outstanding' } }, acknowledgement: { state: 'pending' } });
    expect(hr.conclusion?.justification).toBeTruthy();
    const payroll = await review(ctx, { reviewId: (await reviewOf(annual.id, 'payroll-analyst'))!.id });
    expect(payroll).toMatchObject({ acknowledgement: { state: 'pending' }, result: { number: 2 }, resultActions: { latestContest: { state: 'changed' } } });
    const amended = await review(ctx, { reviewId: (await reviewOf(annual.id, 'operator-3'))!.id });
    expect(amended.result?.number).toBe(2);
    expect(payroll.selfAnswers?.answers).toMatchObject({ results__safety: 'not_applicable' });
    const operator = await reviewOf(annual.id, 'operator');
    expect(operator).toMatchObject({ state: 'collecting', selfState: 'in_progress' });
  });

  it('opens a Leadership 360 review with both peer and report participation', async () => {
    const cycle = (await cycles(ctx, {})).find(entry => entry.name === 'Liderança 360')!;
    const [entry] = await cycleReviews(ctx, { cycleId: cycle.id });
    const view = await review(ctx, { reviewId: entry!.id });
    expect(view.nominations?.rows.map(rater => rater.relation)).toEqual(expect.arrayContaining(['peer', 'report']));
    expect(view.anonymous).toMatchObject({ cut: 'pooled' });
  });

  it('enrol the plant\'s recent hire in "Avaliação aos seis meses", and keep the early-tenure preset off', async () => {
    const rows = await programmes(ctx, {});
    expect(rows.map(row => [row.name, row.state, row.preset?.code ?? null]).sort()).toEqual([
      ['Avaliação aos seis meses', 'active', null],
      ['Avaliação de início de vínculo', 'draft', 'early_tenure'],
    ]);
    const sixMonths = rows.find(row => row.preset === null)!;
    expect(sixMonths.reviews).toEqual({ pending: 0, running: 1, ended: 0 });
    const programmeCycles = (await cycles(ctx, {})).filter(entry => entry.origin === 'programme');
    const enrolled = (await Promise.all(programmeCycles.map(entry => cycleReviews(ctx, { cycleId: entry.id })))).flat();
    expect(enrolled.find(row => row.relationshipId === s.relationship('relationship:operator-7').id)).toMatchObject({ state: 'collecting', managerState: 'invited' });
    // The hire on a trial contract ends before six months: not enrolled.
    expect(enrolled.some(row => row.relationshipId === s.relationship('relationship:recent-hire-on-trial').id)).toBe(false);
  });
});
