/**
 * The `meetings` group's share of the demo story: the manager persona's series with the employee
 * persona (Meetings held, one skipped, the next planned today by the cadence, carried action items,
 * the manager's Author Note), a series with a plant operator without a user account, a peer series,
 * and the maintenance series that ended when the Acting Manager took over, with its handover note
 * and the series that follows it. Loaded as the development middleware loads it (the cast answers
 * the people port), with the seeds of the kernel, `org`, `people`, `competencies` and `performance`
 * only.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  performanceActionItem, performanceAuthorNote, performanceHandoverNote, performanceMeeting, performanceOneOnOneSeries,
} from '../../../server/areas/performance/schema';
import { privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { registerDemoDefaults } from '../../support/demo';
import { type TestContext, createTestContext } from '../../support';

let t: TestContext;
let s: ReturnType<typeof bindStory>;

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
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 600_000);

const seriesRows = () => t.db.select().from(performanceOneOnOneSeries).where(eq(performanceOneOnOneSeries.organizationId, t.organization.id));

describe('the demo\'s 1:1s', () => {
  it('run the manager persona\'s series with the employee persona, with a skipped Meeting and the next one planned today', async () => {
    const manager = s.persona('manager');
    const employee = s.persona('employee');
    const main = (await seriesRows()).find(row => row.personAId === manager.personId && row.personBId === employee.personId);
    expect(main).toMatchObject({ kind: 'manager_report', cadence: 'biweekly', state: 'active' });
    const meetings = await t.db.select().from(performanceMeeting).where(and(eq(performanceMeeting.organizationId, t.organization.id), eq(performanceMeeting.seriesId, main!.id)));
    expect(meetings.map(row => [row.scheduledOn, row.state]).sort()).toEqual([
      [s.date({ days: -42 }), 'held'],
      [s.date({ days: -28 }), 'skipped'],
      [s.date({ days: -14 }), 'held'],
      [s.date({ days: 0 }), 'planned'],
    ].sort());
    const items = await t.db.select().from(performanceActionItem).where(eq(performanceActionItem.seriesId, main!.id));
    expect(items.map(row => row.state).sort()).toEqual(['done', 'open']);
  });

  it('keep Author Notes for the manager persona only', async () => {
    const notes = await t.db.select().from(performanceAuthorNote).where(eq(performanceAuthorNote.organizationId, t.organization.id));
    expect(notes.map(row => row.authorPersonId)).toEqual([s.persona('manager').personId]);
  });

  it('record a Meeting for a plant operator without a user account, and a peer series', async () => {
    const rows = await seriesRows();
    const operator = rows.find(row => row.personBId === s.relationship('relationship:operator-2').personId);
    expect(operator).toMatchObject({ kind: 'manager_report', cadence: 'monthly', state: 'active' });
    const [meeting] = await t.db.select().from(performanceMeeting).where(eq(performanceMeeting.seriesId, operator!.id));
    expect(meeting).toMatchObject({ state: 'held', recordedByManager: true });
    expect(rows.find(row => row.kind === 'peer')).toMatchObject({ state: 'active', personAId: s.persona('hr_generalist').personId, personBId: s.persona('payroll_analyst').personId });
  });

  it('end the maintenance series when the Acting Manager took over, with the handover note and the carried action item', async () => {
    const rows = await seriesRows();
    const technician = s.relationship('relationship:maintenance-technician');
    const ended = rows.find(row => row.personBId === technician.personId && row.state === 'ended');
    expect(ended).toMatchObject({ endReason: 'reporting_line_changed', endedOn: s.date({ days: -25 }), personAId: s.relationship('relationship:maintenance-coordinator').personId });
    const successor = rows.find(row => row.id === ended!.successorId);
    expect(successor).toMatchObject({ state: 'active', personAId: s.relationship('relationship:maintenance-technician-acting').personId, predecessorId: ended!.id });
    const [note] = await t.db.select().from(performanceHandoverNote).where(eq(performanceHandoverNote.seriesId, ended!.id));
    expect(note?.body).toContain('checklist');
    const carried = await t.db.select().from(performanceActionItem).where(eq(performanceActionItem.seriesId, successor!.id));
    expect(carried).toEqual([expect.objectContaining({ carriedFromId: ended!.id, state: 'open' })]);
  });
});
