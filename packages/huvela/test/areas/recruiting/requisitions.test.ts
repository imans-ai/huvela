/**
 * Operation group `requisitions` of the `recruiting` area through the area's entry point (ADR
 * 0070): a manager drafts and submits for the units they head or manage people in and is refused
 * elsewhere; the Approval Case of `recruiting.requisition` authorises the requisition and its
 * Slots; direct authorisation where approval is off; a material amendment goes back to approval
 * while an immaterial one takes effect; freeze, cancel and Slot reservation; the lists filtered by
 * Grant scope; typed errors, audit events and version conflicts; the access case of the replaced
 * relationship.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { saveJob, saveUnit } from '../../../server/areas/org';
import {
  amendRequisition, authoriseRequisitionDirectly, cancelRequisition, draftRequisition, freezeRequisition, myRequisitions, requisition, requisitionChoices,
  requisitions, reserveSlot, saveSettings, submitRequisition, unfreezeRequisition,
} from '../../../server/areas/recruiting';
import { recruitingSlotEvent } from '../../../server/areas/recruiting/schema';
import { registerPlanCapacity } from '../../../server/areas/recruiting/ports';
import { caseTrail, decideCase, pendingApprovals } from '../../../server/kernel/approvals';
import { HuvelaError } from '../../../server/kernel/errors';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import requisitionRoute from '../../../server/api/huvela/ui/recruiting/requisitions/[id].get';
import { ensureDefaults } from '../../../server/kernel/seeding';
import { type TestContext, auditEventsOf, describeAccessCases, expectImmutable, grantFor, recordTestAuditEvent, testLegalEntities } from '../../support';
import { type RecruitingWorld, START, operatorsTerms, recruitingWorld } from './world';

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  }
  catch (error) {
    if (error instanceof HuvelaError) return { code: error.code, rule: (error.details as { rule?: string } | undefined)?.rule };
    throw error;
  }
  throw new Error('expected a refusal');
};

/** The lead approves the one pending requisition case they hold. */
async function approve(world: RecruitingWorld, outcome: 'approved' | 'rejected' | 'returned' = 'approved'): Promise<void> {
  const [pending] = (await pendingApprovals(world.lead.ctx, {})).filter(item => item.requestType === 'recruiting.requisition');
  expect(pending, 'a requisition case waits for the recruiting lead').toBeDefined();
  await decideCase(world.lead.ctx, { caseId: pending!.caseId, outcome, comment: outcome === 'approved' ? null : 'Rever o orçamento' }, { expectedVersion: pending!.version });
}

/** A requisition of the manager's, submitted and approved. */
async function authorised(world: RecruitingWorld, overrides: Record<string, unknown> = {}) {
  const draft = await draftRequisition(world.manager.ctx, operatorsTerms(world, overrides));
  await submitRequisition(world.manager.ctx, { id: draft.id }, { expectedVersion: draft.version });
  await approve(world);
  return requisition(world.recruiter.ctx, { id: draft.id });
}

const reserveForTest = defineCommand('recruiting.testReserveSlot', async (ctx: CommandContext, input: { requisitionId: Id; offerId: Id }) => {
  const slotId = await reserveSlot(ctx, input);
  await recordTestAuditEvent(ctx);
  return slotId;
});

