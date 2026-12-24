/**
 * The `spaces` group of the intranet through its entry point: the Company Space; Rule-bound Spaces
 * whose membership is an Audience read at read time (a transfer out stops seeing them) and whose
 * owner is the Unit Head of the bound unit, announcing in the unit's name with
 * `huvela.intranet.post` and passing review when important; the access cases of the visibility rule
 * as data, for every kind of reader; `pre_hire` limited to the Welcome Space.
 */
import { describe, expect, it } from 'vitest';
import {
  announcementDraft, feed, publication, publish, saveAnnouncement, saveIssuer, saveSpace, space, spaces, submitForReview,
} from '../../../server/areas/intranet';
import { saveUnit } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, manualClock } from '../../../server/kernel/time';
import feedRoute from '../../../server/api/huvela/ui/intranet/feed.get';
import spacesRoute from '../../../server/api/huvela/ui/intranet/spaces/index.get';
import { describeAccessCases, expectAuditEvent, linkFor } from '../../support';
import { MANAUS, SAO_PAULO, announcement, day, world } from './world';

registerDefaults('org', orgDefaults);

const MONDAY = Instant.parse('2026-11-16T13:00:00Z');

async function plant() {
  const clock = manualClock(MONDAY);
  const w = await world({ clock });
  await ensureDefaults(w.t.ctx);
  const entity = await saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Taruvel Indústria' });
  const manaus = await saveSpace(w.comms.ctx, { name: 'Fábrica Manaus', audience: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] } });
  return { ...w, clock, entity, manaus };
}

