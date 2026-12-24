/**
 * Celebrations, settings and the access cases of the `recognition` area: the Celebration audience
 * and its exclusions, the Home card "this week", settings holders seeing the Organization's totals
 * only, no count per person anywhere, and the routes' access cases as data.
 */
import { describe, expect, it } from 'vitest';
import { celebrations, forFeed, mine, receivedBy, recognise, saveSettings, setPreference, settings, wall } from '../../../server/areas/recognition';
import { homeCards } from '../../../server/kernel/nav';
import type { LocalDate } from '../../../server/kernel/time';
import celebrationsRoute from '../../../server/api/huvela/ui/recognition/celebrations.get';
import mineRoute from '../../../server/api/huvela/ui/recognition/mine.get';
import moderationRoute from '../../../server/api/huvela/ui/recognition/moderation.get';
import recogniseRoute from '../../../server/api/huvela/ui/recognition/recognitions/index.post';
import settingsRoute from '../../../server/api/huvela/ui/recognition/settings.get';
import wallRoute from '../../../server/api/huvela/ui/recognition/wall.get';
import withdrawRoute from '../../../server/api/huvela/ui/recognition/recognitions/[id]/withdraw.post';
import { describeAccessCases, linkFor, testLegalEntities } from '../../support';
import { CONFIGURE, USE, type World, day, directory, restricted, world } from './world';

const WEEK = { from: day('2026-11-16'), to: day('2026-11-22') };

const kinds = (items: readonly { kind: string; person: { name: string | null }; on: LocalDate; years: number | null }[]) =>
  items.map(item => [item.kind, item.person.name, item.on, item.years]);

/** Every key of a JSON value, at any depth. */
function keysOf(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) for (const item of value) keysOf(item, into);
  else if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      into.add(key);
      keysOf(inner, into);
    }
  }
  return into;
}

const COUNTING = /count|total|rank|score|points|badge|most/i;

describe('Celebrations', () => {
  it('show this week’s work anniversaries and published birthdays of the viewer’s Establishment', async () => {
    const w = await world();
    const ana = await w.user('ana');
    for (const key of ['bia', 'caio', 'davi', 'edu'] as const) await w.user(key);
    directory.birthdays.set(w.people.davi.personId, { month: 11, day: 20 });
    directory.birthdays.set(w.people.caio.personId, { month: 11, day: 19 });
    const view = await celebrations(ana.ctx, WEEK);
    // Caio works at São Paulo; Gil has no Host User; Bia's anniversary is in March.
    expect(kinds(view.items)).toEqual([
      ['work_anniversary', 'Ana Prado', '2026-11-18', 5],
      ['work_anniversary', 'Davi Rocha', '2026-11-18', 5],
      ['work_anniversary', 'Edu Matos', '2026-11-18', 5],
      ['birthday', 'Davi Rocha', '2026-11-20', null],
    ]);
  });

  it('follow the scope setting: the unit, or the whole Organization', async () => {
    const w = await world();
    const ana = await w.user('ana');
    for (const key of ['caio', 'davi'] as const) await w.user(key);
    const admin = await w.user('edu', [USE, CONFIGURE]);
    await saveSettings(admin.ctx, { wallOn: true, defaultPreference: 'publicly', allowance: 10, celebrationScope: 'unit' });
    expect((await celebrations(ana.ctx, WEEK)).items.map(item => item.person.name)).toEqual(['Ana Prado', 'Edu Matos']);
    await saveSettings(admin.ctx, { wallOn: true, defaultPreference: 'publicly', allowance: 10, celebrationScope: 'organization' }, { expectedVersion: 1 });
    expect((await celebrations(ana.ctx, WEEK)).items.map(item => item.person.name)).toEqual(['Ana Prado', 'Caio Lins', 'Davi Rocha', 'Edu Matos']);
  });

  it('leave out an anniversary switched off, hide the number on request, and leave out whom the Directory does not list', async () => {
    const w = await world();
    const ana = await w.user('ana');
    const davi = await w.user('davi');
    const edu = await w.user('edu');
    await w.user('bia');
    await setPreference(davi.ctx, { anniversary: 'off' });
    await setPreference(edu.ctx, { anniversary: 'hidden_number' });
    directory.birthdays.set(w.people.bia.personId, { month: 11, day: 21 });
    expect(kinds((await celebrations(ana.ctx, WEEK)).items)).toEqual([
      ['work_anniversary', 'Ana Prado', '2026-11-18', 5],
      ['work_anniversary', 'Edu Matos', '2026-11-18', null],
      ['birthday', 'Bia Torres', '2026-11-21', null],
    ]);
    directory.unlisted.add(w.people.edu.personId);
    restricted.add(w.people.bia.personId);
    expect(kinds((await celebrations(ana.ctx, WEEK)).items)).toEqual([['work_anniversary', 'Ana Prado', '2026-11-18', 5]]);
    restricted.clear();
  });

  it('give nothing to a viewer with no Person or no Permission, and refuse a window over 62 days', async () => {
    const w = await world();
    await w.user('ana');
    const unlinked = await w.t.asUser({ id: 'user-nobody', name: 'Ninguém' }, { permissions: [USE] });
    expect((await celebrations(unlinked.ctx, WEEK)).items).toEqual([]);
    await expect(celebrations(unlinked.ctx, { from: day('2026-11-01'), to: day('2027-01-31') })).rejects.toMatchObject({ details: { rule: 'invalid_window' } });
  });

  it('fill the Home card "this week"', async () => {
    const w = await world();
    const ana = await w.user('ana');
    const card = (await homeCards(ana.ctx, {})).cards.find(item => item.id === 'recognition.celebrations');
    expect(card).toMatchObject({ data: { from: '2026-11-16', to: '2026-11-22', items: [expect.objectContaining({ kind: 'work_anniversary', on: '2026-11-18' })] } });
    // Alone at São Paulo, with his own anniversary switched off, Caio has nothing to celebrate this week.
    const caio = await w.user('caio');
    await setPreference(caio.ctx, { anniversary: 'off' });
    expect((await homeCards(caio.ctx, {})).cards.map(item => item.id)).not.toContain('recognition.celebrations');
  });
});

