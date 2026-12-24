/**
 * The `offer` group of the `services` area through its entry point (ADR 0090): Linked Services
 * registered by a fake area appear for their Actor Stage, openers, Permission, owner condition and
 * HR's narrowing Audience only; HR's overlay hides, re-labels, re-orders and features, and never
 * widens; My requests merges two fake sources, neutralises a restricted row, pages, and reports a
 * source that fails or answers a malformed row; search finds only what the viewer may use; the "Ask
 * HR" link; typed errors; audit events; access cases.
 */
import type { PermissionCode } from '@imans/app-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type LinkedServiceDefinition, type RequestSourceRow, askHrLink, askHrRecordLinkKind, catalog, linkedServiceOverlays, myRequests, overrideLinkedService,
  myServiceBulletins, registerRelatedRecordKind, registerRequestSource, registerService, relatedRecordKind, saveBulletin, service,
} from '../../../server/areas/services';
import { search } from '../../../server/kernel/nav';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import overlayRoute from '../../../server/api/huvela/ui/services/linked/[key].put';
import serviceRoute from '../../../server/api/huvela/ui/services/catalog/[key].get';
import { type TestContext, createTestContext, describeAccessCases, expectAuditEvent, linkFor, testLegalEntities } from '../../support';

const NOW = Instant.parse('2026-11-16T13:00:00Z');
const day = (text: string) => LocalDate.parse(text);
const EVERYONE: PermissionCode[] = ['huvela.self.use', 'huvela.services.for_me'];
const HR: PermissionCode[] = [...EVERYONE, 'huvela.services.configure'];

const fake = (input: Partial<LinkedServiceDefinition> & Pick<LinkedServiceDefinition, 'key'>): LinkedServiceDefinition => ({
  owner: 'example',
  fulfilment: 'launch',
  labelKey: `huvela.example.${input.key.split('.')[1]}`,
  summaryKey: 'huvela.example.summary',
  category: 'other',
  route: `/huvela/me/${input.key.split('.')[1]}`,
  openers: ['self'],
  searchTerms: { 'pt-br': ['Estacionamento da sede', 'vaga', 'carro'], 'en': ['Head office parking', 'car'], 'es': ['Aparcamiento de la sede', 'coche'] },
  ...input,
});

let onlySecond: string | null = null;
const services = {
  parking: fake({ key: 'example.parking', permission: 'huvela.example.park' }),
  letter: fake({
    key: 'example.letter',
    fulfilment: 'instant',
    category: 'documents',
    stages: ['worker', 'former'],
    searchTerms: { 'pt-br': ['Declaração de vínculo', 'carta'], 'en': ['Employment letter', 'proof'], 'es': ['Carta de empleo', 'constancia'] },
  }),
  teamChange: fake({
    key: 'example.team_change',
    category: 'team',
    openers: ['manager'],
    searchTerms: { 'pt-br': ['Mudar minha equipe'], 'en': ['Change my team'], 'es': ['Cambiar mi equipo'] },
  }),
  conditional: fake({
    key: 'example.conditional',
    available: (_ctx, viewer) => viewer.relationshipIds.includes(onlySecond as never),
    searchTerms: { 'pt-br': ['Benefício da logística'], 'en': ['Logistics benefit'], 'es': ['Beneficio de logística'] },
  }),
};
const unregister: (() => void)[] = [];

beforeAll(() => {
  for (const def of Object.values(services)) unregister.push(registerService(def));
});
afterAll(() => {
  for (const undo of unregister) undo();
});

