import { expect, it } from 'vitest';
import { jobCatalogue, possibilities, saveCareerLink } from '../../../server/areas/career';
import { saveJob } from '../../../server/areas/org';
import { register as profile } from '../../../server/composition/career/profile';
import { register as paths } from '../../../server/composition/career/possibilities';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, linkFor, testLegalEntities } from '../../support';

profile();
paths();

it('offers paths from a hidden current Job without exposing that Job or another hidden Job', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [entity] = await testLegalEntities(t, 1);
  const date = LocalDate.parse('2026-11-14');
  const from = await saveJob(t.ctx, { code: 'QUALITY', title: 'Quality', validFrom: date, internallyVisible: false });
  const to = await saveJob(t.ctx, { code: 'COORD', title: 'Production coordinator', validFrom: date });
  const hidden = await saveJob(t.ctx, { code: 'DIRECTOR', title: 'Director', validFrom: date, internallyVisible: false });
  const worker = t.people.addRelationship({ name: 'Ana Luz', legalEntityId: entity!, start: date, jobId: from.id });
  const self = await t.asUser({ id: 'worker' }, { permissions: 'all' });
  await linkFor(t, self, worker.personId);
  await expectAuditEvent(t, { action: 'career.link.saved' }, () => saveCareerLink(t.ctx, { fromJobId: from.id, toJobId: to.id, kind: 'add', validFrom: date, note: 'Broaden experience' }));
  await saveCareerLink(t.ctx, { fromJobId: from.id, toJobId: hidden.id, kind: 'add', validFrom: date });
  expect((await jobCatalogue(self.ctx, { on: date })).map(job => job.id)).toEqual([to.id]);
  const view = await possibilities(self.ctx, { relationshipId: worker.relationshipId, date });
  expect(view.currentJob).toBeNull();
  expect(view.paths).toMatchObject([{ id: to.id, reason: 'curated', note: 'Broaden experience', payRange: null, performance: { state: 'unknown' } }]);
  expect(await possibilities(self.ctx, { relationshipId: worker.relationshipId, date, targetJobId: hidden.id })).toEqual({ currentJob: null, paths: [] });
});
