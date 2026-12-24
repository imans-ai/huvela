/**
 * Requirement Exemptions of the `people` area's `requirements/completeness` group through the
 * area's entry point: an exemption satisfies completeness for its purpose only, lets the
 * confirmation through, raises due work at its follow-up date that opens HR's Task, is refused for
 * what is not missing, for a capability finding, twice, without a reason or a follow-up date ahead;
 * lifting brings the finding back; HR's view lists it; audit events and a version conflict; the
 * route.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  completeness, completenessOf, confirmRelationship, createPerson, draftRelationship, exemptionsOf, exemptRequirement, liftExemption, peoplePortAdapter,
  saveDocumentRequirement,
} from '../../../server/areas/people';
import { type CompletenessFinding, registerCompletenessPurpose } from '../../../server/areas/people/ports';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import type { Id } from '../../../server/kernel/ids';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { registerDefaults } from '../../../server/kernel/seeding';
import { taskList } from '../../../server/kernel/tasks/schema';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import exemptRoute from '../../../server/api/huvela/ui/people/relationships/[relationshipId]/exemptions.post';
import { TEST_NOW, type TestContext, auditEventsOf, createTestContext, expectAuditEvent, grantFor, testLegalEntities } from '../../support';
import { placementFacts, placementStructure } from './placement';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.configure', 'huvela.documents.view', 'huvela.documents.manage'];
const REASON = 'Diploma em revalidação no MEC; a candidata apresenta o protocolo.';

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
if (peopleDefaults) registerDefaults('people', peopleDefaults);

afterEach(() => {
  vi.restoreAllMocks();
});

async function specialist(clock = manualClock(TEST_NOW)): Promise<{ t: TestContext; entity: Id; clock: ReturnType<typeof manualClock> }> {
  const t = await createTestContext({ permissions: 'all', clock });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  await grantFor(t, t, { capabilities: PEOPLE });
  const [entity] = await testLegalEntities(t, 1);
  await placementStructure(t);
  return { t, entity: entity!, clock };
}

/** A draft whose confirmation an Organization requirement (an education certificate) blocks. */
async function blockedDraft(t: TestContext, entity: Id): Promise<{ id: Id; personId: Id; version: number; key: string }> {
  const { jobId } = await placementStructure(t);
  await saveDocumentRequirement(t.ctx, {
    source: 'organization', type: 'education_certificate', predicates: [{ kind: 'job', values: [jobId] }], trigger: { kind: 'at_confirmation' }, severity: 'block', dueDays: 10, justification: null,
  }, { expectedVersion: 0 });
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: 'Helena Duarte Vaz', givenNames: 'Helena', familyNames: 'Duarte Vaz', birthDate: day('1993-02-11') } })).id;
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: await placementFacts(t, entity) });
  const findings = (await completeness(t.ctx, { relationshipIds: [drafted.relationship.id], purpose: 'confirmation', date: TODAY })).get(drafted.relationship.id)!;
  const blocking = findings.find(item => item.severity === 'block')!;
  expect(blocking).toMatchObject({ requirement: { documentType: 'education_certificate' }, status: 'missing' });
  return { id: drafted.relationship.id, personId, version: drafted.relationship.version, key: blocking.requirement.key };
}

const keysOf = (findings: readonly CompletenessFinding[] | undefined) => (findings ?? []).map(item => item.requirement.key);