async function world() {
  const t = await createTestContext({ clock: manualClock(NOW) });
  const [first, second] = await testLegalEntities(t, 2);
  const add = (name: string, input: Partial<Parameters<TestContext['people']['addRelationship']>[0]> = {}) =>
    t.people.addRelationship({ name, legalEntityId: first!, start: day('2022-03-01'), ...input });
  const maria = add('Maria Souza');
  const people = {
    maria,
    joao: add('João Lima', { managerId: maria.relationshipId }),
    caio: add('Caio Lins', { legalEntityId: second! }),
    lia: add('Lia Saída', { end: day('2026-06-30') }),
    teo: add('Teo Novo', { start: day('2026-12-01') }),
  };
  onlySecond = people.caio.relationshipId;
  const linked = new Set<string>();
  const user = async (key: keyof typeof people, permissions: PermissionCode[] = [...EVERYONE, 'huvela.example.park']) => {
    const context = await t.asUser({ id: `user-${key}` }, { permissions });
    if (!linked.has(key)) await linkFor(t, context, people[key].personId);
    linked.add(key);
    return context;
  };
  const hr = await t.asUser({ id: 'user-hr' }, { permissions: HR });
  return { t, first: first!, second: second!, people, user, hr };
}

/** The keys of the fake area's Services in a catalogue. */
async function fakeKeys(context: TestContext, input: { relationshipId?: string } = {}) {
  const view = await catalog(context.ctx, input as never);
  return view.categories.flatMap(group => group.services.map(item => item.key)).filter(key => key.startsWith('example.')).sort();
}

