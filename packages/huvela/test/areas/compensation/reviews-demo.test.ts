import { expect, it } from 'vitest';
import { myWorksheets, offCycleChanges, reviewRequests, worksheet } from '../../../server/areas/compensation';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { PERSONA_USER_PREFIX } from '../../../server/kernel/access';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { createTestContext } from '../../support';
import { demoSeedsFor, registerDemoDefaults } from '../../support/demo';

it('loads the compensation worklists and gives Cláudia an open planning worksheet', async () => {
  const undo = registerDemoDefaults();
  const undoPrivacy = registerProcessingDeclarations(privacyDeclarations);
  try {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const provide = [providePeoplePort(castPeoplePort)];
    const ctx = createContext({ host, clock: t.clock, provide });
    const loaded = await loadDemo(ctx, { seeds: demoSeedsFor('compensation') });
    if (loaded.status !== 'loaded') throw new Error(`Demo not loaded: ${loaded.status}`);
    const s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    const admin = await t.asUser({ id: `${PERSONA_USER_PREFIX}administrator` }, { permissions: 'all' });
    const as = createContext({ host: { ...host, session: admin.session }, clock: t.clock, provide });
    await expect(offCycleChanges(as, {})).resolves.toContainEqual(expect.objectContaining({ id: s.id('compensation:off-cycle:finance-assistant'), state: 'pending' }));
    await expect(reviewRequests(as, {})).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: s.id('compensation:request:people-payroll'), state: 'requested' }),
      expect.objectContaining({ id: s.id('compensation:request:operator'), state: 'declined' }),
    ]));
    const reviewId = s.id('compensation:review:people');
    await expect(myWorksheets(as, {})).resolves.toContainEqual(expect.objectContaining({ id: reviewId, state: 'planning' }));
    const sheet = await worksheet(as, { reviewId });
    expect(sheet.rows.filter(row => !row.plannedByCompensation)).toContainEqual(expect.objectContaining({ relationshipId: s.relationship('relationship:people-payroll-coordinator').id }));
  }
  finally {
    undoPrivacy();
    undo();
  }
}, 300_000);