describe('drafting and submitting', () => {
  it('adds outside_plan to the approval facts and rechecks capacity on authorization', async () => {
    const world = await recruitingWorld();
    const checked: string[] = [];
    const unregister = registerPlanCapacity({
      async capacity(_ctx, input) {
        checked.push(input.fte);
        return 'exceeds';
      },
    });
    try {
      await saveSettings(world.t.ctx, { requisitionApproval: 'required', planEnforcement: 'require' });
      const draft = await draftRequisition(world.manager.ctx, operatorsTerms(world));
      await submitRequisition(world.manager.ctx, { id: draft.id }, { expectedVersion: draft.version });
      const [pending] = await pendingApprovals(world.lead.ctx, {});
      expect((await caseTrail(world.lead.ctx, { caseId: pending!.caseId })).facts).toMatchObject({ outside_plan: true });
      await approve(world);
      expect(checked).toEqual(['3', '3']);
      expect(await requisition(world.recruiter.ctx, { id: draft.id })).toMatchObject({ state: 'authorised', planCapacity: 'exceeds' });
    }
    finally {
      unregister();
    }
  });
  it('lets a manager draft and submit for a unit under the one they head, and refuses another unit', async () => {
    const world = await recruitingWorld();
    const draft = await draftRequisition(world.manager.ctx, operatorsTerms(world));
    expect(draft).toMatchObject({ state: 'draft', number: expect.stringMatching(/^REQ-2026-\d{4}$/) });
    expect(await failure(draftRequisition(world.manager.ctx, operatorsTerms(world, { unitId: world.units.sales }))))
      .toEqual({ code: 'no_access', rule: 'outside_your_units' });
    const submitted = await submitRequisition(world.manager.ctx, { id: draft.id }, { expectedVersion: draft.version });
    expect(submitted.state).toBe('pending_approval');
    const detail = await requisition(world.manager.ctx, { id: draft.id });
    expect(detail).toMatchObject({ requester: { id: world.marta.personId }, hiringManager: { id: world.marta.personId }, approvalRequired: true, slots: { live: 3, pending: 3, free: 0 } });
    expect(detail.revisions.map(item => item.revision)).toEqual([1]);
    const actions = (await auditEventsOf(world.t)).map(event => event.action);
    expect(actions).toEqual(expect.arrayContaining(['recruiting.requisition.drafted', 'recruiting.requisition.submitted']));
    const [event] = await world.t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, world.t.organization.id), eq(outboxEvent.type, 'recruiting.requisition.submitted.v1')));
    expect(event).toBeDefined();
  });

  it('lets a manager ask for the unit their report works in, and lists what they asked for', async () => {
    const world = await recruitingWorld();
    world.t.people.setUnitHead(world.units.plant, null);
    const draft = await draftRequisition(world.manager.ctx, operatorsTerms(world));
    expect(draft.state).toBe('draft');
    const mine = await myRequisitions(world.manager.ctx, {});
    expect(mine.mayRequest).toBe(true);
    expect(mine.requested.map(item => item.id)).toEqual([draft.id]);
    expect((await requisitionChoices(world.manager.ctx, {})).units.map(unit => unit.id)).toEqual([world.units.line]);
  });

  it('refuses invalid terms with the field they are about', async () => {
    const world = await recruitingWorld();
    expect(await failure(draftRequisition(world.manager.ctx, operatorsTerms(world, { slots: 0 })))).toEqual({ code: 'invalid_input', rule: 'slots_invalid' });
    expect(await failure(draftRequisition(world.manager.ctx, operatorsTerms(world, { budgetMin: '3000.00' })))).toEqual({ code: 'invalid_input', rule: 'budget_inverted' });
    expect(await failure(draftRequisition(world.manager.ctx, operatorsTerms(world, { standing: true })))).toEqual({ code: 'invalid_input', rule: 'valid_until_required' });
    expect(await failure(draftRequisition(world.manager.ctx, operatorsTerms(world, { replacesRelationshipIds: [world.joao.relationshipId] }))))
      .toEqual({ code: 'invalid_input', rule: 'replacement_only' });
  });

  it('refuses a stale version', async () => {
    const world = await recruitingWorld();
    const draft = await draftRequisition(world.manager.ctx, operatorsTerms(world));
    await draftRequisition(world.manager.ctx, { ...operatorsTerms(world, { slots: 4 }), id: draft.id }, { expectedVersion: draft.version });
    expect(await failure(submitRequisition(world.manager.ctx, { id: draft.id }, { expectedVersion: draft.version }))).toMatchObject({ code: 'version_conflict' });
  });
});

describe('authorisation', () => {
  it('authorises the requisition and frees its Slots when the case is approved', async () => {
    const world = await recruitingWorld();
    const detail = await authorised(world);
    expect(detail).toMatchObject({ state: 'authorised', authorisation: { means: 'approval', revision: 1 }, slots: { live: 3, free: 3, pending: 0 } });
    const events = await world.t.db.select().from(recruitingSlotEvent).where(eq(recruitingSlotEvent.organizationId, world.t.organization.id));
    expect(events.map(event => event.kind)).toEqual(['authorised', 'authorised', 'authorised']);
    await expectImmutable(world.t, recruitingSlotEvent);
  });

  it('returns a requisition to its requester, who edits and submits it again', async () => {
    const world = await recruitingWorld();
    const draft = await draftRequisition(world.manager.ctx, operatorsTerms(world));
    await submitRequisition(world.manager.ctx, { id: draft.id }, { expectedVersion: draft.version });
    await approve(world, 'returned');
    const returned = await requisition(world.manager.ctx, { id: draft.id });
    expect(returned.state).toBe('returned');
    expect(returned.actions).toEqual(expect.arrayContaining(['edit', 'submit']));
    const edited = await draftRequisition(world.manager.ctx, { ...operatorsTerms(world, { budgetMax: '2400.00' }), id: draft.id }, { expectedVersion: returned.version });
    await submitRequisition(world.manager.ctx, { id: draft.id }, { expectedVersion: edited.version });
    await approve(world);
    expect((await requisition(world.manager.ctx, { id: draft.id })).state).toBe('authorised');
  });

  it('is authorised directly by a recruiter when approval is not required, and only then', async () => {
    const world = await recruitingWorld();
    const draft = await draftRequisition(world.recruiter.ctx, operatorsTerms(world));
    expect(await failure(authoriseRequisitionDirectly(world.recruiter.ctx, { id: draft.id }, { expectedVersion: draft.version }))).toEqual({ code: 'domain_rule_violated', rule: 'approval_required' });
    await saveSettings(world.t.ctx, { requisitionApproval: 'not_required' }, { expectedVersion: 0 });
    const done = await authoriseRequisitionDirectly(world.recruiter.ctx, { id: draft.id }, { expectedVersion: draft.version });
    expect(done.state).toBe('authorised');
    expect((await requisition(world.recruiter.ctx, { id: draft.id })).authorisation).toMatchObject({ means: 'direct', revision: 1 });
    expect(await failure(authoriseRequisitionDirectly(world.manager.ctx, { id: draft.id }))).toMatchObject({ code: 'no_permission' });
  });
});