describe('the catalogue', () => {
  it('lists a fake area’s Linked Service for its stage, openers, Permission and condition only', async () => {
    const w = await world();
    expect(await fakeKeys(await w.user('joao'))).toEqual(['example.letter', 'example.parking']);
    expect(await fakeKeys(await w.user('maria'))).toEqual(['example.letter', 'example.parking', 'example.team_change']);
    expect(await fakeKeys(await w.user('caio'))).toEqual(['example.conditional', 'example.letter', 'example.parking']);
    // Without the Permission the owner names, its Service is not there.
    expect(await fakeKeys(await w.user('joao', EVERYONE))).toEqual(['example.letter']);
    // A former worker keeps only what the owner opened to `former`; a pre-hire has no catalogue.
    expect(await fakeKeys(await w.user('lia'))).toEqual(['example.letter']);
    expect(await fakeKeys(await w.user('teo'))).toEqual([]);
    // Without the catalogue's capability, nothing.
    expect(await fakeKeys(await w.user('joao', ['huvela.self.use', 'huvela.example.park']))).toEqual([]);
  });

  it('says so for an actor linked to no Person, and refuses a relationship that is not the viewer’s', async () => {
    const w = await world();
    const stranger = await w.t.asUser({ id: 'user-stranger' }, { permissions: EVERYONE });
    expect(await catalog(stranger.ctx, {})).toEqual({ linked: false, featured: [], categories: [], bulletins: [] });
    const joao = await w.user('joao');
    await expect(catalog(joao.ctx, { relationshipId: w.people.caio.relationshipId })).rejects.toMatchObject({ code: 'not_found' });
    expect(await fakeKeys(joao, { relationshipId: w.people.joao.relationshipId })).toEqual(['example.letter', 'example.parking']);
  });

  it('includes the Linked Services of the built areas', async () => {
    const w = await world();
    const maria = await w.user('maria', [...EVERYONE, 'huvela.time_off.request', 'huvela.movements.request']);
    const keys = (await catalog(maria.ctx, {})).categories.flatMap(group => group.services.map(item => item.key));
    expect(keys).toEqual(expect.arrayContaining(['people.personal_data_change', 'time-off.request', 'documents.my_documents', 'people.movement_request']));
    const lia = await w.user('lia', [...EVERYONE, 'huvela.time_off.request']);
    const former = (await catalog(lia.ctx, {})).categories.flatMap(group => group.services.map(item => item.key)).filter(key => !key.startsWith('example.'));
    expect(former).toEqual(['documents.my_documents']);
  });

  it('gives one Service with where it starts, and not_found for one the viewer may not use', async () => {
    const w = await world();
    const joao = await w.user('joao');
    expect(await service(joao.ctx, { key: 'example.letter' })).toMatchObject({ key: 'example.letter', kind: 'linked', fulfilment: 'instant', href: '/huvela/me/letter', category: 'documents' });
    await expect(service(joao.ctx, { key: 'example.team_change' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(service(joao.ctx, { key: 'example.nothing' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('HR’s overlay', () => {
  it('publishes one dated bulletin per surface to its Audience only', async () => {
    const w = await world();
    const joao = await w.user('joao');
    const caio = await w.user('caio');
    const input = { surface: 'catalog' as const, kind: 'info' as const, from: day('2026-11-16'), until: day('2026-11-17'), texts: { en: 'The desk opens at noon.' }, audience: { groups: [[{ kind: 'legal_entity', values: [w.first] }]] } };
    await expectAuditEvent(w.t, { action: 'services.bulletin.saved' }, () => saveBulletin(w.hr.ctx, input));
    const first = { surface: 'catalog', kind: 'info', texts: input.texts };
    expect((await catalog(joao.ctx, {})).bulletins).toEqual([first]);
    expect((await catalog(caio.ctx, {})).bulletins).toEqual([]);
    expect(await myServiceBulletins(joao.ctx, {})).toEqual({ items: [first] });
    expect(await myServiceBulletins(caio.ctx, {})).toEqual({ items: [] });
    await expect(saveBulletin(joao.ctx, input)).rejects.toMatchObject({ code: 'no_permission' });
    await expect(saveBulletin(w.hr.ctx, { ...input, texts: { en: 'x'.repeat(201) } })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(saveBulletin(w.hr.ctx, input, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    await saveBulletin(w.hr.ctx, { ...input, from: day('2026-11-17') }, { expectedVersion: 1 });
    expect((await catalog(joao.ctx, {})).bulletins).toEqual([]);
  });
  it('hides, re-labels, moves, orders and features a Linked Service, with an audit event', async () => {
    const w = await world();
    const joao = await w.user('joao');
    const hidden = await expectAuditEvent(w.t, { action: 'services.linked_service.overridden', subject: { kind: 'services_linked_service' } },
      () => overrideLinkedService(w.hr.ctx, { key: 'example.parking', hidden: true }));
    expect(hidden).toMatchObject({ key: 'example.parking', hidden: true, version: 1 });
    expect(await fakeKeys(joao)).toEqual(['example.letter']);
    await expect(service(joao.ctx, { key: 'example.parking' })).rejects.toMatchObject({ code: 'not_found' });

    await overrideLinkedService(w.hr.ctx, { key: 'example.parking', hidden: false, labels: { 'pt-br': '  Vaga na garagem ' }, category: 'equipment', order: 2, featured: true }, { expectedVersion: 1 });
    await overrideLinkedService(w.hr.ctx, { key: 'example.letter', featured: true, order: 1 });
    const view = await catalog(joao.ctx, {});
    const parking = view.categories.find(group => group.category === 'equipment')?.services.find(item => item.key === 'example.parking');
    expect(parking).toMatchObject({ labels: { 'pt-br': 'Vaga na garagem' }, featured: true, labelKey: 'huvela.example.parking' });
    const featured = view.featured.map(item => item.key).filter(key => key.startsWith('example.'));
    expect(featured).toEqual(['example.letter', 'example.parking']);
    await expect(overrideLinkedService(w.hr.ctx, { key: 'example.parking' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('narrows the owner’s audience with an Audience and never widens it', async () => {
    const w = await world();
    await overrideLinkedService(w.hr.ctx, { key: 'example.parking', audience: { groups: [[{ kind: 'legal_entity', values: [w.first] }]] } });
    expect(await fakeKeys(await w.user('joao'))).toEqual(['example.letter', 'example.parking']);
    expect(await fakeKeys(await w.user('caio'))).toEqual(['example.conditional', 'example.letter']);
    // An Audience naming everyone does not open a manager's Service to a report, nor a worker's to a leaver.
    await overrideLinkedService(w.hr.ctx, { key: 'example.team_change', audience: { groups: [[]] } });
    expect(await fakeKeys(await w.user('joao'))).not.toContain('example.team_change');
    expect(await fakeKeys(await w.user('lia'))).toEqual(['example.letter']);
    const settings = await linkedServiceOverlays(w.hr.ctx, {});
    expect(settings.items.find(item => item.key === 'example.parking')).toMatchObject({ owner: 'example', route: '/huvela/me/parking', overlay: { hidden: false }, audience: { audienceId: expect.any(String) } });
  });

  it('refuses without the Permission, an unknown Service, a category or locale it does not know, and a long label', async () => {
    const w = await world();
    const joao = await w.user('joao');
    await expect(overrideLinkedService(joao.ctx, { key: 'example.parking', hidden: true })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(linkedServiceOverlays(joao.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(overrideLinkedService(w.hr.ctx, { key: 'example.nothing' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(overrideLinkedService(w.hr.ctx, { key: 'example.parking', category: 'canteen' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_category', issues: [{ path: ['category'] }] } });
    await expect(overrideLinkedService(w.hr.ctx, { key: 'example.parking', labels: { fr: 'Parking' } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_locale', issues: [{ path: ['labels', 'fr'] }] } });
    await expect(overrideLinkedService(w.hr.ctx, { key: 'example.parking', labels: { en: 'x'.repeat(121) } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'label_too_long' } });
    await expect(overrideLinkedService(w.hr.ctx, { key: 'example.parking', order: -1 }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'order_out_of_range' } });
  });

  it('refuses a malformed registration at boot', () => {
    expect(() => registerService(fake({ key: 'example.bad', route: 'https://example.com' }))).toThrow(/route/);
    expect(() => registerService(fake({ key: 'other.thing' }))).toThrow(/owner/);
    expect(() => registerService(fake({ key: 'example.early', stages: ['pre_hire' as never] }))).toThrow(/stages/);
    expect(() => registerService({ ...services.parking })).toThrow(/twice/);
  });
});

describe('search', () => {
  it('finds, through nav, only the Services the viewer may use, names before keywords', async () => {
    const w = await world();
    const joao = await w.user('joao');
    const found = await search(joao.ctx, { text: 'declaracao' });
    expect(found.groups.find(group => group.key === 'services.catalog')).toMatchObject({ state: 'found', hits: [{ title: 'Declaração de vínculo', href: '/huvela/me/letter', kind: 'service' }] });
    // Another viewer's Service is absent, not locked.
    const team = await search(joao.ctx, { text: 'mudar equipe' });
    expect(team.groups.find(group => group.key === 'services.catalog')).toBeUndefined();
    const maria = await w.user('maria');
    const theirs = await search(maria.ctx, { text: 'mudar equipe' });
    expect(theirs.groups.find(group => group.key === 'services.catalog')).toMatchObject({ hits: [{ href: '/huvela/me/team_change' }] });
    // HR's label is searchable and shown; a hidden Service is not found.
    await overrideLinkedService(w.hr.ctx, { key: 'example.letter', labels: { 'pt-br': 'Carta de emprego' } });
    const relabelled = await search(joao.ctx, { text: 'carta emprego' });
    expect(relabelled.groups.find(group => group.key === 'services.catalog')).toMatchObject({ hits: [{ title: 'Carta de emprego' }] });
    await overrideLinkedService(w.hr.ctx, { key: 'example.letter', hidden: true }, { expectedVersion: 1 });
    expect((await search(joao.ctx, { text: 'declaracao' })).groups.find(group => group.key === 'services.catalog')).toBeUndefined();
  });
});

describe('the Ask HR link and related record kinds', () => {
  it('leads to a named Service the viewer may use, otherwise to the catalogue, and to nothing without one', async () => {
    const w = await world();
    const joao = await w.user('joao');
    expect(await askHrLink(joao.ctx, { serviceKey: 'example.letter' })).toEqual({ title: { key: 'huvela.example.letter' }, href: '/huvela/me/letter' });
    expect(await askHrRecordLinkKind.resolve(joao.ctx, 'example.team_change')).toEqual({ title: { key: 'huvela.services.offer.ask_hr' }, href: '/huvela/me/services' });
    expect(await askHrLink((await w.user('teo')).ctx, {})).toBeNull();
  });

  it('keeps related record kinds by key', () => {
    const kind = { key: 'example.thing', owner: 'example', labelKey: 'huvela.example.thing', resolve: async () => null };
    const undo = registerRelatedRecordKind(kind);
    expect(relatedRecordKind('example.thing')).toBe(kind);
    expect(() => registerRelatedRecordKind({ ...kind })).toThrow(/twice/);
    undo();
    expect(relatedRecordKind('example.thing')).toBeNull();
  });
});

describe('My requests', () => {
  const at = (text: string) => Instant.parse(`2026-11-${text}Z`);
  const row = (id: string, updatedAt: string, extra: Partial<RequestSourceRow> = {}): RequestSourceRow => ({
    id, kind: 'absence_request', title: `Pedido ${id}`, state: 'in_progress', waitingForYou: false, restricted: false, to: `/huvela/me/time-off/${id}`, updatedAt: at(updatedAt), ...extra,
  });
  let failing = false;
  let malformed = false;
  const asked: { scope: string; until: string | null }[] = [];
  const first = {
    id: 'example.absences',
    labelKey: 'huvela.example.absences',
    listMine: (_ctx: unknown, request: { scope: string; until: string | null }) => {
      asked.push(request);
      return [
        row('a1', '10T10:00:00', { state: 'waiting_for_you', waitingForYou: true }),
        row('a2', '08T10:00:00'),
        row('a3', '01T10:00:00', { state: 'done' }),
      ].filter(item => request.until === null || item.updatedAt <= request.until);
    },
  };
  const second = {
    id: 'example.desk',
    labelKey: 'huvela.example.desk',
    listMine: async () => {
      if (failing) throw new Error('down');
      if (malformed) return [{ ...row('d9', '09T10:00:00'), restricted: undefined } as unknown as RequestSourceRow];
      return [
        row('d1', '09T10:00:00', { reference: '2026-000123', restricted: true, title: 'Conflito com colega', kind: 'service_request', to: '/huvela/me/requests/d1' }),
        row('d2', '07T10:00:00', { reference: '2026-000124', kind: 'service_request', to: '/huvela/me/requests/d2' }),
      ];
    },
  };
  const gated = { id: 'example.gated', labelKey: 'huvela.example.gated', permission: 'huvela.example.gated' as PermissionCode, listMine: () => [row('g1', '11T10:00:00')] };
  const undo: (() => void)[] = [];
  beforeAll(() => {
    undo.push(registerRequestSource(first), registerRequestSource(second), registerRequestSource(gated));
  });
  afterAll(() => {
    for (const item of undo) item();
  });

  it('merges two sources newest first, neutralises a restricted row and keeps the scope', async () => {
    const w = await world();
    const joao = await w.user('joao');
    const open = await myRequests(joao.ctx, {});
    const mine = open.items.filter(item => item.sourceId.startsWith('example.'));
    expect(mine.map(item => item.key)).toEqual(['example.absences:a1', 'example.desk:d1', 'example.absences:a2', 'example.desk:d2']);
    expect(mine[0]).toMatchObject({ state: 'waiting_for_you', waitingForYou: true, sourceLabelKey: 'huvela.example.absences', title: 'Pedido a1' });
    expect(mine[1]).toEqual(expect.objectContaining({
      restricted: true, kind: null, reference: '2026-000123', title: { key: 'huvela.services.offer.my_requests.confidential_reference', params: { reference: '2026-000123' } },
    }));
    expect(JSON.stringify(mine[1])).not.toContain('Conflito');
    expect(open).toMatchObject({ linked: true, scope: 'open', next: null, unavailable: [] });
    const closed = await myRequests(joao.ctx, { scope: 'closed' });
    expect(closed.items.map(item => item.key)).toContain('example.absences:a3');
    expect(closed.items.map(item => item.key)).not.toContain('example.absences:a1');
    // A source whose Permission the viewer lacks is not asked.
    expect(open.items.map(item => item.sourceId)).not.toContain('example.gated');
    const gatedViewer = await w.user('joao', [...EVERYONE, 'huvela.example.gated']);
    expect((await myRequests(gatedViewer.ctx, {})).items[0]?.key).toBe('example.gated:g1');
  });

  it('reports a source that fails or answers a row without saying whether it is restricted, and shows the rest', async () => {
    const w = await world();
    const joao = await w.user('joao');
    failing = true;
    const down = await myRequests(joao.ctx, {});
    failing = false;
    expect(down.unavailable).toEqual([{ sourceId: 'example.desk', labelKey: 'huvela.example.desk' }]);
    expect(down.items.map(item => item.key)).toContain('example.absences:a1');
    malformed = true;
    const bad = await myRequests(joao.ctx, {});
    malformed = false;
    expect(bad.unavailable.map(item => item.sourceId)).toEqual(['example.desk']);
    expect(bad.items.some(item => item.sourceId === 'example.desk')).toBe(false);
  });

  it('pages with a cursor, refuses a bad one, and has nothing for an actor linked to no Person', async () => {
    const w = await world();
    const joao = await w.user('joao');
    const extra = {
      id: 'example.many',
      labelKey: 'huvela.example.many',
      listMine: (_ctx: unknown, request: { until: string | null; limit: number }) => Array.from({ length: 25 }, (_, index) => row(`m${String(index).padStart(2, '0')}`, `${String(15 - Math.floor(index / 5)).padStart(2, '0')}T0${index % 5}:00:00`))
        .filter(item => request.until === null || item.updatedAt <= request.until)
        .slice(0, request.limit),
    };
    const remove = registerRequestSource(extra);
    try {
      const page = await myRequests(joao.ctx, {});
      expect(page.items).toHaveLength(20);
      expect(page.next).not.toBeNull();
      const rest = await myRequests(joao.ctx, { cursor: page.next });
      const all = [...page.items, ...rest.items].map(item => item.key);
      expect(new Set(all).size).toBe(all.length);
      expect(all.filter(key => key.startsWith('example.many:'))).toHaveLength(25);
      expect(rest.next).toBeNull();
      expect(asked.at(-1)?.until).not.toBeNull();
    }
    finally {
      remove();
    }
    await expect(myRequests(joao.ctx, { cursor: 'nope' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'bad_cursor' } });
    const stranger = await w.t.asUser({ id: 'user-stranger' }, { permissions: EVERYONE });
    expect(await myRequests(stranger.ctx, {})).toEqual({ linked: false, scope: 'open', items: [], next: null, unavailable: [] });
  });
});

describe('routes', () => {
  describeAccessCases({
    name: 'PUT /api/huvela/ui/services/linked/[key]',
    route: overlayRoute,
    arrange: async () => ({ method: 'PUT', params: { key: 'example.nothing' }, body: { hidden: true } }),
    anotherOrganization: (response) => {
      expect(response.status).toBe(404);
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/services/catalog/[key]',
    route: serviceRoute,
    arrange: async () => ({ params: { key: 'example.letter' } }),
  });

  it('answers a version conflict on the overlay with 409', async () => {
    const w = await world();
    await overrideLinkedService(w.hr.ctx, { key: 'example.parking', hidden: true });
    const response = await w.hr.request(overlayRoute, { method: 'PUT', params: { key: 'example.parking' }, body: { hidden: false }, headers: { 'if-match': '"7"' } });
    expect(response).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
  });
});
