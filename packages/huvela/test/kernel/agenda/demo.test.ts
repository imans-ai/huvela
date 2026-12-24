/**
 * The agenda's share of the demo story, loaded with the seeds it depends on as the development
 * middleware loads it (the cast answers the people port): the Responsibility Matrix of Taruvel
 * Indústria with an unassigned family, the Organization's own items, and marks done and waived on
 * the `br` statutory calendar of the two months before the anchor.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { agendaItems, organizationItems, responsibilities } from '../../../server/kernel/agenda';
import { demo } from '../../../server/kernel/agenda/demo';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { demo as calendarDemo } from '../../../server/kernel/calendar/demo';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext } from '../../support';

let ctx: Context;
let s: ReturnType<typeof bindStory>;

// This fixture loads the Agenda, not the Obligations register. Its authoritative source would
// replace the pack's due dates with filings, which this fixture does not seed.
vi.mock('../../../server/composition/obligations/register', () => ({ register: () => {} }));

beforeAll(async () => {
  const t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, {
    seeds: [
      { module: 'structure', demo: structureDemo },
      { module: 'access', demo: accessDemo },
      { module: 'calendar', demo: calendarDemo },
      { module: 'agenda', demo },
    ],
  });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
}, 300_000);

describe('the agenda demo', () => {
  it('sets the matrix of Taruvel Indústria with the external accountant and an unassigned family', async () => {
    const industria = s.legalEntity('legal-entity:taruvel-industria').id;
    const matrix = await responsibilities(ctx, { legalEntityId: industria });
    const holder = (family: string) => matrix.rows.find(row => row.family === family)?.holder ?? null;
    expect(holder('payroll')).toEqual({ kind: 'profile', profile: 'payroll_analyst' });
    expect(holder('taxes')).toMatchObject({ kind: 'external' });
    expect(holder('thirteenth')).toMatchObject({ kind: 'person' });
    expect(holder('annual_statements')).toBeNull();
  });

  it('holds a recurring and a one-off Organization item', async () => {
    const items = await organizationItems(ctx, { legalEntityId: s.legalEntity('legal-entity:taruvel-industria').id });
    expect(items.map(item => item.schedule.kind).sort()).toEqual(['monthly', 'once']);
  });

  it('shows marks done and waived, an overdue deposit and items due soon', async () => {
    const industria = s.legalEntity('legal-entity:taruvel-industria').id;
    const view = await agendaItems(ctx, { from: LocalDate.addMonths(s.anchor, -2), to: LocalDate.addDays(s.anchor, 14), legalEntityIds: [industria] });
    const marks = view.items.flatMap(item => (item.mark ? [item.mark.completion] : []));
    expect(marks).toContain('done');
    expect(marks).toContain('waived');
    expect(view.items.some(item => item.family === 'fgts' && item.timing === 'overdue')).toBe(true);
    expect(view.counts.due_soon).toBeGreaterThan(0);
  });
});
