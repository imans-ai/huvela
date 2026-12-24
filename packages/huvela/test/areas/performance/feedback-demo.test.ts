/**
 * The `feedback` group's share of the demo story: a dozen Feedback items with both visibilities, an
 * edited, a withdrawn, an archived and a reported one, an answer to a request, and two Feedback
 * Requests, one with an answered, a declined and an expired invitation. The story is loaded as the
 * development middleware loads it, with the seeds of the kernel, `org`, `people`, `competencies`
 * and `performance` only.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  performanceFeedback, performanceFeedbackInvitation, performanceFeedbackReport, performanceFeedbackRequest,
} from '../../../server/areas/performance/feedback/schema';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDemoDefaults } from '../../support/demo';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext } from '../../support';

let t: TestContext;
let anchor: LocalDate;

beforeAll(async () => {
  registerProcessingDeclarations(privacyDeclarations);
  registerDemoDefaults();
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const upToPeople = demoSeeds.findIndex(entry => entry.module === 'people');
  const seeds = demoSeeds.filter((entry, index) => index <= upToPeople || entry.module === 'competencies' || entry.module === 'performance');
  const loaded = await loadDemo(ctx, { seeds });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  anchor = loaded.anchor;
}, 300_000);

describe('the demo\'s Feedback', () => {
  it('sends a dozen items in both visibilities and every framework, edited, archived, unread, withdrawn and answering a request', async () => {
    const rows = await t.db.select().from(performanceFeedback).where(eq(performanceFeedback.organizationId, t.organization.id));
    expect(rows.length).toBeGreaterThanOrEqual(12);
    expect(new Set(rows.map(row => row.visibility))).toEqual(new Set(['recipient', 'recipient_and_manager']));
    expect(new Set(rows.map(row => row.framework))).toEqual(new Set(['none', 'sbi', 'start_stop_continue']));
    expect(rows.filter(row => row.state === 'withdrawn')).toHaveLength(1);
    expect(rows.some(row => row.editedAt !== null && row.firstOpenedAt === null)).toBe(true);
    expect(rows.some(row => row.archivedAt !== null)).toBe(true);
    expect(rows.some(row => row.firstOpenedAt === null && row.state === 'sent')).toBe(true);
    expect(rows.some(row => row.invitationId !== null)).toBe(true);
    for (const row of rows) expect(LocalDate.parse(row.sentAt.slice(0, 10)) <= anchor).toBe(true);
  });

  it('waits on one report in the moderation queue', async () => {
    const reports = await t.db.select().from(performanceFeedbackReport).where(eq(performanceFeedbackReport.organizationId, t.organization.id));
    expect(reports.filter(row => row.state === 'open')).toHaveLength(1);
  });

  it('seeds a self-request with mixed outcomes and two open requests about reports', async () => {
    const requests = await t.db.select().from(performanceFeedbackRequest).where(eq(performanceFeedbackRequest.organizationId, t.organization.id));
    expect(requests).toHaveLength(3);
    const own = requests.find(row => row.askedAs === 'self')!;
    const invitations = await t.db.select().from(performanceFeedbackInvitation)
      .where(and(eq(performanceFeedbackInvitation.organizationId, t.organization.id), eq(performanceFeedbackInvitation.requestId, own.id)));
    const states = invitations.map(row => (row.state === 'pending' && own.dueOn < anchor ? 'expired' : row.state)).sort();
    expect(states).toEqual(['answered', 'declined', 'expired']);
    expect(requests.filter(row => row.askedAs === 'manager').map(row => row.state)).toEqual(['open', 'open']);
  });
});
