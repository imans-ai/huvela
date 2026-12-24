/**
 * Access cases of 1:1 meetings, as data. For each viewer: what `series` and `meeting` return of one
 * Meeting with Shared Notes and both Author Notes.
 *
 * - The two participants read the content; each reads only their own Author Note.
 * - A manager above the report and HR with a Grant read dates, states and cadence only.
 * - The administrator (every Host Permission, a Grant over everyone with every class) reads dates
 *   only and no Author Note: no profile opens one.
 * - A colleague with no rule over the series gets `not_found`.
 *
 * The matrix of the route: HR reaches a series only through a Grant over the Legal Entity of its
 * counterpart.
 */
import { describe, expect, it } from 'vitest';
import { meeting, openMentorSeries, planMeeting, saveAuthorNote, saveSharedNotes, series, startSeries } from '../../../server/areas/performance';
import { defaults as performanceDefaults } from '../../../server/areas/performance/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import seriesRoute from '../../../server/api/huvela/ui/performance/one-on-ones/[seriesId].get';
import { type TestContext, describeAccessCases, recordTestAuditEvent, testLegalEntities } from '../../support';
import { type World, days, world } from './world';

registerDefaults('access', accessDefaults);
registerDefaults('performance', performanceDefaults);

const SINCE = LocalDate.parse('2024-01-02');

/** `learning`'s command opening a mentor series about the subject, as the access matrix arranges it. */
const openForSubject = defineCommand('performance-test.openForSubject', async (ctx, input: { mentorPersonId: Id; menteePersonId: Id }) => {
  await recordTestAuditEvent(ctx);
  return openMentorSeries(ctx, { ...input, programmeRef: 'learning:mentoring:matrix' });
});

async function seriesAbout(t: TestContext, subject: { personId: Id; legalEntityId: Id }): Promise<Id> {
  const mentor = t.people.addRelationship({ name: 'Matrix Mentor', legalEntityId: subject.legalEntityId, start: SINCE });
  return (await openForSubject(t.ctx, { mentorPersonId: mentor.personId, menteePersonId: subject.personId })).seriesId;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/performance/one-on-ones/[seriesId]',
  route: seriesRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: legalEntityId!, start: SINCE });
    return { params: { seriesId: await seriesAbout(t, subject) } };
  },
  population: {
    capability: 'huvela.performance.view',
    arrange: async (t, subject) => {
      const seriesId = await seriesAbout(t, subject);
      return { request: { params: { seriesId } }, markers: [seriesId] };
    },
  },
});

interface Arranged {
  readonly w: World;
  readonly seriesId: Id;
  readonly meetingId: Id;
  readonly colleague: TestContext;
}

async function arranged(): Promise<Arranged> {
  const w = await world();
  const started = await startSeries(w.manager.user!.ctx, { kind: 'manager_report', relationshipId: w.ana.relationshipId });
  const planned = await planMeeting(w.manager.user!.ctx, { seriesId: started.id, on: days(0) });
  await saveSharedNotes(w.manager.user!.ctx, { meetingId: planned.id, notes: 'SHARED-NOTES' }, { expectedVersion: planned.version });
  await saveAuthorNote(w.manager.user!.ctx, { meetingId: planned.id, body: 'MANAGER-NOTE' });
  await saveAuthorNote(w.ana.user!.ctx, { meetingId: planned.id, body: 'REPORT-NOTE' });
  const colleague = (await w.member('Carla Colega')).user!;
  return { w, seriesId: started.id, meetingId: planned.id, colleague };
}

type Expectation
  = | { readonly reach: 'not_found' }
    | { readonly reach: 'participant' | 'observer'; readonly sharedNotes: boolean; readonly authorNote: string | null };

/** The cases: who views, and what they get. */
const CASES: readonly { readonly viewer: string; readonly as: (a: Arranged) => TestContext; readonly expect: Expectation }[] = [
  { viewer: 'the manager (participant)', as: a => a.w.manager.user!, expect: { reach: 'participant', sharedNotes: true, authorNote: 'MANAGER-NOTE' } },
  { viewer: 'the report (participant)', as: a => a.w.ana.user!, expect: { reach: 'participant', sharedNotes: true, authorNote: 'REPORT-NOTE' } },
  { viewer: 'the second-level manager', as: a => a.w.chief.user!, expect: { reach: 'observer', sharedNotes: false, authorNote: null } },
  { viewer: 'HR with a Grant', as: a => a.w.hr.user!, expect: { reach: 'observer', sharedNotes: false, authorNote: null } },
  { viewer: 'the administrator (a Grant over everyone, every class)', as: a => a.w.t, expect: { reach: 'observer', sharedNotes: false, authorNote: null } },
  { viewer: 'a colleague with no rule over it', as: a => a.colleague, expect: { reach: 'not_found' } },
];

describe('access cases of a 1:1 Series and its Meeting', () => {
  for (const entry of CASES) {
    it(`${entry.viewer}: ${entry.expect.reach}`, async () => {
      const a = await arranged();
      const viewer = entry.as(a);
      if (entry.expect.reach === 'not_found') {
        await expect(series(viewer.ctx, { seriesId: a.seriesId })).rejects.toMatchObject({ code: 'not_found' });
        await expect(meeting(viewer.ctx, { meetingId: a.meetingId })).rejects.toMatchObject({ code: 'not_found' });
        return;
      }
      const seen = await series(viewer.ctx, { seriesId: a.seriesId });
      expect(seen.role).toBe(entry.expect.reach);
      expect(seen.meetings.map(item => item.on)).toEqual([days(0)]);
      const opened = await meeting(viewer.ctx, { meetingId: a.meetingId });
      expect(opened.sharedNotes !== null).toBe(entry.expect.sharedNotes);
      expect(opened.authorNote?.body ?? null).toBe(entry.expect.authorNote);
      const text = JSON.stringify([seen, opened]);
      for (const note of ['MANAGER-NOTE', 'REPORT-NOTE']) {
        if (note !== entry.expect.authorNote) expect(text).not.toContain(note);
      }
      if (!entry.expect.sharedNotes) expect(text).not.toContain('SHARED-NOTES');
    });
  }
});
