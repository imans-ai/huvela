/**
 * The `time-off` area's share of the demo story: the story's three leaves are Absences, recorded
 * through the area's own write path with the story's ids. The whole story is loaded as the
 * development middleware loads it (the cast answers the people port).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import { absence, treatmentAt } from '../../../server/areas/time-off';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeedsFor, registerDemoDefaults } from '../../support/demo';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor } from '../../support';

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;

beforeAll(async () => {
  registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: demoSeedsFor('time-off') });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
  await grantFor(t, t, { capabilities: ['huvela.time_off.view'] });
}, 300_000);

describe('the demo\'s leaves', () => {
  it('are the story\'s three absences, with the statutory type of each', async () => {
    expect(s.absences).toHaveLength(3);
    const types = await Promise.all(s.absences.map(async leave => (await absence(ctx, { absenceId: leave.id })).type?.code ?? null));
    expect(types).toEqual(['br.maternity', 'br.sickness', 'br.sickness']);
  });

  it('split a sickness into the employer\'s fifteen days and the benefit pending', async () => {
    const cleide = s.absences[1]!;
    const detail = await absence(ctx, { absenceId: cleide.id });
    expect(detail.segments.map(segment => segment.kind)).toEqual(['employer_paid', 'benefit_pending']);
    expect(detail.segments[1]!.startsOn).toBe(LocalDate.addDays(cleide.from, 15));
    expect(await treatmentAt(ctx, { relationshipId: cleide.relationshipId, date: s.anchor })).toMatchObject({ state: 'known', contractEffect: 'interruption' });
  });
});
