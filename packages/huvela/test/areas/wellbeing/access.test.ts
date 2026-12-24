import { createExternalParty } from '../../../server/areas/people';
import { enrol, saveProgramme } from '../../../server/areas/wellbeing';
import myEnrolments from '../../../server/api/huvela/ui/wellbeing/enrolments.get';
import programmesFor from '../../../server/api/huvela/ui/wellbeing/programmes.get';
import roster from '../../../server/api/huvela/ui/wellbeing/roster.get';
import { unlinkPerson } from '../../../server/kernel/access';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, describeAccessCases, linkFor } from '../../support';
import { expect } from 'vitest';

const start = LocalDate.parse('2024-01-01');
async function arrange(t: TestContext, personId?: Parameters<typeof linkFor>[2]) {
  const provider = await createExternalParty(t.ctx, { type: 'organization', name: 'Example Provider', country: 'BR', roles: ['assistance_provider'] });
  const programme = await saveProgramme(t.ctx, {
    title: 'Running group', description: 'Weekly running group', providerId: provider.id, category: 'physical_activity',
    kind: 'enrolment', capacity: 5, startsOn: start, endsOn: LocalDate.parse('2026-12-31'), audience: { groups: [[]] },
  });
  if (personId) {
    const worker = await t.asUser({ id: 'wellbeing-setup-worker' }, { permissions: ['huvela.wellbeing.view'] });
    const link = await linkFor(t, worker, personId);
    await enrol(worker.ctx, { programmeId: programme.id });
    await unlinkPerson((await accessAdministrator(t)).ctx, { id: link.id });
  }
  return programme;
}

const empty = (response: { status: number; body: unknown }) => {
  expect(response.status).toBe(200);
  expect(response.body).toEqual([]);
};

describeAccessCases({
  name: 'wellbeing programmes for the viewer', route: programmesFor,
  arrange: async (t) => {
    await arrange(t);
    return {};
  },
  anotherOrganization: empty,
  selfOnly: {
    capability: 'huvela.wellbeing.view', expect: 'absent',
    arrange: async (t, subject) => ({ request: {}, markers: [(await arrange(t, subject.personId)).id] }),
  },
});

describeAccessCases({
  name: 'wellbeing own enrolments', route: myEnrolments,
  arrange: async (t) => {
    await arrange(t);
    return {};
  },
  anotherOrganization: empty,
  selfOnly: {
    capability: 'huvela.wellbeing.view', expect: 'absent',
    arrange: async (t, subject) => ({ request: {}, markers: [(await arrange(t, subject.personId)).id] }),
  },
});

describeAccessCases({
  name: 'wellbeing organiser roster', route: roster,
  arrange: async t => ({ query: { programmeId: (await arrange(t)).id } }),
  population: {
    capability: 'huvela.wellbeing.roster', expect: 'absent',
    arrange: async (t, subject) => ({ request: { query: { programmeId: (await arrange(t, subject.personId)).id } }, markers: [subject.personId] }),
  },
});