describe('the Company Space and Rule-bound Spaces', () => {
  it('lists the Spaces a reader belongs to, the Company Space first', async () => {
    const w = await plant();
    const ana = await w.user('ana');
    expect((await spaces(ana.ctx, {})).items.map(item => [item.name, item.builtIn])).toEqual([['Company Space', true], ['Fábrica Manaus', false]]);
    const bia = await w.user('bia');
    expect((await spaces(bia.ctx, {})).items.map(item => item.name)).toEqual(['Company Space']);
    // The agency's external worker belongs to the plant's Space and not to the Company Space.
    const agency = await w.user('agency');
    expect((await spaces(agency.ctx, {})).items.map(item => item.name)).toEqual(['Fábrica Manaus']);
    await expect(space(bia.ctx, { id: w.manaus.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await spaces(w.comms.ctx, { view: 'all' })).items.map(item => item.kind)).toEqual(['company', 'welcome', 'rule_bound']);
    await expect(spaces(ana.ctx, { view: 'all' })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('creates and edits a Rule-bound Space under spaces_manage, keeping an unchanged Audience', async () => {
    const w = await plant();
    const ana = await w.user('ana');
    await expect(saveSpace(ana.ctx, { name: 'Outro', audience: { groups: [[]] } })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(saveSpace(w.comms.ctx, { name: 'Sem público' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'audience_required' } });
    const renamed = await expectAuditEvent(w.t, { action: 'intranet.space.changed', subject: { kind: 'intranet_space', id: w.manaus.id } },
      () => saveSpace(w.comms.ctx, { id: w.manaus.id, name: 'Planta Manaus', audience: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] } }, { expectedVersion: w.manaus.version }));
    expect(renamed.audienceVersion).toBe(w.manaus.audienceVersion);
    const moved = await saveSpace(w.comms.ctx, { id: w.manaus.id, name: 'Planta Manaus', audience: { groups: [[{ kind: 'establishment', values: [SAO_PAULO] }]] } }, { expectedVersion: renamed.version });
    expect(moved.audienceVersion).not.toBe(w.manaus.audienceVersion);
    await expect(saveSpace(w.comms.ctx, { id: w.manaus.id, name: 'Velha' }, { expectedVersion: renamed.version })).rejects.toMatchObject({ code: 'version_conflict' });
    const kept = await saveSpace(w.comms.ctx, { id: w.manaus.id, name: 'Velha' }, { expectedVersion: moved.version });
    expect(kept).toMatchObject({ name: 'Velha', audienceVersion: moved.audienceVersion });
  });

  it('reads membership at read time: a transfer out stops seeing the Space’s announcements', async () => {
    const w = await plant();
    const dora = w.t.people.addRelationship({ name: 'Dora Melo', legalEntityId: w.first, start: day('2023-01-01'), end: day('2026-11-20'), establishmentId: MANAUS });
    w.t.people.addRelationship({ personId: dora.personId, legalEntityId: w.first, start: day('2026-11-21'), establishmentId: SAO_PAULO });
    const doraUser = await w.t.asUser({ id: 'user-dora', name: 'Dora' }, { permissions: ['huvela.intranet.view'] });
    await linkFor(w.t, doraUser, dora.personId);
    const saved = await saveAnnouncement(w.comms.ctx, { spaceId: w.manaus.id, issuerId: w.entity.id, ...announcement({ title: 'Parada da linha 2' }) });
    await publish(w.comms.ctx, { id: saved.id });
    expect((await feed(doraUser.ctx, {})).items.map(item => item.title)).toEqual(['Parada da linha 2']);
    w.clock.set(Instant.parse('2026-11-23T13:00:00Z'));
    expect((await feed(doraUser.ctx, {})).items).toEqual([]);
    await expect(publication(doraUser.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('a Space owned by its Unit Head', () => {
  it('lets the Unit Head announce in the unit’s name, reviewed by a communicator when important', async () => {
    const w = await plant();
    const group = await saveUnit(w.t.ctx, { name: 'Grupo', parentId: null, typeCode: 'company', validFrom: day('2020-01-01') });
    const production = await saveUnit(w.t.ctx, { name: 'Produção', parentId: group.id, typeCode: 'department', validFrom: day('2020-01-01') });
    const head = w.t.people.addRelationship({ name: 'Paulo Chefe', legalEntityId: w.first, start: day('2021-01-01'), establishmentId: MANAUS, unitIds: [production.id] });
    const worker = w.t.people.addRelationship({ name: 'Ivo Operador', legalEntityId: w.first, start: day('2021-01-01'), establishmentId: MANAUS, unitIds: [production.id] });
    w.t.people.setUnitHead(production.id, head.relationshipId);
    const headUser = await w.t.asUser({ id: 'user-head', name: 'Paulo' }, { permissions: ['huvela.intranet.view', 'huvela.intranet.post'] });
    await linkFor(w.t, headUser, head.personId);
    const workerUser = await w.t.asUser({ id: 'user-worker', name: 'Ivo' }, { permissions: ['huvela.intranet.view', 'huvela.intranet.post'] });
    await linkFor(w.t, workerUser, worker.personId);

    const unitSpace = await saveSpace(w.comms.ctx, { name: 'Produção', boundUnitId: production.id });
    expect(unitSpace.owners).toMatchObject([{ personId: head.personId, name: 'Paulo Chefe' }]);
    expect((await space(headUser.ctx, { id: unitSpace.id })).canAnnounce).toBe(true);
    expect((await space(workerUser.ctx, { id: unitSpace.id })).canAnnounce).toBe(false);

    await expect(saveAnnouncement(workerUser.ctx, { spaceId: unitSpace.id, ...announcement() })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_space_owner' } });
    await expect(saveAnnouncement(headUser.ctx, { issuerId: w.entity.id, ...announcement() })).rejects.toMatchObject({ code: 'no_permission' });

    const saved = await saveAnnouncement(headUser.ctx, { spaceId: unitSpace.id, ...announcement({ title: 'Troca de turno', priority: 'important' }) });
    const draft = await announcementDraft(headUser.ctx, { id: saved.id });
    expect(draft).toMatchObject({ authority: 'owner', issuer: { kind: 'unit', name: 'Produção' }, reviewRequired: true });
    await submitForReview(headUser.ctx, { id: saved.id });
    const caseId = (await announcementDraft(headUser.ctx, { id: saved.id })).review!.caseId;
    await decideCase(w.reviewer.ctx, { caseId, outcome: 'approved' }, { expectedVersion: (await caseState(w.reviewer.ctx, { caseId }))!.version });
    await publish(headUser.ctx, { id: saved.id });
    expect(await publication(workerUser.ctx, { id: saved.id })).toMatchObject({ title: 'Troca de turno', issuer: { name: 'Produção' }, byline: { name: 'Paulo Chefe' } });
    const ana = await w.user('ana');
    await expect(publication(ana.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the access cases of the visibility rule, as data', () => {
  type Reader = 'ana' | 'bia' | 'caio' | 'agency' | 'leaver' | 'starter';
  const cases: readonly { readonly reader: Reader; readonly who: string; readonly company: boolean; readonly plantSpace: boolean }[] = [
    { reader: 'ana', who: 'an employee at the plant, of the first Legal Entity', company: true, plantSpace: true },
    { reader: 'bia', who: 'an employee at São Paulo, outside the plant Space', company: true, plantSpace: false },
    { reader: 'caio', who: 'an employee of the second Legal Entity, outside the Audience', company: false, plantSpace: false },
    { reader: 'agency', who: 'an external worker at the plant, outside the Company Space', company: false, plantSpace: true },
    { reader: 'leaver', who: 'a former worker', company: false, plantSpace: false },
    { reader: 'starter', who: 'a pre-hire, limited to the Welcome Space', company: false, plantSpace: false },
  ];

  it('serves `internal_content` by visibility, never by Grant', async () => {
    const w = await plant();
    const companyNotice = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ title: 'Aviso geral' }) });
    await publish(w.comms.ctx, { id: companyNotice.id });
    const plantNotice = await saveAnnouncement(w.comms.ctx, { spaceId: w.manaus.id, issuerId: w.entity.id, ...announcement({ title: 'Aviso da planta' }), audience: null });
    await publish(w.comms.ctx, { id: plantNotice.id });
    for (const item of cases) {
      const reader = await w.user(item.reader);
      const titles = (await feed(reader.ctx, {})).items.map(card => card.title).sort();
      const expected = [...(item.company ? ['Aviso geral'] : []), ...(item.plantSpace ? ['Aviso da planta'] : [])].sort();
      expect(titles, item.who).toEqual(expected);
      const response = await reader.request(feedRoute, { query: { tab: 'official' } });
      expect(response.status, item.who).toBe(200);
    }
  });
});

describe('the routes', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/intranet/spaces',
    route: spacesRoute,
    arrange: async () => ({ query: {} }),
    anotherOrganization: response => expect(response.body).toEqual({ items: [] }),
  });
});