describe('exempting a relationship from a requirement', () => {
  it('satisfies completeness for its purpose only and lets the confirmation through', async () => {
    const { t, entity } = await specialist();
    const draft = await blockedDraft(t, entity);
    // Another purpose that reports the same requirement: the exemption does not reach it.
    const unregister = registerCompletenessPurpose({
      id: 'test_payroll',
      labelKey: 'test.payroll',
      async findings(_ctx, input) {
        return new Map(input.relationshipIds.map(id => [id, [{
          relationshipId: id,
          requirement: { key: draft.key, labelKey: 'test.diploma', documentType: 'education_certificate', field: null },
          status: 'missing',
          severity: 'block',
          source: 'organization',
          blocks: 'test_payroll',
          fix: { kind: 'request_document', labelKey: 'test.fix' },
        } satisfies CompletenessFinding]]));
      },
    });
    try {
      await expect(confirmRelationship(t.ctx, { relationshipId: draft.id }, { expectedVersion: draft.version }))
        .rejects.toMatchObject({ details: { rule: 'confirmation_incomplete' } });

      const exemption = await expectAuditEvent(t, { action: 'people.requirement_exemption.granted', subject: { kind: 'requirement_exemption', personId: draft.personId } },
        () => exemptRequirement(t.ctx, { relationshipId: draft.id, requirementKey: draft.key, purpose: 'confirmation', reason: REASON, followUpBy: day('2027-01-15') }));
      expect(exemption).toMatchObject({ relationshipId: draft.id, requirementKey: draft.key, purpose: 'confirmation', reason: REASON, followUpBy: '2027-01-15', liftedAt: null, version: 1 });
      expect((await auditEventsOf(t)).find(event => event.action === 'people.requirement_exemption.granted')).toMatchObject({ reason: REASON });

      expect(keysOf((await completeness(t.ctx, { relationshipIds: [draft.id], purpose: 'confirmation', date: TODAY })).get(draft.id))).not.toContain(draft.key);
      expect(keysOf((await completeness(t.ctx, { relationshipIds: [draft.id], purpose: 'test_payroll', date: TODAY })).get(draft.id))).toEqual([draft.key]);
      expect((await exemptionsOf(t.ctx, { relationshipIds: [draft.id] })).get(draft.id)).toEqual([exemption]);
      expect((await exemptionsOf(t.ctx, { relationshipIds: [draft.id], purpose: 'test_payroll' })).get(draft.id)).toBeUndefined();

      const view = await completenessOf(t.ctx, { personId: draft.personId });
      expect(view.relationships[0]).toMatchObject({ blocking: 0, exemptions: [expect.objectContaining({ id: exemption.id, requirementKey: draft.key })] });
      expect(view.relationships[0]!.exemptions[0]!.labelKey).toBeTruthy();

      await confirmRelationship(t.ctx, { relationshipId: draft.id }, { expectedVersion: draft.version });
    }
    finally {
      unregister();
    }
  });

  it('raises due work at the follow-up date, which gives HR a Task to review it', async () => {
    const { t, entity, clock } = await specialist();
    const draft = await blockedDraft(t, entity);
    const exemption = await exemptRequirement(t.ctx, { relationshipId: draft.id, requirementKey: draft.key, purpose: 'confirmation', reason: REASON, followUpBy: day('2026-11-20') });
    const work = async () => t.db.select({ kind: dueWork.kind, status: dueWork.status, payload: dueWork.payload, dueAt: dueWork.dueAt }).from(dueWork)
      .where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, 'people.exemptionFollowUp')));
    const [scheduled] = await work();
    expect(scheduled).toMatchObject({ status: 'scheduled', payload: { exemptionId: exemption.id } });
    expect(scheduled!.dueAt.startsWith('2026-11-19') || scheduled!.dueAt.startsWith('2026-11-20')).toBe(true);

    const lists = () => t.db.select().from(taskList).where(and(eq(taskList.organizationId, t.organization.id), eq(taskList.templateKey, 'people.exemption_follow_up')));
    await runDue(t.ctx);
    expect(await lists()).toHaveLength(0);
    clock.advance(Duration.hours(24 * 7));
    await runDue(t.ctx);
    expect((await lists()).map(row => row.subjectId)).toEqual([exemption.id]);
    expect(await auditEventsOf(t)).toContainEqual(expect.objectContaining({ action: 'people.requirement_exemption.follow_up_opened' }));
    expect((await work())[0]!.status).toBe('done');
  });

  it('is refused for what is not missing, a capability finding, twice, an unknown purpose, without a reason or a date ahead', async () => {
    const { t, entity } = await specialist();
    const draft = await blockedDraft(t, entity);
    const base = { relationshipId: draft.id, requirementKey: draft.key, purpose: 'confirmation', reason: REASON, followUpBy: day('2027-01-15') };
    await expect(exemptRequirement(t.ctx, { ...base, requirementKey: 'document:not-a-requirement' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'nothing_to_exempt' } });
    await expect(exemptRequirement(t.ctx, { ...base, requirementKey: 'capability:people.requirements' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'never_exempted' } });
    await expect(exemptRequirement(t.ctx, { ...base, purpose: 'nobody_answers' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_purpose' } });
    await expect(exemptRequirement(t.ctx, { ...base, reason: '  ' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    await expect(exemptRequirement(t.ctx, { ...base, followUpBy: TODAY })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'follow_up_not_ahead' } });
    await exemptRequirement(t.ctx, base);
    await expect(exemptRequirement(t.ctx, base)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'already_exempted' } });
  });

  it('is lifted with a reason and the version it was read at; the finding counts again and the follow-up is cancelled', async () => {
    const { t, entity } = await specialist();
    const draft = await blockedDraft(t, entity);
    const exemption = await exemptRequirement(t.ctx, { relationshipId: draft.id, requirementKey: draft.key, purpose: 'confirmation', reason: REASON, followUpBy: day('2027-01-15') });
    await expect(liftExemption(t.ctx, { exemptionId: exemption.id, reason: 'O protocolo venceu.' }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(liftExemption(t.ctx, { exemptionId: exemption.id, reason: '' }, { expectedVersion: 1 })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    const lifted = await expectAuditEvent(t, { action: 'people.requirement_exemption.lifted', subject: { kind: 'requirement_exemption', id: exemption.id } },
      () => liftExemption(t.ctx, { exemptionId: exemption.id, reason: 'O protocolo venceu.' }, { expectedVersion: 1 }));
    expect(lifted).toMatchObject({ version: 2 });
    expect(lifted.liftedAt).not.toBeNull();
    expect(keysOf((await completeness(t.ctx, { relationshipIds: [draft.id], purpose: 'confirmation', date: TODAY })).get(draft.id))).toContain(draft.key);
    await expect(liftExemption(t.ctx, { exemptionId: exemption.id, reason: 'Again' }, { expectedVersion: 2 })).rejects.toMatchObject({ details: { rule: 'already_lifted' } });
    const [work] = await t.db.select({ status: dueWork.status }).from(dueWork).where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, 'people.exemptionFollowUp')));
    expect(work!.status).toBe('cancelled');
    // A new exemption may be recorded once the first is lifted.
    await exemptRequirement(t.ctx, { relationshipId: draft.id, requirementKey: draft.key, purpose: 'confirmation', reason: 'Novo protocolo.', followUpBy: day('2027-02-01') });
  });

  it('is recorded through its route by someone who manages the person, and refused without the Grant', async () => {
    const { t, entity } = await specialist();
    const draft = await blockedDraft(t, entity);
    const created = await t.request(exemptRoute, {
      method: 'POST',
      params: { relationshipId: draft.id },
      body: { requirementKey: draft.key, purpose: 'confirmation', reason: REASON, followUpBy: '2027-01-15' },
    });
    expect(created).toMatchObject({ status: 201, body: { requirementKey: draft.key, purpose: 'confirmation' } });

    const stranger = await t.asUser({ id: 'no-grant' }, { permissions: ['huvela.people.manage'] });
    await expect(exemptRequirement(stranger.ctx, { relationshipId: draft.id, requirementKey: draft.key, purpose: 'confirmation', reason: REASON, followUpBy: day('2027-01-15') }))
      .rejects.toMatchObject({ code: 'no_access' });
  });
});
