import { expect, it } from 'vitest';
import ceremonyRoute from '../../server/api/huvela/ui/issuance/ceremony.get';
import dueRoute from '../../server/api/huvela/ui/issuance/due.get';
import pendingRoute from '../../server/api/huvela/ui/issuance/pending.get';
import paperRoute from '../../server/api/huvela/ui/issuance/printout.get';
import receivedRoute from '../../server/api/huvela/ui/issuance/received.get';
import teamRoute from '../../server/api/huvela/ui/issuance/team.get';
import workersRoute from '../../server/api/huvela/ui/issuance/workers.get';
import { ceremony, confirm, confirmOnBehalf, dueFor, pending, perform, printout, received, registerSource } from '../../server/areas/issuance';
import { correctIssue, ppeCard, requirements, saveItem, saveRule } from '../../server/areas/safety';
import { acceptanceEvidence, acceptanceStatus } from '../../server/kernel/documents';
import { defaults as documentDefaults } from '../../server/kernel/documents/defaults';
import { HuvelaError } from '../../server/kernel/errors';
import { ensureDefaults, registerDefaults } from '../../server/kernel/seeding';
import { LocalDate } from '../../server/kernel/time';
import { createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities, type TestContext } from '../support';

registerDefaults('documents', documentDefaults);

function fakeSource() {
  registerSource({
    key: 'test', owner: 'test',
    async due() { return { lines: [{ key: 'boots', label: 'Boots', kind: 'ppe', reason: 'rule', options: [] }], elsewhere: 2 }; },
    async commit() { throw new HuvelaError('domain_rule_violated', { message: 'Fictional stock unavailable' }); },
    async holdings() { return []; },
    async pending() { return []; },
    async dispute() {},
  });
}

it('unions pickable items but reveals only a count for another counter', async () => {
  const t = await createTestContext({ permissions: 'all' });
  fakeSource();
  await grantFor(t, t, { capabilities: ['huvela.issuance.perform'] });
  const [entity] = await testLegalEntities(t, 1);
  const { relationshipId } = t.people.addRelationship({ name: 'Fictional Counter Worker', legalEntityId: entity!, start: LocalDate.parse('2026-10-01') });
  expect(await dueFor(t.ctx, { relationshipId })).toMatchObject({
    lines: [{ source: 'test', key: 'boots', label: 'Boots' }], elsewhere: 2,
  });
});

const on = LocalDate.parse('2026-10-01');
const specialist = ['huvela.issuance.perform', 'huvela.issuance.pending_view', 'huvela.issuance.confirm_on_behalf', 'huvela.safety.equipment_issue', 'huvela.safety.view'] as const;

async function fixture(context?: TestContext) {
  const t = context ?? await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: [...specialist, 'huvela.documents.view'] });
  await ensureDefaults(t.ctx);
  const [entity] = await testLegalEntities(t, 1);
  const manager = t.people.addRelationship({ name: 'Fictional Manager', legalEntityId: entity!, start: on });
  const worker = t.people.addRelationship({ name: 'Fictional Worker', legalEntityId: entity!, start: on, managerId: manager.relationshipId });
  const { relationshipId } = worker;
  const input = { relationshipId, place: 'Fictional storeroom', selections: await Promise.all(['boots', 'gloves'].map(async (target) => {
    await saveRule(t.ctx, { code: `fixture-${target}`, kind: 'equipment', target, from: on });
    const item = await saveItem(t.ctx, { legalEntityId: entity!, type: target, details: { manufacturer: 'Fictional', model: target, durable: false, sizes: [], certificate: null, serial: `SECRET-${target}` } });
    return { source: 'safety', key: target, optionId: item.id, quantity: 1, guidance: `Read the ${target} instructions`, exceptionReason: 'Fictional catalogue' };
  })) };
  return { t, worker, manager, input };
}