describe('what nobody is shown', () => {
  async function busy(w: World) {
    const ana = await w.user('ana');
    for (const key of ['bia', 'caio', 'davi'] as const) await w.user(key);
    for (const [n, person] of (['bia', 'bia', 'caio', 'davi'] as const).entries()) {
      await recognise(ana.ctx, { recipientIds: [w.people[person].personId], valueCode: n % 2 ? 'safety' : 'together', message: w.text(n), audience: 'public' });
    }
    return ana;
  }

  it('has no count, ranking or total per person on any read a colleague makes', async () => {
    const w = await world();
    const ana = await busy(w);
    const bia = await w.user('bia');
    const page = await wall(bia.ctx, {});
    expect(page.items).toHaveLength(4);
    const reads = [
      page,
      await mine(bia.ctx, {}),
      await mine(ana.ctx, {}),
      await forFeed(bia.ctx, { ids: page.items.map(item => item.id) }),
      await receivedBy(bia.ctx, { personId: w.people.bia.personId, period: { from: day('2026-11-01'), to: day('2026-11-30') } }),
      await celebrations(bia.ctx, WEEK),
    ];
    for (const read of reads) expect([...keysOf(read)].filter(key => COUNTING.test(key))).toEqual([]);
  });

  it('gives settings holders the Organization’s monthly totals and the distribution by value, and nobody else', async () => {
    const w = await world();
    await busy(w);
    const bia = await w.user('bia');
    await expect(settings(bia.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    const admin = await w.user('edu', [USE, CONFIGURE]);
    const view = await settings(admin.ctx, {});
    expect(view).toMatchObject({ wallOn: true, defaultPreference: 'publicly', allowance: 10, celebrationScope: 'establishment', version: 0 });
    expect(view.months).toHaveLength(12);
    expect(view.months.at(-1)).toEqual({ month: '2026-11', total: 4 });
    expect(view.values.map(item => [item.code, item.total])).toEqual([['safety', 2], ['together', 2]]);
    // The totals are the Organization's: no Person, unit or manager is named.
    const text = JSON.stringify({ months: view.months, values: view.values });
    for (const person of Object.values(w.people)) expect(text).not.toContain(person.personId);
    expect(view.notes).toEqual([]);
    await expect(saveSettings(admin.ctx, { wallOn: true, defaultPreference: 'publicly', allowance: 51, celebrationScope: 'unit' })).rejects.toMatchObject({ details: { rule: 'allowance_out_of_range' } });
  });
});

describe('the routes', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/recognition/wall',
    route: wallRoute,
    arrange: async () => ({ query: {} }),
    anotherOrganization: response => expect(response.body).toMatchObject({ items: [] }),
  });
  describeAccessCases({
    name: 'GET /api/huvela/ui/recognition/mine',
    route: mineRoute,
    arrange: async () => ({ query: {} }),
    anotherOrganization: response => expect(response.body).toMatchObject({ given: [], received: [] }),
  });
  describeAccessCases({
    name: 'GET /api/huvela/ui/recognition/celebrations',
    route: celebrationsRoute,
    arrange: async () => ({ query: { from: '2026-11-16', to: '2026-11-22' } }),
    anotherOrganization: response => expect(response.body).toMatchObject({ items: [] }),
  });
  describeAccessCases({
    name: 'GET /api/huvela/ui/recognition/moderation',
    route: moderationRoute,
    arrange: async () => ({ query: {} }),
    anotherOrganization: response => expect(response.body).toEqual({ reported: [], hidden: [] }),
  });
  describeAccessCases({
    name: 'GET /api/huvela/ui/recognition/settings',
    route: settingsRoute,
    arrange: async () => ({ query: {} }),
    anotherOrganization: response => expect(response.body).toMatchObject({ version: 0 }),
  });
  describeAccessCases({
    name: 'POST /api/huvela/ui/recognition/recognitions/[id]/withdraw',
    route: withdrawRoute,
    arrange: async (t) => {
      const [entity] = await testLegalEntities(t, 1);
      const author = t.people.addRelationship({ name: 'Ana Prado', legalEntityId: entity!, start: day('2021-11-18') });
      const recipient = t.people.addRelationship({ name: 'Bia Torres', legalEntityId: entity!, start: day('2021-11-18') });
      await linkFor(t, t, author.personId);
      const card = await recognise(t.ctx, { recipientIds: [recipient.personId], message: 'Obrigada pela ajuda com a escala de dezembro da equipe.', audience: 'public' });
      return { method: 'POST', params: { id: card.id }, body: {} };
    },
    // The other Organization's user is no Person there: refused before the Recognition is looked for, and it is never served.
    anotherOrganization: response => expect([403, 404]).toContain(response.status),
  });

  it('gives a Recognition through its route', async () => {
    const w = await world();
    const ana = await w.user('ana');
    await w.user('bia');
    const response = await ana.request(recogniseRoute, {
      method: 'POST',
      body: { recipientIds: [w.people.bia.personId], valueCode: 'together', message: w.text(), audience: 'public' },
      headers: { 'idempotency-key': 'give-1' },
    });
    expect(response).toMatchObject({ status: 201, body: { role: 'author', publication: 'public' } });
  });
});