describe('amendments', () => {
  it('takes effect at once for fewer Slots, and goes back to approval for more, with the authorised terms in force meanwhile', async () => {
    const world = await recruitingWorld();
    const before = await authorised(world);
    const fewer = await amendRequisition(world.recruiter.ctx, { ...operatorsTerms(world, { slots: 2 }), id: before.id, reason: 'Um posto foi suprimido' }, { expectedVersion: before.version });
    expect(fewer).toMatchObject({ state: 'authorised', pendingRevision: null });
    expect((await requisition(world.recruiter.ctx, { id: before.id })).slots).toMatchObject({ live: 2, free: 2, withdrawn: 1 });
    const more = await amendRequisition(world.recruiter.ctx, { ...operatorsTerms(world, { slots: 5, budgetMax: '2800.00' }), id: before.id, reason: 'Segundo turno aprovado' }, { expectedVersion: fewer.version });
    expect(more).toMatchObject({ state: 'authorised', pendingRevision: 3 });
    const waiting = await requisition(world.recruiter.ctx, { id: before.id });
    expect(waiting.slots).toMatchObject({ free: 2, pending: 3 });
    expect(waiting.budget).toMatchObject({ max: '2600.00' });
    expect(waiting.pendingAmendment).toMatchObject({ revision: 3, materialChanges: ['slots_added', 'budget_ceiling'] });
    await approve(world);
    const after = await requisition(world.recruiter.ctx, { id: before.id });
    expect(after).toMatchObject({ state: 'authorised', pendingAmendment: null, budget: { max: '2800.00' }, slots: { live: 5, free: 5 }, authorisation: { revision: 3 } });
  });

  it('drops a rejected amendment and keeps the authorised terms', async () => {
    const world = await recruitingWorld();
    const before = await authorised(world);
    await amendRequisition(world.recruiter.ctx, { ...operatorsTerms(world, { slots: 6 }), id: before.id, reason: 'Ampliação' }, { expectedVersion: before.version });
    await approve(world, 'rejected');
    expect((await requisition(world.recruiter.ctx, { id: before.id }))).toMatchObject({ state: 'authorised', pendingAmendment: null, slots: { live: 3, free: 3 } });
  });

  it('needs a reason', async () => {
    const world = await recruitingWorld();
    const before = await authorised(world);
    expect(await failure(amendRequisition(world.recruiter.ctx, { ...operatorsTerms(world), id: before.id, reason: ' ' }))).toEqual({ code: 'invalid_input', rule: 'reason_required' });
  });
});

describe('freezing, cancelling and Slots', () => {
  it('freezes and unfreezes; a frozen requisition reserves no Slot', async () => {
    const world = await recruitingWorld();
    const before = await authorised(world);
    const frozen = await freezeRequisition(world.recruiter.ctx, { id: before.id, reason: 'Orçamento em revisão' }, { expectedVersion: before.version });
    expect(await failure(reserveForTest(world.recruiter.ctx, { requisitionId: before.id, offerId: '00000000-0000-7000-8000-000000000001' as Id })))
      .toEqual({ code: 'domain_rule_violated', rule: 'requisition_frozen' });
    const thawed = await unfreezeRequisition(world.recruiter.ctx, { id: before.id }, { expectedVersion: frozen.version });
    expect(thawed.state).toBe('authorised');
    expect((await requisition(world.recruiter.ctx, { id: before.id })).frozen).toBe(false);
  });

  it('cancels by withdrawing the free Slots, refused while an offer holds one', async () => {
    const world = await recruitingWorld();
    const before = await authorised(world);
    await reserveForTest(world.recruiter.ctx, { requisitionId: before.id, offerId: '00000000-0000-7000-8000-000000000002' as Id });
    const reserved = await requisition(world.recruiter.ctx, { id: before.id });
    expect(reserved.slots).toMatchObject({ free: 2, reserved: 1 });
    expect(await failure(cancelRequisition(world.recruiter.ctx, { id: before.id, reason: 'Projeto adiado' }))).toEqual({ code: 'domain_rule_violated', rule: 'slot_reserved' });
    const other = await authorised(world, { title: 'Operadores do segundo turno' });
    const cancelled = await cancelRequisition(world.recruiter.ctx, { id: other.id, reason: 'Projeto adiado' }, { expectedVersion: other.version });
    expect(cancelled.state).toBe('cancelled');
    expect((await requisition(world.recruiter.ctx, { id: other.id })).slots).toMatchObject({ live: 0, withdrawn: 3 });
  });
});