it('commits both owner records; the worker confirms once and each owner keeps separate evidence', async () => {
  const { t, worker, manager, input } = await fixture();
  const clerk = await t.asUser({ id: 'counter-other' }, { permissions: ['huvela.issuance.perform'] });
  await grantFor(t, clerk, { capabilities: ['huvela.issuance.perform'] });
  expect(await dueFor(clerk.ctx, { relationshipId: input.relationshipId })).toMatchObject({ elsewhere: 4 });
  await expect(perform(clerk.ctx, input)).rejects.toMatchObject({ code: 'no_access' });
  expect(await ppeCard(t.ctx, input)).toEqual([]);
  const sitting = await expectAuditEvent(t, { action: 'issuance.sitting.performed' }, () => perform(t.ctx, input));
  expect(await pending(t.ctx, { scope: 'counter' })).toMatchObject([{ id: sitting.id, awaitingLogin: true }]);
  const employee = await t.asUser({ id: 'issuance-worker' }, { permissions: ['huvela.self.use'] });
  await linkFor(t, employee, worker.personId);
  const boss = await t.asUser({ id: 'issuance-manager' }, { permissions: ['huvela.team.use', 'huvela.self.use'] });
  await linkFor(t, boss, manager.personId);
  await expect(ceremony(boss.ctx, { issuanceIds: [sitting.id] })).rejects.toMatchObject({ code: 'not_found' });
  expect((await received(boss.ctx)).sittings).toEqual([]);
  const team = await pending(boss.ctx, { scope: 'team' });
  expect(team).toMatchObject([{ id: sitting.id, kinds: ['ppe'], awaiting: 2 }]);
  expect(JSON.stringify(team)).not.toContain('SECRET');
  const shown = await ceremony(employee.ctx, { issuanceIds: [sitting.id], locale: 'en' });
  expect(shown.items).toHaveLength(2);
  expect(shown.items[0]?.contentHash).not.toBe(shown.items[1]?.contentHash);
  await expect(confirm(employee.ctx, { issuanceIds: [sitting.id], hash: 'bad', confirmed: true })).rejects.toMatchObject({ code: 'invalid_input' });
  const done = await expectAuditEvent(t, { action: 'issuance.sitting.confirmed' }, () => confirm(employee.ctx, { issuanceIds: [sitting.id], hash: shown.hash, locale: shown.locale, confirmed: true }));
  expect(done).toMatchObject({ confirmed: 2, disputed: 0 });
  for (const item of shown.items) {
    const status = await acceptanceStatus(t.ctx, { requestId: item.request.id });
    expect(status.state).toBe('accepted');
    const evidence = await acceptanceEvidence(t.ctx, { acceptanceId: status.acceptanceId! });
    expect(evidence).toMatchObject({ contentHash: item.contentHash, statement: item.statement, bundleId: done.bundleId });
  }
  expect(await pending(boss.ctx, { scope: 'team' })).toEqual([]);
});

for (const [name, route] of [['workers', workersRoute], ['due', dueRoute], ['pending', pendingRoute], ['paper', paperRoute], ['received', receivedRoute], ['team', teamRoute], ['ceremony', ceremonyRoute]] as const) {
  describeAccessCases({
    name: `Issuance ${name}`, route,
    async arrange(t) {
      const { input, worker } = await fixture(t);
      if (name === 'workers') return { query: { text: 'Fictional Worker' } };
      if (name === 'due') return { query: { relationshipId: worker.relationshipId } };
      if (name === 'received') return { query: { relationshipId: worker.relationshipId } };
      const sitting = await perform(t.ctx, input);
      if (name === 'paper') return { query: { issuanceId: sitting.id } };
      if (name === 'ceremony') return { query: { issuanceIds: sitting.id } };
      return { query: {} };
    },
    anotherOrganization(response) {
      if (['workers', 'pending', 'team'].includes(name)) {
        expect(response.status).toBe(200);
        expect(response.body).toEqual([]);
      }
      else {
        expect(response.status).toBe(['ceremony', 'received'].includes(name) ? 403 : 404);
        expect(JSON.stringify(response.body)).not.toContain('Fictional Worker');
      }
    },
    ...(name === 'pending'
      ? {
          dataClasses: {
            capability: 'huvela.issuance.pending_view', classes: ['employment'], fields: ['relationshipId', 'kinds'],
            async arrange(t) {
              const { input } = await fixture(t);
              await perform(t.ctx, input);
              return { request: { query: {} } };
            },
          },
        }
      : {}),
  });
}

