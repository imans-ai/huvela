/**
 * The Ethics channel's intake through the governance entry point: a referral
 * with the area's record and no text, with a text and no record, refused with neither; the reporter
 * stored, apart, only with consent; the status read for the harassment-prevention duty; the
 * handlers' worklist and taking a referral up; typed errors; audit events that carry neither the
 * text nor the reporter; and the access cases as data: only the channel's handlers read a referral,
 * and the referring area gets nothing back but the referral's id.
 */
import { and, eq, getTableColumns } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { huvelaApp } from '../../../huvela.app';
import {
  ethicsChannel, ethicsChannelStatus, getEthicsReferral, listEthicsReferrals, referToEthics, saveEthicsChannel, takeUpEthicsReferral,
} from '../../../server/areas/governance';
import { governanceEthicsReferral, governanceEthicsReporter } from '../../../server/areas/governance/schema';
import { newId } from '../../../server/kernel/ids';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import referralRoute from '../../../server/api/huvela/ui/governance/ethics/referrals/[id].get';
import referralsRoute from '../../../server/api/huvela/ui/governance/ethics/referrals/index.get';
import takeUpRoute from '../../../server/api/huvela/ui/governance/ethics/referrals/[id]/take-up.post';
import channelRoute from '../../../server/api/huvela/ui/governance/ethics/channel.get';
import {
  TEST_NOW, type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, testLegalEntities,
} from '../../support';

const HANDLE = 'huvela.ethics.handle';
const ADDRESS = 'https://canal-etico.example.test';
const ACCOUNT = 'O supervisor do turno B faz comentários ofensivos sobre a aparência de uma colega na frente da equipe.';

/** An Organization whose channel is receiving, a reporter in the fake people port, and an HR desk agent who refers. */
async function world(options: { receiving?: boolean; clock?: ReturnType<typeof manualClock> } = {}) {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await saveEthicsChannel(t.ctx, { address: ADDRESS, receiving: options.receiving ?? true });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const reporter = t.people.addRelationship({ name: 'Renata Relatora', legalEntityId: legalEntityId!, start: LocalDate.parse('2024-01-02') });
  const agent = await t.asUser({ id: 'desk-agent' }, { permissions: ['huvela.governance.view'] });
  return { t, legalEntityId: legalEntityId!, reporter, agent };
}

const serviceRequest = () => ({ kind: 'service_request', id: newId() });

async function reporterRows(t: TestContext) {
  return t.db.select().from(governanceEthicsReporter).where(eq(governanceEthicsReporter.organizationId, t.organization.id));
}