describe('who sees requisitions', () => {
  it('filters the list by the actor\'s Grants, and shows a manager only their own', async () => {
    const world = await recruitingWorld();
    const inPlant = await draftRequisition(world.manager.ctx, operatorsTerms(world));
    const elsewhere = await draftRequisition(world.t.ctx, operatorsTerms(world, { legalEntityId: world.other, title: 'Outra empresa' }));
    expect((await requisitions(world.recruiter.ctx, {})).map(item => item.id)).toEqual([inPlant.id]);
    expect((await requisitions(world.t.ctx, {})).map(item => item.id).sort()).toEqual([inPlant.id, elsewhere.id].sort());
    const salesOnly = await world.t.asUser({ id: 'sales-recruiter' }, { permissions: 'all' });
    await grantFor(world.t, salesOnly, { capabilities: ['huvela.recruiting.view'], unitIds: [world.units.sales] });
    expect(await requisitions(salesOnly.ctx, {})).toEqual([]);
    expect((await myRequisitions(world.salesManager.ctx, {})).requested).toEqual([]);
    expect(await failure(requisition(world.salesManager.ctx, { id: inPlant.id }))).toMatchObject({ code: 'not_found' });
  });

  it('shows the relationship a replacement replaces only to whom the access module lets read it', async () => {
    const world = await recruitingWorld();
    const draft = await draftRequisition(world.manager.ctx, operatorsTerms(world, { kind: 'replacement', slots: 1, replacesRelationshipIds: [world.joao.relationshipId] }));
    const forManager = await requisition(world.manager.ctx, { id: draft.id });
    expect(forManager.slotLines[0]!.replaces).toMatchObject({ relationshipId: world.joao.relationshipId, person: { name: 'João Operador' } });
    const viewer = await world.t.asUser({ id: 'viewer' }, { permissions: 'all' });
    await grantFor(world.t, viewer, { capabilities: ['huvela.recruiting.view'], dataClasses: ['directory'], legalEntityIds: [world.le] });
    expect((await requisition(viewer.ctx, { id: draft.id })).slotLines[0]!.replaces).toBe('hidden');
    expect(await failure(draftRequisition(world.salesManager.ctx, { ...operatorsTerms(world, { unitId: world.units.sales, kind: 'replacement', slots: 1, replacesRelationshipIds: [world.joao.relationshipId] }) })))
      .toMatchObject({ code: 'no_access' });
  });
});

/** A replacement requisition at the subject's Legal Entity, naming the subject's relationship. */
async function replacementFor(t: TestContext, subject: { legalEntityId: Id; relationshipId: Id }) {
  await ensureDefaults(t.ctx);
  const unit = await saveUnit(t.ctx, { name: 'Unidade de teste', parentId: null, typeCode: 'company', validFrom: START });
  const job = await saveJob(t.ctx, { code: 'JOB-TESTE', title: 'Cargo de teste', validFrom: START });
  return draftRequisition(t.ctx, {
    title: 'Substituição',
    legalEntityId: subject.legalEntityId,
    unitId: unit.id,
    jobId: job.id,
    kind: 'replacement',
    slots: 1,
    replacesRelationshipIds: [subject.relationshipId],
  });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/recruiting/requisitions/[id]',
  route: requisitionRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Pessoa Substituída', legalEntityId: legalEntityId!, start: START });
    const draft = await replacementFor(t, { legalEntityId: legalEntityId!, relationshipId: subject.relationshipId });
    return { params: { id: draft.id } };
  },
  population: {
    capability: 'huvela.recruiting.view',
    arrange: async (t, subject) => {
      const draft = await replacementFor(t, subject);
      return { request: { params: { id: draft.id } }, markers: [subject.relationshipId] };
    },
  },
});