it('rolls back all owner writes when a second source rejects the sitting', async () => {
  const { t, input } = await fixture();
  await expect(perform(t.ctx, { ...input, selections: [...input.selections, { source: 'test', key: 'boots', quantity: 1 }] })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  expect(await ppeCard(t.ctx, input)).toEqual([]);
  expect(await pending(t.ctx, { scope: 'counter' })).toEqual([]);
});

it('routes a dispute to Safety; the requirement is pending and correction withdraws the original line', async () => {
  const { t, worker, input } = await fixture();
  const sitting = await perform(t.ctx, input);
  const employee = await t.asUser({ id: 'issuance-dispute-worker' }, { permissions: ['huvela.self.use'] });
  await linkFor(t, employee, worker.personId);
  const receipt = await received(employee.ctx, input);
  const line = receipt.sittings[0]!.lines.find(r => r.label.includes('gloves'))!;
  const disputedLines = [{ lineId: line.id, account: 'Did not receive the second pair' }];
  const shown = await ceremony(employee.ctx, { issuanceIds: [sitting.id], disputedLines });
  expect(shown.items).toHaveLength(2);
  expect(await confirm(employee.ctx, { issuanceIds: [sitting.id], disputedLines, hash: shown.hash, locale: shown.locale, confirmed: true })).toMatchObject({ confirmed: 1, disputed: 1 });
  const desk = await pending(t.ctx, { scope: 'counter' });
  expect(desk).toMatchObject([{ disputed: [{ label: 'Fictional gloves' }] }]);
  expect(JSON.stringify(desk)).not.toContain(disputedLines[0]!.account);
  const date = LocalDate.parse('2026-11-14');
  expect(await requirements(t.ctx, { relationshipIds: [input.relationshipId], date })).toEqual(expect.arrayContaining([expect.objectContaining({ target: 'gloves', state: 'pending' })]));
  const cards = await ppeCard(t.ctx, input);
  const gloves = cards.find(r => r.type === 'gloves')!;
  await correctIssue(t.ctx, { issueId: gloves.id, correction: 'Reconciled at the counter' });
  expect((await received(employee.ctx, input)).sittings[0]?.lines).toEqual(expect.arrayContaining([expect.objectContaining({ id: line.id, state: 'withdrawn' })]));
});

it.each(['signed', 'refused'] as const)('records a paper outcome (%s) against the version printed', async (outcome) => {
  const { t, input } = await fixture();
  const sitting = await perform(t.ctx, input);
  const paper = await printout(t.ctx, { issuanceId: sitting.id, locale: 'en' });
  expect(paper).toMatchObject({ id: sitting.id, version: 1, workerName: 'Fictional Worker' });
  expect(paper.statements).toHaveLength(2);
  const file = { name: 'signed-copy.pdf', content: Buffer.from('%PDF-1.4\n% Fictional signed hand-over\n%%EOF\n').toString('base64') };
  const record = { issuanceId: sitting.id, outcome, ...(outcome === 'signed' ? { signedDocument: { file } } : { note: 'Worker declined on paper' }) };
  await expect(confirmOnBehalf(t.ctx, record, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'version_conflict' });
  const done = await confirmOnBehalf(t.ctx, record, { expectedVersion: paper.version });
  expect(done.requests.map(r => r.state)).toEqual(outcome === 'signed' ? ['accepted', 'accepted'] : ['refused', 'refused']);
});
