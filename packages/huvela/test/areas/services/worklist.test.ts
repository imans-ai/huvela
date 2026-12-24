/**
 * Routing, the worklist, claim and assignment, the requester panel and Reply Templates of the
 * `services` area through its entry point: routing by Establishment and Legal Entity, routing gaps
 * at configuration and at submission (metadata only, for Desk Leads), claim and assignment under
 * the two keys and the conflict rule, the panel that shows nothing beyond the agent's Grant, typed
 * errors and audit events.
 */
import type { PermissionCode } from '@imans/app-kit';
import { describe, expect, it } from 'vitest';
import {
  type ServiceTerms, askRequester, assign, claim, deskRequest, hold, publishService, reply, replyTemplates, replyTemplatesFor, requesterPanel, routingGaps,
  saveDesk, saveReplyTemplate, saveServiceDraft, serviceRouting, servicesTeamSource, setContactPreference, setRouting, setServiceSettings, submit, teamStatus, worklist,
} from '../../../server/areas/services';
import { servicesDesk, servicesRequestEvent } from '../../../server/areas/services/schema';
import type { DataClass } from '../../../server/kernel/access';
import type { Id } from '../../../server/kernel/ids';
import { createEstablishment, getLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import panelRoute from '../../../server/api/huvela/ui/services/desk/requests/[id]/panel.get';
import teamRoute from '../../../server/api/huvela/ui/services/team.get';
import {
  type TestContext, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities,
} from '../../support';

const NOW = Instant.parse('2026-11-16T13:00:00Z');
const day = (text: string) => LocalDate.parse(text);
const PERSON: PermissionCode[] = ['huvela.self.use', 'huvela.services.for_me'];
const AGENT: PermissionCode[] = [...PERSON, 'huvela.services.handle', 'huvela.payroll_financial.read'];
const CONFIGURE: PermissionCode[] = ['huvela.services.configure'];
const BOTH: readonly DataClass[] = ['employment', 'payroll_financial'];

const text = (pt: string) => ({ 'pt-br': pt, 'en': pt, 'es': pt });
const FORM = [{ id: 'details', type: 'text', text: text('O que aconteceu?') }];
const ANSWERS = { details: 'Preciso de uma declaração de vínculo.' };

async function world() {
  const t = await createTestContext({ clock: manualClock(NOW) });
  const [first, second] = await testLegalEntities(t, 2);
  const entity = await getLegalEntity(t.ctx, { id: first! });
  const plant = await createEstablishment(t.ctx, { legalEntityId: first!, registrationNumber: entity.taxId, openedOn: day('2020-01-01'), name: 'Fábrica', subdivision: 'Lisboa' });
  const add = (name: string, input: Partial<Parameters<TestContext['people']['addRelationship']>[0]> = {}) =>
    t.people.addRelationship({ name, legalEntityId: first!, start: day('2022-03-01'), ...input });
  const supervisor = add('Rui Supervisor');
  const people = {
    supervisor,
    joao: add('João Lima', { managerId: supervisor.relationshipId, establishmentId: plant.id }),
    maria: add('Maria Souza'),
    caio: add('Caio Lins', { legalEntityId: second! }),
    ana: add('Ana Agente'),
    bia: add('Bia Agente'),
    leo: add('Leo Sem Login'),
  };
  const users = new Map<string, TestContext>();
  const user = async (key: keyof typeof people, permissions: PermissionCode[] = PERSON) => {
    const id = `user-${key}-${permissions.length}`;
    const found = users.get(id);
    if (found) return found;
    const context = await t.asUser({ id }, { permissions });
    await linkFor(t, context, people[key].personId);
    users.set(id, context);
    return context;
  };
  const hr = await t.asUser({ id: 'user-configure' }, { permissions: CONFIGURE });
  const ana = await user('ana', AGENT);
  const grant = await grantFor(t, ana, { capabilities: ['huvela.services.handle'], dataClasses: [...BOTH], legalEntityIds: [first!] });
  const profile = grant.profile.key;
  // Ana answers the HR Desk (the fallback) and the plant's; she leads the Lisbon Desk, which nobody covers yet.
  await saveDesk(hr.ctx, { key: 'hr', name: 'Central de RH', profiles: [profile], fallback: true });
  await saveDesk(hr.ctx, { key: 'plant', name: 'RH da fábrica', profiles: [profile] });
  await saveDesk(hr.ctx, { key: 'lisbon', name: 'RH Lisboa', profiles: [profile], leads: [people.ana.personId] });
  await saveDesk(hr.ctx, { key: 'relations', name: 'Relações', profiles: [profile], members: [people.ana.personId] });
  return { t, first: first!, second: second!, plant: plant.id, people, user, hr, ana, profile };
}

type World = Awaited<ReturnType<typeof world>>;

async function service(w: World, code: string, terms: Partial<ServiceTerms> & Record<string, unknown> = {}, desk = 'hr') {
  const key = `services.${code}`;
  await saveServiceDraft(w.hr.ctx, { key, terms: { form: FORM, ...terms } });
  await setServiceSettings(w.hr.ctx, { key, labels: { 'pt-br': `Serviço ${code}` }, deskKey: desk, category: 'other' }, { expectedVersion: 1 });
  await publishService(w.hr.ctx, { key }, { expectedVersion: 2 });
  return key;
}

/** A routed Service: the plant's people to the plant Desk, the second Legal Entity to Lisbon, everyone else to HR. */
async function routed(w: World, code = 'question') {
  const key = await service(w, code);
  await setRouting(w.hr.ctx, {
    serviceKey: key,
    rules: [{ when: { establishmentId: w.plant }, desk: 'plant' }, { when: { legalEntityId: w.second }, desk: 'lisbon' }],
  });
  return key;
}

/** A Desk Agent with their own profile on the given Desks, over the given Legal Entities. */
async function agent(w: World, key: 'bia' | 'supervisor', desks: readonly string[], legalEntityIds: readonly Id[] | null = null, classes: readonly DataClass[] = BOTH) {
  const context = await w.user(key, AGENT);
  const grant = await grantFor(w.t, context, { capabilities: ['huvela.services.handle'], dataClasses: classes, legalEntityIds });
  for (const deskKey of desks) {
    const current = (await w.t.db.select().from(servicesDesk)).find(row => row.organizationId === w.t.organization.id && row.key === deskKey)!;
    await saveDesk(w.hr.ctx, {
      key: deskKey,
      name: current.name,
      profiles: [...current.profileKeys, grant.profile.key],
      members: current.memberPersonIds === null ? null : [...current.memberPersonIds, w.people[key].personId],
      leads: current.leadPersonIds,
      fallback: current.fallback,
    }, { expectedVersion: current.version });
  }
  return context;
}

const deskOf = async (w: World, id: string) => (await deskRequest(w.ana.ctx, { id })).desk.key;

it('keeps the requester’s contact preference behind the Desk keys and versions changes', async () => {
  const w = await world();
  const key = await service(w, 'contact');
  const worker = await w.user('joao');
  const { id } = await submit(worker.ctx, { serviceKey: key, answers: ANSWERS });
  await expectAuditEvent(w.t, { action: 'services.contact_preference.saved' }, () => setContactPreference(worker.ctx, { method: 'phone', note: 'Depois das 14 horas' }));
  expect((await requesterPanel(w.ana.ctx, { requestId: id })).contactPreference).toEqual({ method: 'phone', note: 'Depois das 14 horas', version: 1 });
  await expect(setContactPreference(w.ana.ctx, { requestId: id, method: 'via_supervisor' }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  await expect(setContactPreference(worker.ctx, { requestId: id, method: 'phone' })).rejects.toMatchObject({ code: 'not_found' });
  await expect(setContactPreference(worker.ctx, { method: 'email' as never })).rejects.toMatchObject({ code: 'invalid_input' });
  expect(await setContactPreference(w.ana.ctx, { requestId: id, method: 'via_supervisor' }, { expectedVersion: 1 })).toEqual({ method: 'via_supervisor', note: null, version: 2 });
});

it('shows only status of eligible requests from current direct reports', async () => {
  const w = await world();
  const allowed = await service(w, 'visible', { managerSees: 'status' });
  const hidden = await service(w, 'hidden');
  const restricted = await service(w, 'private', { restricted: true }, 'relations');
  const worker = await w.user('joao');
  const manager = await w.user('supervisor', [...PERSON, 'huvela.team.use']);
  const other = await w.user('maria', [...PERSON, 'huvela.team.use']);
  await submit(worker.ctx, { serviceKey: hidden, answers: ANSWERS });
  await submit(worker.ctx, { serviceKey: restricted, answers: ANSWERS });
  await submit(other.ctx, { serviceKey: allowed, answers: ANSWERS });
  expect((await teamStatus(manager.ctx, {})).requests).toEqual([]);
  expect(await servicesTeamSource.count(manager.ctx, { relationshipIds: [w.people.joao.relationshipId] })).toBeNull();
  await submit(worker.ctx, { serviceKey: allowed, answers: ANSWERS });
  expect((await teamStatus(manager.ctx, {})).requests).toEqual([{ relationshipId: w.people.joao.relationshipId, name: 'João Lima', state: 'received' }]);
  expect(await servicesTeamSource.count(manager.ctx, { relationshipIds: [w.people.joao.relationshipId, w.people.maria.relationshipId] })).toMatchObject({ count: 1 });
  expect(await manager.request(teamRoute, { method: 'GET' })).toMatchObject({ status: 200, body: { requests: [{ name: 'João Lima', state: 'received' }] } });
  expect(await worker.request(teamRoute, { method: 'GET' })).toMatchObject({ status: 403 });
  expect((await teamStatus(manager.ctx, { relationshipId: w.people.maria.relationshipId })).requests).toEqual([]);
  expect((await teamStatus(other.ctx, {})).requests).toEqual([]);
  await expect(teamStatus(worker.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
});

it('uses a supervisor preference only for a pending non-restricted delivery, without request content', async () => {
  const w = await world();
  const manager = await w.user('supervisor', [...PERSON, 'huvela.team.use']);
  const target = { onBehalfOfRelationshipId: w.people.joao.relationshipId, channel: 'counter' as const, answers: ANSWERS };
  const privateKey = await service(w, 'private_contact', { restricted: true, openers: ['self', 'agent_on_behalf'] }, 'relations');
  const privateRequest = await submit(w.ana.ctx, { ...target, serviceKey: privateKey });
  await setContactPreference(w.ana.ctx, { requestId: privateRequest.id, method: 'via_supervisor', note: 'Quando estiver no turno da manhã' });
  await reply(w.ana.ctx, { id: privateRequest.id, lens: 'desk', body: 'Estamos à disposição para conversar.' });
  expect((await teamStatus(manager.ctx, {})).contacts).toEqual([]);
  const publicKey = await service(w, 'ordinary_contact', { openers: ['self', 'agent_on_behalf'] });
  const publicRequest = await submit(w.ana.ctx, { ...target, serviceKey: publicKey });
  await reply(w.ana.ctx, { id: publicRequest.id, lens: 'desk', body: 'O atendimento será no balcão.' });
  expect((await teamStatus(manager.ctx, {})).contacts).toEqual([{ personId: w.people.joao.personId, name: 'João Lima' }]);
  expect((await teamStatus(manager.ctx, {})).requests).toEqual([]);
});

describe('routing', () => {
  it('routes by Establishment, then by Legal Entity, else to the default Desk, and flags a request nobody can read', async () => {
    const w = await world();
    const key = await expectAuditEvent(w.t, { action: 'services.routing.saved' }, () => routed(w));
    const joao = await submit((await w.user('joao')).ctx, { serviceKey: key, answers: ANSWERS });
    const maria = await submit((await w.user('maria')).ctx, { serviceKey: key, answers: ANSWERS });
    const caio = await submit((await w.user('caio')).ctx, { serviceKey: key, answers: ANSWERS });
    expect(await deskOf(w, joao.id)).toBe('plant');
    expect(await deskOf(w, maria.id)).toBe('hr');
    // Nobody on the Lisbon Desk covers the second Legal Entity: a routing gap, never widened to HR.
    await expect(deskRequest(w.ana.ctx, { id: caio.id })).rejects.toMatchObject({ code: 'not_found' });
    const events = (await w.t.db.select().from(servicesRequestEvent)).filter(row => row.kind === 'submitted');
    expect(events.find(row => row.requestId === joao.id)!.detail).toMatchObject({ rule: 0, uncovered: false });
    expect(events.find(row => row.requestId === caio.id)!.detail).toMatchObject({ rule: 1, uncovered: true });
    const listed = (await serviceRouting(w.hr.ctx, {})).items.find(item => item.serviceKey === key)!;
    expect(listed).toMatchObject({ defaultDesk: 'hr', version: 1, rules: [{ desk: 'plant' }, { desk: 'lisbon' }] });
  });

  it('refuses typed: an unknown Desk or Establishment, a restricted Service to a Desk without a member list, a stale version, no Permission', async () => {
    const w = await world();
    const key = await routed(w);
    const confidential = await service(w, 'confidential', { restricted: true }, 'relations');
    const rule = (error: { code: string; details?: { rule?: string } }) => ({ code: error.code, rule: error.details?.rule });
    await expect(setRouting(w.hr.ctx, { serviceKey: key, rules: [{ when: { country: 'PT' }, desk: 'nowhere' }] }, { expectedVersion: 1 }).catch(rule))
      .resolves.toEqual({ code: 'invalid_input', rule: 'unknown_desk' });
    await expect(setRouting(w.hr.ctx, { serviceKey: key, rules: [{ when: { establishmentId: w.people.maria.personId }, desk: 'hr' }] }, { expectedVersion: 1 }).catch(rule))
      .resolves.toEqual({ code: 'invalid_input', rule: 'unknown_establishment' });
    await expect(setRouting(w.hr.ctx, { serviceKey: key, rules: [{ when: {}, desk: 'hr' }] }, { expectedVersion: 1 }).catch(rule))
      .resolves.toEqual({ code: 'invalid_input', rule: 'routing_condition_required' });
    await expect(setRouting(w.hr.ctx, { serviceKey: confidential, rules: [{ when: { country: 'PT' }, desk: 'hr' }] }).catch(rule))
      .resolves.toEqual({ code: 'domain_rule_violated', rule: 'restricted_needs_member_list' });
    await expect(setRouting(w.hr.ctx, { serviceKey: key, rules: [] }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(setRouting(w.ana.ctx, { serviceKey: key, rules: [] })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(setRouting(w.hr.ctx, { serviceKey: 'services.nothing', rules: [] })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('routing gaps', () => {
  it('lists, at configuration time, each rule whose Desk has no agent for the people it receives, until someone covers them', async () => {
    const w = await world();
    const key = await routed(w);
    expect((await routingGaps(w.hr.ctx, {})).items).toEqual([
      expect.objectContaining({ serviceKey: key, rule: 2, desk: { key: 'lisbon', name: 'RH Lisboa' }, legalEntity: expect.objectContaining({ id: w.second }) }),
    ]);
    await agent(w, 'bia', ['lisbon'], [w.second]);
    expect((await routingGaps(w.hr.ctx, {})).items).toEqual([]);
    await expect(routingGaps(w.ana.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('shows a request nobody could read to its Desk’s leads and the fallback Desk’s leads, as metadata only, and lets a lead assign it once someone covers it', async () => {
    const w = await world();
    const key = await routed(w);
    const rui = await w.user('supervisor', AGENT);
    await saveDesk(w.hr.ctx, { key: 'hr', name: 'Central de RH', profiles: [w.profile], leads: [w.people.supervisor.personId], fallback: true }, { expectedVersion: 1 });
    const caio = await submit((await w.user('caio')).ctx, { serviceKey: key, answers: ANSWERS });

    for (const lead of [w.ana, rui]) {
      const gaps = await worklist(lead.ctx, { view: 'routing_gaps' });
      expect(gaps.lead).toBe(true);
      expect(gaps.items).toEqual([expect.objectContaining({ id: caio.id, protocol: caio.protocol, readable: false, requesterName: null, uncovered: true, desk: { key: 'lisbon', name: 'RH Lisboa' } })]);
      expect(JSON.stringify(gaps.items)).not.toContain('Caio');
    }
    const bia = await w.user('bia', AGENT);
    expect(await worklist(bia.ctx, { view: 'routing_gaps' })).toMatchObject({ lead: false, items: [] });

    // Nobody could read it yet; once Bia covers the second Legal Entity on that Desk, its lead gives it to her.
    await expect(assign(w.ana.ctx, { id: caio.id, personId: w.people.bia.personId }, { expectedVersion: 1 })).rejects.toMatchObject({ details: { rule: 'assignee_cannot_read' } });
    await agent(w, 'bia', ['lisbon'], [w.second]);
    // The fallback Desk's lead sees the gap but does not lead the Lisbon Desk.
    await expect(assign(rui.ctx, { id: caio.id, personId: w.people.bia.personId }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'not_found' });
    await expectAuditEvent(w.t, { action: 'services.request.assigned' }, () => assign(w.ana.ctx, { id: caio.id, personId: w.people.bia.personId }, { expectedVersion: 1 }));
    expect((await worklist(w.ana.ctx, { view: 'routing_gaps' })).items).toEqual([]);
    expect((await worklist(bia.ctx, { view: 'mine' })).items).toEqual([expect.objectContaining({ id: caio.id, readable: true, requesterName: 'Caio Lins', uncovered: false })]);
  });
});

describe('claim and assign', () => {
  it('lets an agent with both keys claim an unassigned request, once, with its version', async () => {
    const w = await world();
    const key = await service(w, 'talk');
    const opened = await submit((await w.user('maria')).ctx, { serviceKey: key, answers: ANSWERS });
    await expectAuditEvent(w.t, { action: 'services.request.claimed' }, () => claim(w.ana.ctx, { id: opened.id }, { expectedVersion: 1 }));
    const detail = await deskRequest(w.ana.ctx, { id: opened.id });
    expect(detail).toMatchObject({ assignee: { name: 'Ana Agente' }, canClaim: false, version: 2 });
    expect(detail.events.map(event => event.kind)).toContain('assigned');
    await expect(claim(w.ana.ctx, { id: opened.id }, { expectedVersion: 2 })).rejects.toMatchObject({ details: { rule: 'already_yours' } });
    // Another agent who reads it cannot take it from Ana: that is a lead's assignment.
    const bia = await agent(w, 'bia', ['hr']);
    await expect(claim(bia.ctx, { id: opened.id }, { expectedVersion: 2 })).rejects.toMatchObject({ details: { rule: 'already_assigned' } });
    // Without the Desk's key the request does not exist for them.
    const outsider = await w.user('leo', AGENT);
    await grantFor(w.t, outsider, { capabilities: ['huvela.services.handle'], dataClasses: [...BOTH] });
    await expect(claim(outsider.ctx, { id: opened.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(claim((await w.user('maria')).ctx, { id: opened.id })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('lets a Desk Lead give a request only to an agent who could read it: never to a conflicted one', async () => {
    const w = await world();
    const key = await service(w, 'talk', {}, 'lisbon');
    const opened = await submit((await w.user('joao')).ctx, { serviceKey: key, answers: ANSWERS });
    const bia = await agent(w, 'bia', ['lisbon']);
    // Rui manages João: a conflict, whatever his Grant.
    await agent(w, 'supervisor', ['lisbon']);
    await expect(assign(bia.ctx, { id: opened.id, personId: w.people.bia.personId })).rejects.toMatchObject({ details: { rule: 'lead_only' } });
    await expect(assign(w.ana.ctx, { id: opened.id, personId: w.people.supervisor.personId })).rejects.toMatchObject({ details: { rule: 'assignee_cannot_read' } });
    await expect(assign(w.ana.ctx, { id: opened.id, personId: w.people.joao.personId })).rejects.toMatchObject({ details: { rule: 'assignee_cannot_read' } });
    const lead = await deskRequest(w.ana.ctx, { id: opened.id });
    expect(lead.canAssign).toBe(true);
    expect(lead.assignees.map(item => item.name).sort()).toEqual(['Ana Agente', 'Bia Agente']);
    await assign(w.ana.ctx, { id: opened.id, personId: w.people.bia.personId }, { expectedVersion: 1 });
    expect((await deskRequest(bia.ctx, { id: opened.id })).assignee).toMatchObject({ personId: w.people.bia.personId });
    await expect(assign(w.ana.ctx, { id: opened.id, personId: w.people.bia.personId }, { expectedVersion: 2 })).rejects.toMatchObject({ details: { rule: 'no_change' } });
    await assign(w.ana.ctx, { id: opened.id, personId: null }, { expectedVersion: 2 });
    expect((await deskRequest(bia.ctx, { id: opened.id })).assignee).toBeNull();
  });
});

describe('the worklist', () => {
  it('has its views and filters, and lists only what the viewer reads as an agent', async () => {
    const w = await world();
    const talk = await service(w, 'talk', { openers: ['self', 'agent_on_behalf'] });
    const pay = await service(w, 'pay', { dataClass: 'payroll_financial' }, 'plant');
    const confidential = await service(w, 'confidential', { restricted: true }, 'relations');
    const maria = await submit((await w.user('maria')).ctx, { serviceKey: talk, answers: ANSWERS });
    const joao = await submit((await w.user('joao')).ctx, { serviceKey: pay, answers: ANSWERS });
    const leo = await submit(w.ana.ctx, { serviceKey: talk, answers: ANSWERS, onBehalfOfRelationshipId: w.people.leo.relationshipId, channel: 'counter' });
    const secret = await submit((await w.user('maria')).ctx, { serviceKey: confidential, answers: ANSWERS });
    await claim(w.ana.ctx, { id: maria.id });
    await askRequester(w.ana.ctx, { id: maria.id, body: 'Para qual empresa é a declaração?' });
    await hold(w.ana.ctx, { id: joao.id, reason: 'third_party' });
    await reply(w.ana.ctx, { id: leo.id, lens: 'desk', body: 'Seu pedido foi registrado.' });

    const ids = async (input: Parameters<typeof worklist>[1], viewer = w.ana) => (await worklist(viewer.ctx, input)).items.map(item => item.id).sort();
    expect(await ids({ view: 'all' })).toEqual([maria.id, joao.id, leo.id, secret.id].sort());
    expect(await ids({ view: 'mine' })).toEqual([maria.id]);
    expect(await ids({ view: 'unassigned' })).toEqual([joao.id, leo.id, secret.id].sort());
    expect(await ids({ view: 'waiting' })).toEqual([maria.id]);
    expect(await ids({ view: 'on_hold' })).toEqual([joao.id]);
    expect(await ids({ view: 'to_tell' })).toEqual([leo.id]);
    expect(await ids({ view: 'all', desk: ['plant'] })).toEqual([joao.id]);
    expect(await ids({ view: 'all', service: [talk] })).toEqual([maria.id, leo.id].sort());
    expect(await ids({ view: 'all', origin: ['counter'] })).toEqual([leo.id]);
    expect(await ids({ view: 'all', state: ['on_hold'] })).toEqual([joao.id]);
    expect(await ids({ view: 'all', assignee: w.people.ana.personId })).toEqual([maria.id]);
    expect(await ids({ view: 'all', assignee: 'none', legalEntity: [w.second] })).toEqual([]);
    expect(await ids({ view: 'all', q: joao.protocol })).toEqual([joao.id]);
    expect(await ids({ view: 'all', q: 'leo sem' })).toEqual([leo.id]);

    const page = await worklist(w.ana.ctx, { view: 'all', pageSize: 2 });
    expect(page).toMatchObject({ total: 4, page: 1, pageSize: 2, lead: true });
    expect(page.items).toHaveLength(2);
    expect(page.options.desks.map(desk => desk.key)).toEqual(['hr', 'lisbon', 'plant', 'relations']);
    expect(page.options.assignees).toEqual([{ personId: w.people.ana.personId, name: 'Ana Agente' }]);

    // An agent of the HR Desk only, off the restricted Desk's list: the restricted request is absent, not redacted.
    const bia = await agent(w, 'bia', ['hr']);
    expect(await ids({ view: 'all' }, bia)).toEqual([maria.id, leo.id].sort());
    expect((await worklist(bia.ctx, { view: 'all' })).options.desks.map(desk => desk.key)).not.toContain('relations');
    await expect(worklist((await w.user('maria')).ctx, { view: 'all' })).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('the requester panel', () => {
  it('shows the person’s employment only under the agent’s Grant, and their other requests the agent could open', async () => {
    const w = await world();
    const talk = await service(w, 'talk');
    const pay = await service(w, 'pay', { dataClass: 'payroll_financial' });
    const confidential = await service(w, 'confidential', { restricted: true }, 'relations');
    const joao = await w.user('joao');
    const first = await submit(joao.ctx, { serviceKey: talk, answers: ANSWERS });
    const second = await submit(joao.ctx, { serviceKey: pay, answers: ANSWERS });
    const secret = await submit(joao.ctx, { serviceKey: confidential, answers: ANSWERS });
    const panel = await requesterPanel(w.ana.ctx, { requestId: first.id });
    expect(panel).toMatchObject({
      name: 'João Lima',
      employment: { establishmentName: 'Fábrica', managerName: 'Rui Supervisor', away: false },
      sources: [],
    });
    // The restricted request is on another Desk: never shown beside this one.
    expect(panel.requests.map(item => item.id)).toEqual([second.id]);
    expect(panel.requests.map(item => item.id)).not.toContain(secret.id);
    expect((await requesterPanel(w.ana.ctx, { requestId: secret.id })).requests.map(item => item.id).sort()).toEqual([first.id, second.id].sort());

    // An agent whose Grant carries the pay class but not `employment` reads the pay request and nothing more about João.
    const bia = await agent(w, 'bia', ['hr'], null, ['payroll_financial']);
    const narrow = await requesterPanel(bia.ctx, { requestId: second.id });
    expect(narrow).toMatchObject({ name: 'João Lima', employment: null, requests: [] });
    expect(JSON.stringify(narrow)).not.toContain('Fábrica');
    await expect(requesterPanel(bia.ctx, { requestId: first.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(requesterPanel(joao.ctx, { requestId: first.id })).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('Reply Templates', () => {
  it('belong to the Desk’s agents and leads, fill four fields, and change no state', async () => {
    const w = await world();
    const talk = await service(w, 'talk');
    const opened = await submit((await w.user('maria')).ctx, { serviceKey: talk, answers: ANSWERS });
    const body = 'Olá, {person_name}. Recebemos o pedido {protocol} ({service}). {agent_name}, Central de RH';
    await expectAuditEvent(w.t, { action: 'services.reply_template.saved' }, () => saveReplyTemplate(w.ana.ctx, { deskKey: 'hr', key: 'received', locale: 'pt-br', title: 'Pedido recebido', body }));
    await saveReplyTemplate(w.ana.ctx, { deskKey: 'hr', key: 'old', locale: 'pt-br', title: 'Antigo', body: 'Texto antigo', retired: true });
    await saveReplyTemplate(w.ana.ctx, { deskKey: 'hr', key: 'received', locale: 'en', title: 'Received', body: 'Hello {person_name}.' });
    const filled = await replyTemplatesFor(w.ana.ctx, { requestId: opened.id });
    expect(filled.items).toEqual([
      { key: 'received', locale: 'pt-br', title: 'Pedido recebido', text: `Olá, Maria Souza. Recebemos o pedido ${opened.protocol} (Serviço talk). Ana Agente, Central de RH` },
      { key: 'received', locale: 'en', title: 'Received', text: 'Hello Maria Souza.' },
    ]);
    expect((await deskRequest(w.ana.ctx, { id: opened.id })).version).toBe(1);
    const managed = await replyTemplates(w.ana.ctx, { deskKey: 'hr' });
    expect(managed.items.map(item => `${item.key}:${item.locale}:${item.retired}`)).toEqual(['received:en:false', 'received:pt-br:false', 'old:pt-br:true']);
    expect(managed.desks.map(desk => desk.key)).toEqual(['hr', 'lisbon', 'plant', 'relations']);

    await expect(saveReplyTemplate(w.ana.ctx, { deskKey: 'hr', key: 'pay', locale: 'pt-br', title: 'Salário', body: 'Seu salário é {salary}' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_template_field' } });
    await expect(saveReplyTemplate(w.ana.ctx, { deskKey: 'hr', key: 'received', locale: 'pt-br', title: 'X', body: 'Y' }, { expectedVersion: 5 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    // Someone who does not answer the Desk: as if it did not exist.
    const outsider = await w.user('leo', AGENT);
    await expect(saveReplyTemplate(outsider.ctx, { deskKey: 'hr', key: 'mine', locale: 'pt-br', title: 'X', body: 'Y' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(replyTemplatesFor(outsider.ctx, { requestId: opened.id })).rejects.toMatchObject({ code: 'not_found' });
  });
});

/** A request about a person in a matrix Organization, taken by the arranging user (every Permission, a Grant over everyone). */
async function openServiceForTest(t: TestContext, relationshipId: Id) {
  await saveDesk(t.ctx, { key: 'hr', name: 'Central de RH', profiles: ['hr_generalist'] });
  await saveServiceDraft(t.ctx, { key: 'services.matrix', terms: { form: FORM, openers: ['agent_on_behalf'] } });
  await setServiceSettings(t.ctx, { key: 'services.matrix', labels: { 'pt-br': 'Matriz' }, deskKey: 'hr' });
  await publishService(t.ctx, { key: 'services.matrix' });
  return submit(t.ctx, { serviceKey: 'services.matrix', answers: ANSWERS, onBehalfOfRelationshipId: relationshipId, channel: 'paper' });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/services/desk/requests/[id]/panel',
  route: panelRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const person = t.people.addRelationship({ name: 'Matriz Pessoa', legalEntityId: legalEntityId!, start: day('2024-01-02') });
    const opened = await openServiceForTest(t, person.relationshipId);
    return { params: { id: opened.id } };
  },
});
