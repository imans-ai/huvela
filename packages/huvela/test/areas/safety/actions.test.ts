import { afterEach, expect, it } from 'vitest';
import { actions, cancelAction, completeAction, inspections, notices, occurrences, openAction, recordAuthorityNotice, recordInspection, rescheduleAction, verifyAction } from '../../../server/areas/safety';
import { demo as preventionDemo } from '../../../server/areas/safety/actions/demo';
import { demo as occurrencesDemo } from '../../../server/areas/safety/occurrences/demo';
import { defaults as safetyDefaults } from '../../../server/areas/safety/defaults';
import inspectionRoute from '../../../server/api/huvela/ui/safety/inspections.post';
import { asPersona } from '../../../server/demo';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { PERSONA_USER_PREFIX, grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { createContext } from '../../../server/kernel/http';
import { newId } from '../../../server/kernel/ids';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { completeTask } from '../../../server/kernel/tasks';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';
import { testEstablishment } from '../people/placement';

let unregisterDefaults: (() => void) | undefined;
afterEach(() => {
  unregisterDefaults?.();
  unregisterDefaults = undefined;
});

it('keeps the Action open when its Task is done and creates a successor only after ineffective verification', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.safety.actions_manage', 'huvela.safety.view'] });
  const legalEntityId = (await testLegalEntities(t, 1))[0]!;
  const establishmentId = await testEstablishment(t, legalEntityId);
  const ownerPersonId = newId();
  t.people.addPerson({ personId: ownerPersonId, name: 'Fictional Inspector' });
  t.people.addRelationship({ relationshipId: newId(), personId: ownerPersonId, legalEntityId, start: LocalDate.parse('2026-01-01') });
  await linkFor(t, t, ownerPersonId);
  const dueOn = LocalDate.parse('2026-11-20');
  const action = await expectAuditEvent(t, { action: 'safety.action.opened' }, () => openAction(t.ctx, {
    establishmentId, ownerPersonId, dueOn, controlLevel: 'engineering', origin: { kind: 'audit', ref: newId() },
  }));
  await completeTask(t.ctx, { taskId: action.taskId });
  expect(await actions(t.ctx, {})).toEqual([expect.objectContaining({ state: 'open' })]);
  await completeAction(t.ctx, { id: action.id });
  const verdict = await verifyAction(t.ctx, { id: action.id, result: 'ineffective', successorDueOn: dueOn });
  expect(verdict).toMatchObject({ state: 'ineffective', successorId: expect.any(String) });
  expect(await actions(t.ctx, { status: 'open' })).toEqual([expect.objectContaining({ id: verdict.successorId, successorOf: action.id })]);
});

