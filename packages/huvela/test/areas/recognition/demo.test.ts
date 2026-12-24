/**
 * The recognition share of the demo story: thirty Recognitions over three months across the four
 * Company Values, with a question waiting for the payroll approver, one private, one hidden by its
 * recipient, one hidden by a moderator, one waiting for a plant operator with no Host User and an
 * open report; loaded with the cast people port.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { mine, moderationQueue, wall } from '../../../server/areas/recognition';
import { recognitionRecipient, recognitionRecognition } from '../../../server/areas/recognition/schema';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { type TestContext, createTestContext } from '../../support';
import { registerDemoDefaults } from '../../support/demo';

function contextOf(t: TestContext, user: TestContext) {
  const host = { session: user.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  return createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
}

describe('the demo', () => {
  beforeAll(registerDemoDefaults);
  it('seeds thirty Recognitions across the values, in every state the story describes', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const wanted = new Set<string>(['recognition']);
    for (let grew = true; grew;) {
      grew = false;
      for (const entry of demoSeeds) {
        if (!wanted.has(entry.module) || !entry.demo) continue;
        for (const module of entry.demo.dependsOn) {
          if (!wanted.has(module)) {
            wanted.add(module);
            grew = true;
          }
        }
      }
    }
    const loaded = await loadDemo(contextOf(t, t), { seeds: demoSeeds.filter(entry => wanted.has(entry.module)) });
    expect(loaded.status).toBe('loaded');

    const rows = (await t.db.select().from(recognitionRecognition)).filter(row => row.organizationId === t.organization.id);
    expect(rows).toHaveLength(30);
    expect(new Set(rows.map(row => row.valueCode))).toEqual(new Set(['seguranca', 'juntos', 'resultado', 'aprender']));
    expect(rows.map(row => row.state).filter(state => state !== 'active')).toEqual(['hidden_by_moderator']);
    expect(rows.filter(row => row.audience === 'private')).toHaveLength(1);
    const parts = (await t.db.select().from(recognitionRecipient)).filter(row => row.organizationId === t.organization.id).map(row => row.publication);
    expect(parts.filter(part => part === 'awaiting_recipient')).toHaveLength(1);
    expect(parts.filter(part => part === 'hidden')).toHaveLength(1);
    expect(parts.filter(part => part === 'pending')).toHaveLength(1);

    const approver = contextOf(t, await t.asUser({ id: 'demo-persona:payroll_approver', name: 'Renata' }, { permissions: ['huvela.recognition.use'] }));
    const page = await wall(approver, {});
    expect(page.items.length).toBeGreaterThanOrEqual(15);
    expect(page.items.every(card => card.publication === 'public' && card.message !== null)).toBe(true);
    const own = await mine(approver, {});
    expect(own.questions).toHaveLength(1);
    expect(own.preference?.show).toBe('ask_me_first');

    const moderator = contextOf(t, await t.asUser({ id: 'demo-persona:hr_generalist', name: 'Bruno' }, { permissions: ['huvela.recognition.use', 'huvela.recognition.moderate'] }));
    const queue = await moderationQueue(moderator, {});
    expect(queue.reported).toHaveLength(1);
    expect(queue.hidden.map(item => item.reason)).toEqual(['Expõe informação de saúde de um colega.']);
  }, 300_000);
});