describe('referring a matter to the Ethics channel', () => {
  it('receives a referral with the area\'s record and no text, and answers its id only', async () => {
    const { t, agent } = await world();
    const record = serviceRequest();
    const answer = await expectAuditEvent(t, { action: 'governance.ethics_referral.received', subject: { kind: 'ethics_referral' } }, () =>
      referToEthics(agent.ctx, { source: { area: 'services', ref: record }, shareReporter: false }));
    expect(Object.keys(answer)).toEqual(['referralId']);
    const view = await getEthicsReferral(t.ctx, { id: answer.referralId });
    expect(view).toMatchObject({
      sourceArea: 'services',
      sourceRecord: record,
      hasRecord: true,
      hasText: false,
      text: null,
      reporterShared: false,
      state: 'received',
      protocol: expect.stringMatching(/^ETH-\d{4}\/0001$/),
    });
    expect(await reporterRows(t)).toEqual([]);
  });

  it('receives a referral with a text and no record (a comment forwarded from an anonymous survey)', async () => {
    const { t, agent } = await world();
    const { referralId } = await referToEthics(agent.ctx, { source: { area: 'climate' }, text: `  ${ACCOUNT}  `, shareReporter: false });
    expect(await getEthicsReferral(t.ctx, { id: referralId })).toMatchObject({ sourceArea: 'climate', sourceRecord: null, hasRecord: false, text: ACCOUNT });
  });

  it('refuses a referral with neither a record nor a text, a blank text counting as none', async () => {
    const { agent } = await world();
    await expect(referToEthics(agent.ctx, { source: { area: 'intranet' }, shareReporter: false }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.ethics_record_or_text_required' });
    await expect(referToEthics(agent.ctx, { source: { area: 'intranet', ref: null }, text: '   ', shareReporter: false }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.ethics_record_or_text_required' });
  });

  it('stores the reporter, apart from the referral, only when they consented', async () => {
    const { t, agent, reporter } = await world();
    const shared = await referToEthics(agent.ctx, { source: { area: 'safety', ref: { kind: 'safety_occurrence', id: newId() } }, text: ACCOUNT, shareReporter: true, reporterPersonId: reporter.personId });
    const unshared = await referToEthics(agent.ctx, { source: { area: 'safety', ref: { kind: 'safety_occurrence', id: newId() } }, text: ACCOUNT, shareReporter: false });
    expect((await reporterRows(t)).map(row => [row.referralId, row.personId])).toEqual([[shared.referralId, reporter.personId]]);
    expect(await getEthicsReferral(t.ctx, { id: shared.referralId })).toMatchObject({ reporterShared: true });
    expect(await getEthicsReferral(t.ctx, { id: unshared.referralId })).toMatchObject({ reporterShared: false });
    // The referral row has no reporter field: the identity lives only in the reporter table.
    expect(Object.keys(getTableColumns(governanceEthicsReferral))).not.toContain('personId');
    expect(JSON.stringify(await getEthicsReferral(t.ctx, { id: shared.referralId }))).not.toContain(reporter.personId);
  });

  it('refuses a reporter without consent, consent without a reporter, an unknown reporter, an unknown area and a malformed record', async () => {
    const { agent, reporter } = await world();
    await expect(referToEthics(agent.ctx, { source: { area: 'services' }, text: ACCOUNT, shareReporter: false, reporterPersonId: reporter.personId }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.ethics_reporter_without_consent' });
    await expect(referToEthics(agent.ctx, { source: { area: 'services' }, text: ACCOUNT, shareReporter: true }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.ethics_reporter_required' });
    await expect(referToEthics(agent.ctx, { source: { area: 'services' }, text: ACCOUNT, shareReporter: true, reporterPersonId: newId() }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.unknown_person' });
    await expect(referToEthics(agent.ctx, { source: { area: 'payroll' as never }, text: ACCOUNT, shareReporter: false }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.ethics_unknown_source' });
    await expect(referToEthics(agent.ctx, { source: { area: 'services', ref: { kind: 'Service Request', id: newId() } }, shareReporter: false }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.ethics_source_record_invalid' });
  });

  it('refuses a referral while the channel is not receiving, or before it is configured', async () => {
    const { agent } = await world({ receiving: false });
    await expect(referToEthics(agent.ctx, { source: { area: 'services' }, text: ACCOUNT, shareReporter: false }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.ethics_channel_not_receiving' });
    const bare = await createTestContext({ permissions: 'all' });
    await expect(referToEthics(bare.ctx, { source: { area: 'services' }, text: ACCOUNT, shareReporter: false }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.ethics_channel_not_receiving' });
  });

  it('records audit events that carry neither the text nor the reporter', async () => {
    const { t, agent, reporter } = await world();
    const { referralId } = await referToEthics(agent.ctx, { source: { area: 'services' }, text: ACCOUNT, shareReporter: true, reporterPersonId: reporter.personId });
    await takeUpEthicsReferral(t.ctx, { id: referralId });
    const events = (await auditEventsOf(t)).filter(event => event.subject.id === referralId);
    expect(events.map(event => event.action)).toEqual(['governance.ethics_referral.received', 'governance.ethics_referral.taken_up']);
    const written = JSON.stringify(events);
    expect(written).not.toContain('supervisor');
    expect(written).not.toContain(reporter.personId);
    expect(events.every(event => event.subject.personId === null)).toBe(true);
  });
});

describe('the channel\'s status, for the harassment-prevention duty', () => {
  it('says whether a channel is configured and receiving, with its address and no case data', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const reader = await t.asUser({ id: 'safety-duty' }, { permissions: [] });
    expect(await ethicsChannelStatus(reader.ctx, { legalEntityId: legalEntityId! })).toEqual({ configured: false, receiving: false, address: null });
    await expectAuditEvent(t, { action: 'governance.ethics_channel.configured', subject: { kind: 'ethics_channel' } }, () =>
      saveEthicsChannel(t.ctx, { address: ADDRESS, receiving: false }));
    expect(await ethicsChannelStatus(reader.ctx, { legalEntityId: legalEntityId! })).toEqual({ configured: true, receiving: false, address: ADDRESS });
    const { channel } = await ethicsChannel(t.ctx, {});
    await expectAuditEvent(t, { action: 'governance.ethics_channel.changed', changed: [{ field: 'governance_ethics_channel.receiving', from: false, to: true }] }, () =>
      saveEthicsChannel(t.ctx, { address: ADDRESS, receiving: true }, { expectedVersion: channel!.version }));
    const status = await ethicsChannelStatus(reader.ctx, { legalEntityId: legalEntityId! });
    expect(status).toEqual({ configured: true, receiving: true, address: ADDRESS });
    await expect(ethicsChannelStatus(reader.ctx, { legalEntityId: newId() })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses a blank address and a stale version', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await expect(saveEthicsChannel(t.ctx, { address: '  ', receiving: true }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.governance.errors.ethics_address_required' });
    await saveEthicsChannel(t.ctx, { address: ADDRESS, receiving: true }, { expectedVersion: 0 });
    await expect(saveEthicsChannel(t.ctx, { address: ADDRESS, receiving: false }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  });
});

describe('the handlers\' worklist', () => {
  it('lists referrals not yet taken up first, without their text, and takes one up once', async () => {
    const clock = manualClock(TEST_NOW);
    const { t, agent } = await world({ clock });
    const first = await referToEthics(agent.ctx, { source: { area: 'services' }, text: ACCOUNT, shareReporter: false });
    clock.advance(Duration.hours(1));
    const second = await referToEthics(agent.ctx, { source: { area: 'intranet', ref: { kind: 'intranet_moderation_case', id: newId() } }, shareReporter: false });
    const taken = await expectAuditEvent(t, { action: 'governance.ethics_referral.taken_up', changed: [{ field: 'governance_ethics_referral.state', from: 'received', to: 'taken_up' }] }, () =>
      takeUpEthicsReferral(t.ctx, { id: second.referralId }, { expectedVersion: 1 }));
    expect(taken).toMatchObject({ state: 'taken_up', takenUpAt: expect.any(String), version: 2 });
    const { items } = await listEthicsReferrals(t.ctx, {});
    expect(items.map(item => [item.id, item.state])).toEqual([[first.referralId, 'received'], [second.referralId, 'taken_up']]);
    expect(JSON.stringify(items)).not.toContain('supervisor');
    expect((await listEthicsReferrals(t.ctx, { states: ['received'] })).items.map(item => item.id)).toEqual([first.referralId]);
    await expect(takeUpEthicsReferral(t.ctx, { id: second.referralId }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.governance.errors.ethics_already_taken_up' });
    await expect(takeUpEthicsReferral(t.ctx, { id: first.referralId }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(getEthicsReferral(t.ctx, { id: newId() })).rejects.toMatchObject({ code: 'not_found' });
  });
});

/** Every Host Permission of the Manifest but the handlers'. */
const EVERY_OTHER = huvelaApp.permissions.map(permission => permission.code).filter(code => code !== HANDLE);

/** Who may read a referral, as data: the handlers and nobody else (outside every standard profile). */
const READERS: readonly { readonly who: string; readonly permissions: readonly string[]; readonly reads: boolean }[] = [
  { who: 'a handler of the channel', permissions: [HANDLE], reads: true },
  { who: 'the referring HR desk agent', permissions: ['huvela.governance.view'], reads: false },
  { who: 'a privacy officer with every governance Permission', permissions: ['huvela.governance.view', 'huvela.requests.manage', 'huvela.incidents.manage', 'huvela.audit.view'], reads: false },
  { who: 'an owner with every other Host Permission', permissions: EVERY_OTHER, reads: false },
];

describe('access cases: who reads a referral', () => {
  it.each(READERS)('$who: reads = $reads', async ({ permissions, reads }) => {
    const { t, agent } = await world();
    const { referralId } = await referToEthics(agent.ctx, { source: { area: 'services' }, text: ACCOUNT, shareReporter: false });
    const viewer = await t.asUser({ id: 'viewer' }, { permissions: permissions as never });
    const one = await viewer.request(referralRoute, { params: { id: referralId } });
    const list = await viewer.request(referralsRoute, { query: {} });
    const channel = await viewer.request(channelRoute, { query: {} });
    for (const response of [one, list, channel]) {
      if (reads) expect(response.status, JSON.stringify(response.body)).toBe(200);
      else expect(response).toMatchObject({ status: 403, body: { code: 'no_permission' } });
    }
    if (reads) expect(JSON.stringify(one.body)).toContain('supervisor');
    else expect(JSON.stringify([one.body, list.body])).not.toContain('supervisor');
  });

  it('the referring area reads back nothing but the referral id', async () => {
    const { t, agent } = await world();
    const answer = await referToEthics(agent.ctx, { source: { area: 'services', ref: serviceRequest() }, text: ACCOUNT, shareReporter: false });
    expect(answer).toEqual({ referralId: expect.any(String) });
    await expect(getEthicsReferral(agent.ctx, { id: answer.referralId })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(listEthicsReferrals(agent.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(takeUpEthicsReferral(agent.ctx, { id: answer.referralId })).rejects.toMatchObject({ code: 'no_permission' });
    const stored = await t.db.select().from(governanceEthicsReferral)
      .where(and(eq(governanceEthicsReferral.organizationId, t.organization.id), eq(governanceEthicsReferral.id, answer.referralId)));
    expect(stored).toHaveLength(1);
  });
});

async function arrangedReferral(t: TestContext): Promise<string> {
  await saveEthicsChannel(t.ctx, { address: ADDRESS, receiving: true });
  return (await referToEthics(t.ctx, { source: { area: 'climate' }, text: ACCOUNT, shareReporter: false })).referralId;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/governance/ethics/referrals/[id]',
  route: referralRoute,
  arrange: async t => ({ params: { id: await arrangedReferral(t) } }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/governance/ethics/referrals',
  route: referralsRoute,
  arrange: async (t) => {
    await arrangedReferral(t);
    return { query: {} };
  },
  anotherOrganization: (response) => {
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [] });
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/governance/ethics/referrals/[id]/take-up',
  route: takeUpRoute,
  arrange: async t => ({ method: 'POST', params: { id: await arrangedReferral(t) }, body: {} }),
});