it('keeps the original deadline and suggests a follow-up for partial verification without creating one', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.safety.actions_manage', 'huvela.safety.view'] });
  const legalEntityId = (await testLegalEntities(t, 1))[0]!;
  const establishmentId = await testEstablishment(t, legalEntityId);
  const { personId: ownerPersonId } = t.people.addRelationship({ name: 'Fictional Owner', legalEntityId, start: LocalDate.parse('2025-01-01') });
  const dueOn = LocalDate.parse('2026-11-20');
  const changed = LocalDate.addDays(dueOn, 7);
  const input = { establishmentId, ownerPersonId, dueOn, controlLevel: 'engineering', origin: { kind: 'audit', ref: newId() } } as const;
  const action = await openAction(t.ctx, input);
  await expect(rescheduleAction(t.ctx, { id: action.id, dueOn: changed }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  await expectAuditEvent(t, { action: 'safety.action.rescheduled' }, () => rescheduleAction(t.ctx, { id: action.id, dueOn: changed }, { expectedVersion: action.version }));
  await completeAction(t.ctx, { id: action.id });
  await expect(verifyAction(t.ctx, { id: action.id, result: 'partial' })).resolves.toMatchObject({ state: 'verified', result: 'partial', followUpSuggested: true, successorId: null });
  const cancelled = await openAction(t.ctx, input);
  await expectAuditEvent(t, { action: 'safety.action.cancelled' }, () => cancelAction(t.ctx, { id: cancelled.id, reason: 'Fictional duplicate' }));
  expect(await actions(t.ctx, { status: 'open' })).toEqual([]);
  expect(await actions(t.ctx, { id: action.id })).toEqual([expect.objectContaining({ dueOn: changed, originalDueOn: dueOn })]);
});

it('records inspections with corrective Actions only for failed checks, and opens Actions for authority notices', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.safety.actions_manage', 'huvela.safety.view'] });
  const legalEntityId = (await testLegalEntities(t, 1))[0]!;
  const establishmentId = await testEstablishment(t, legalEntityId);
  const { personId: ownerPersonId } = t.people.addRelationship({ name: 'Fictional Inspector', legalEntityId, start: LocalDate.parse('2025-01-01') });
  await linkFor(t, t, ownerPersonId);
  const on = LocalDate.parse('2026-11-20');
  const correction = { ownerPersonId, dueOn: on, controlLevel: 'engineering' } as const;
  await expect(recordInspection(t.ctx, { establishmentId, on, items: [{ label: 'Guard rails', result: 'not_ok' }] })).rejects.toMatchObject({ code: 'invalid_input' });
  const response = await t.request(inspectionRoute, { method: 'POST', body: { establishmentId, on, items: [{ label: 'Walkway', result: 'ok' }, { label: 'Guard rails', result: 'not_ok', correction }] } });
  expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
  expect(await inspections(t.ctx, {})).toEqual([expect.objectContaining({ results: [expect.objectContaining({ actionId: null }), expect.objectContaining({ actionId: expect.any(String) })] })]);
  const notice = { establishmentId, authority: 'Fictional Authority', kind: 'notice', receivedOn: on, deadlines: [on] } as const;
  await expect(recordAuthorityNotice(t.ctx, { ...notice, deadlines: [...notice.deadlines], corrections: [] })).rejects.toMatchObject({ code: 'invalid_input' });
  const recorded = await expectAuditEvent(t, { action: 'safety.authority_notice.recorded' }, () => recordAuthorityNotice(t.ctx, { ...notice, deadlines: [...notice.deadlines], corrections: [correction] }));
  expect(await notices(t.ctx, {})).toEqual([expect.objectContaining({ id: recorded.id, authority: notice.authority, deadlines: [on] })]);
  expect(await actions(t.ctx, { status: 'open' })).toEqual(expect.arrayContaining([
    expect.objectContaining({ originKind: 'inspection' }), expect.objectContaining({ id: recorded.actionIds[0], originKind: 'authority_notice', originRef: recorded.id }),
  ]));
});

it('loads the prevention demo with an investigated near miss, two verified Actions and a failed inspection check', async () => {
  const unregisterAccess = registerDefaults('access', accessDefaults);
  const unregisterSafety = registerDefaults('safety', safetyDefaults);
  unregisterDefaults = () => {
    unregisterSafety();
    unregisterAccess();
  };
  const t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  const ctx = await createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  await expect(loadDemo(ctx, { seeds: [
    { module: 'structure', demo: structureDemo },
    { module: 'access', demo: accessDemo },
    { module: 'safety', demo: {
      dependsOn: ['structure', 'access'],
      async seed(loader, story) {
        const site = story.establishments.find(row => row.key === 'establishment:manaus')!;
        const profile = (await listProfiles(loader, {})).find(row => row.key === 'safety.professional')!;
        await grantAccess(loader, { userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [site.legalEntityId], reason: 'Fictional Safety demo access' });
        await occurrencesDemo.seed(loader, story);
        await preventionDemo.seed(loader, story);
        await asPersona(loader, { story, persona: 'administrator', permissions: ['huvela.safety.view', 'huvela.safety.occurrences_manage'] }, async (as) => {
          expect(await occurrences(as, { role: 'triager' })).toEqual(expect.arrayContaining([
            expect.objectContaining({ kind: 'near_miss', state: 'closed', causes: [expect.objectContaining({ factor: 'equipment_design' })] }),
          ]));
          expect(await actions(as, { status: 'closed' })).toEqual([
            expect.objectContaining({ originKind: 'investigation', state: 'verified' }),
            expect.objectContaining({ originKind: 'investigation', state: 'verified' }),
          ]);
          expect(await inspections(as, {})).toEqual([expect.objectContaining({ results: [expect.objectContaining({ result: 'ok' }), expect.objectContaining({ result: 'not_ok', actionId: expect.any(String) })] })]);
          expect(await notices(as, {})).toHaveLength(1);
        });
      },
    } },
  ] })).resolves.toMatchObject({ status: 'loaded' });
});
