/**
 * Operation group `relationships/core` of the `people` area through its entry point: drafting and
 * confirming relationships (a direct HR hire), cancelling a pre-hire, the Registration Number, the
 * primary Identifier rule, the stable reads (`status`, `traits`, `facts`, roles), the viewer-aware
 * absence overlay behind `status().away` (a fake stands in for time off), the fact-group registry
 * and the Movement core, Period Impacts of a retroactive start, immutability of applied Movements,
 * due work, the Processing Registry, the demo part, and the access cases as data that other people
 * tests copy: a Grant over one Legal Entity, a manager's population, a Person with two
 * relationships of whom the viewer may see one, a cancelled relationship, removal of `employment`,
 * a write about oneself.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addIdentifier, cancelRelationship, changePeopleSetting, changeWorkContact, confirmRelationship, correctRegistrationNumber, createPerson, draftRelationship,
  employmentOf, facts, listPeople, peopleSettings, relationshipsOf, roles, status, statuses, traits,
} from '../../../server/areas/people';
import { type AbsenceRef, factGroup, registerAbsenceOverlay, registerFactGroup } from '../../../server/areas/people/ports';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { privacy } from '../../../server/areas/people/relationships/core/privacy';
import { peopleMovement, peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import { genericPeopleRelationship } from '../../../server/packs/generic/people';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { registerProcessingDeclarations, retentionStateOf } from '../../../server/kernel/privacy';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import employmentRoute from '../../../server/api/huvela/ui/people/persons/[personId]/employment.get';
import draftRoute from '../../../server/api/huvela/ui/people/relationships.post';
import confirmRoute from '../../../server/api/huvela/ui/people/relationships/[relationshipId]/confirm.post';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities,
} from '../../support';
import { placementFacts } from './placement';

const day = (text: string) => LocalDate.parse(text);
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];
const ana = { legalName: 'Ana Ribeiro Costa', givenNames: 'Ana', familyNames: 'Ribeiro Costa', birthDate: day('1990-05-02') };

/** The test user, with an Organization-wide Grant of the people capabilities and every class, and two Legal Entities. */
async function specialist(): Promise<{ t: TestContext; first: Id; second: Id }> {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: PEOPLE });
  const [first, second] = await testLegalEntities(t, 2);
  return { t, first: first!, second: second! };
}

async function person(t: TestContext, values = ana): Promise<Id> {
  return (await createPerson(t.ctx, { civilIdentity: values })).id;
}

/** Drafts and confirms an employee relationship, returning its id. */
async function hire(t: TestContext, input: { personId: Id; legalEntityId: Id; start: string; registrationNumber?: string }): Promise<Id> {
  const drafted = await draftRelationship(t.ctx, {
    personId: input.personId, legalEntityId: input.legalEntityId, kind: 'employee', start: day(input.start), contractTerms: { contractType: 'indefinite', weeklyHours: 40 },
    facts: await placementFacts(t, input.legalEntityId),
  });
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id, registrationNumber: input.registrationNumber ?? null }, { expectedVersion: drafted.relationship.version });
  return drafted.relationship.id;
}

/** A database statement the immutability trigger refuses (the driver wraps the database's message). */
async function refusedAsImmutable(statement: PromiseLike<unknown>): Promise<void> {
  const error = await Promise.resolve(statement).then(() => null, (failure: unknown) => failure);
  expect(error, 'the statement was refused').not.toBeNull();
  expect(String((error as { cause?: unknown }).cause ?? error)).toMatch(/applied Movement is refused: it is immutable/);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('drafting and confirming a relationship (a direct HR hire)', () => {
  it('drafts with the hire Movement, then confirms a future start: pre-hire before it, active from it by the date alone', async () => {
    const { t, first } = await specialist();
    const personId = await person(t);
    const placed = await placementFacts(t, first);
    const drafted = await expectAuditEvent(t, { action: 'people.relationship.drafted', subject: { kind: 'employment_relationship', personId } },
      () => draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: { contractType: 'indefinite', weeklyHours: '44.0' }, workEmail: 'Ana.Costa@taruvel.example', facts: placed }));
    expect(drafted).toMatchObject({ relationship: { recordState: 'draft', registrationNumber: null, start: '2026-12-01', workEmail: 'ana.costa@taruvel.example', version: 1 }, findings: [], pack: 'generic', recordsOnly: true });
    expect(drafted.review.statutory).toBe('unsupported');
    const id = drafted.relationship.id;
    expect((await status(t.ctx, { relationshipId: id, date: day('2026-12-05') })).state).toBe('pre_hire');
    expect((await facts(t.ctx, { relationshipId: id, date: day('2026-12-05') })).groups.status).toMatchObject({ state: 'unknown', knownFrom: null });

    const confirmed = await expectAuditEvent(t, { action: 'people.relationship.confirmed', subject: { kind: 'employment_relationship', id } },
      () => confirmRelationship(t.ctx, { relationshipId: id }, { expectedVersion: 1 }));
    expect(confirmed.relationship).toMatchObject({ recordState: 'confirmed', registrationNumber: '000001', version: 2 });
    expect(await status(t.ctx, { relationshipId: id, date: day('2026-11-30') })).toMatchObject({ state: 'pre_hire', from: null, to: '2026-11-30', away: null });
    expect(await status(t.ctx, { relationshipId: id, date: day('2026-12-01') })).toMatchObject({ state: 'active', from: '2026-12-01', to: null });
    const known = await facts(t.ctx, { relationshipId: id, date: day('2027-01-10') });
    expect(known).toMatchObject({ personId, legalEntityId: first, registrationNumber: '000001', groups: { status: { state: 'known', value: { status: 'active' } }, contract_terms: { state: 'known', value: { workerCategory: 'employee', contractType: 'indefinite', weeklyHours: '44' } } } });
    expect(known.revisions.status).toBe((known.groups.status as { id: Id }).id);
    expect(await traits(t.ctx, { relationshipId: id, date: day('2027-01-10') })).toMatchObject({ kind: 'employee', category: 'employee', onPayroll: true, mayManage: true });

    const events = await t.db.select().from(outboxEvent).where(eq(outboxEvent.organizationId, t.organization.id));
    expect(events.map(event => event.type)).toEqual(expect.arrayContaining(['people.relationship.confirmed.v1', 'people.movement.applied.v1']));
    const applied = events.find(event => event.type === 'people.movement.applied.v1')!;
    expect(applied.data).toMatchObject({ relationshipId: id, type: 'hire', reasonClass: null, effectiveDate: '2026-12-01', correctsMovementId: null, batchId: null });
    expect((applied.data as { factGroups: string[] }).factGroups).toEqual(expect.arrayContaining(['status', 'contract_terms', 'work_setting', 'assignment', 'cost_allocation', 'reporting_line', 'worktime.arrangement']));
    expect(JSON.stringify(events)).not.toContain('Ana');
    expect(await roles(t.ctx, { personId, date: day('2026-11-20') })).toEqual(['worker']);
  });

  it('confirms a past start and raises a Period Impact against a period locked with the draft\'s unknown status', async () => {
    const { t, first } = await specialist();
    const payroll = definePeriodOwner({ owner: 'test-payroll-34', reopenPermission: 'huvela.test_payroll_34.reopen' });
    const drafted = await draftRelationship(t.ctx, { personId: await person(t), legalEntityId: first, kind: 'employee', start: day('2026-09-15'), contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, first) });
    const read = await facts(t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-10-15') });
    const reading = read.groups.status!;
    if (reading.state === 'not_applicable') throw new Error('status always applies');
    const lock = await payroll.lock(t.ctx, { kind: 'competence', from: day('2026-10-01'), to: day('2026-11-01'), artifact: { kind: 'test_payroll_run', id: drafted.relationship.id }, uses: [reading] });
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
    expect(await payroll.impacts(t.ctx, { lockId: lock.id })).toEqual([expect.objectContaining({ timeline: 'people.relationship_status', subjectId: drafted.relationship.id, touched: { from: '2026-09-15', to: null }, write: 'change' })]);
    expect((await status(t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-10-01') })).state).toBe('active');
  });

  it('gives a second relationship of the same Person in another Legal Entity its own number and series', async () => {
    const { t, first, second } = await specialist();
    const personId = await person(t);
    const one = await hire(t, { personId, legalEntityId: first, start: '2024-02-01' });
    const two = await hire(t, { personId, legalEntityId: second, start: '2025-03-01' });
    expect((await relationshipsOf(t.ctx, { personId })).map(item => [item.id, item.legalEntityId, item.registrationNumber, item.recordState])).toEqual([
      [one, first, '000001', 'confirmed'],
      [two, second, '000001', 'confirmed'],
    ]);
    expect((await employmentOf(t.ctx, { personId })).relationships.map(item => item.id)).toEqual([one, two]);
  });
});

describe('the Registration Number', () => {
  it('is unique per Legal Entity, continues above a typed number, and follows the Organization\'s format', async () => {
    const { t, first, second } = await specialist();
    await hire(t, { personId: await person(t), legalEntityId: first, start: '2025-01-02', registrationNumber: '000500' });
    const next = await hire(t, { personId: await person(t, { ...ana, legalName: 'Bruno Lima' }), legalEntityId: first, start: '2025-01-02' });
    expect((await relationshipsOf(t.ctx, { personId: (await t.db.select().from(peopleRelationship).where(eq(peopleRelationship.id, next)))[0]!.personId }))[0]!.registrationNumber).toBe('000501');
    const third = await draftRelationship(t.ctx, { personId: await person(t, { ...ana, legalName: 'Carla Dias' }), legalEntityId: first, kind: 'employee', start: day('2025-01-02'), contractTerms: {}, facts: await placementFacts(t, first) });
    await expect(confirmRelationship(t.ctx, { relationshipId: third.relationship.id, registrationNumber: '000500' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'registration_number_taken', issues: [{ path: ['registrationNumber'] }] } });
    await hire(t, { personId: await person(t, { ...ana, legalName: 'Davi Souza' }), legalEntityId: second, start: '2025-01-02', registrationNumber: '000500' });

    const [formats] = (await peopleSettings(t.ctx, {})).filter(item => item.key === 'relationships-core.registration_formats');
    await changePeopleSetting(t.ctx, { key: 'relationships-core.registration_formats', value: { [second]: 'M-{seq:4}' } }, { expectedVersion: formats!.version });
    const formatted = await hire(t, { personId: await person(t, { ...ana, legalName: 'Elisa Prado' }), legalEntityId: second, start: '2025-01-02' });
    expect((await t.db.select().from(peopleRelationship).where(eq(peopleRelationship.id, formatted)))[0]!.registrationNumber).toBe('M-0501');
  });

  it('cannot be changed by any ordinary command, and the database refuses a second holder in the Legal Entity', async () => {
    const { t, first } = await specialist();
    const id = await hire(t, { personId: await person(t), legalEntityId: first, start: '2025-01-02' });
    const changed = await changeWorkContact(t.ctx, { relationshipId: id, workPhone: '+351 210 000 000', registrationNumber: '999' } as never, { expectedVersion: 2 });
    expect(changed).toMatchObject({ registrationNumber: '000001', workPhone: '+351 210 000 000', version: 3 });
    const other = await hire(t, { personId: await person(t, { ...ana, legalName: 'Bruno Lima' }), legalEntityId: first, start: '2025-01-02' });
    await expect(t.db.update(peopleRelationship).set({ registrationNumber: '000001' }).where(eq(peopleRelationship.id, other))).rejects.toThrow();
  });

  it('is corrected with its own Permission and a reason, unless the pack vetoes it', async () => {
    const { t, first } = await specialist();
    const id = await hire(t, { personId: await person(t), legalEntityId: first, start: '2025-01-02' });
    const clerk = await t.asUser({ id: 'clerk' }, { permissions: ['huvela.people.view', 'huvela.people.manage'] });
    await grantFor(t, clerk, { capabilities: PEOPLE });
    await expect(correctRegistrationNumber(clerk.ctx, { relationshipId: id, registrationNumber: '000777', reason: 'Typed wrong' }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(correctRegistrationNumber(t.ctx, { relationshipId: id, registrationNumber: '000777', reason: ' ' }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });

    const veto = vi.spyOn(genericPeopleRelationship.implementation, 'vetoNumberCorrection').mockReturnValue({ veto: true, labelKey: 'huvela.pack.test.transmitted', used: [] });
    await expect(correctRegistrationNumber(t.ctx, { relationshipId: id, registrationNumber: '000777', reason: 'Typed wrong' }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'number_correction_vetoed' } });
    veto.mockRestore();

    const corrected = await expectAuditEvent(t, {
      action: 'people.relationship.registration_number_corrected',
      subject: { kind: 'employment_relationship', id },
      changed: [{ field: 'people_relationship.registration_number', from: '000001', to: '000777' }],
    }, () => correctRegistrationNumber(t.ctx, { relationshipId: id, registrationNumber: '000777', reason: 'Typed wrong' }, { expectedVersion: 2 }));
    expect(corrected).toMatchObject({ registrationNumber: '000777', version: 3 });
    const next = await hire(t, { personId: await person(t, { ...ana, legalName: 'Bruno Lima' }), legalEntityId: first, start: '2025-01-02' });
    expect((await t.db.select().from(peopleRelationship).where(eq(peopleRelationship.id, next)))[0]!.registrationNumber).toBe('000778');
  });
});

describe('confirmation rules and typed errors', () => {
  it('refuses a confirmation while the Person lacks the primary Identifier', async () => {
    const { t, first } = await specialist();
    const [scheme] = (await peopleSettings(t.ctx, {})).filter(item => item.key === 'identity-persons.primary_scheme');
    await changePeopleSetting(t.ctx, { key: 'identity-persons.primary_scheme', value: 'tax_id' }, { expectedVersion: scheme!.version });
    const personId = await person(t);
    const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, first) });
    await expect(confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'primary_identifier_required' }, params: { schemes: 'tax_id' } });
    expect((await relationshipsOf(t.ctx, { personId }))[0]).toMatchObject({ recordState: 'draft', registrationNumber: null });
    await addIdentifier(t.ctx, { personId, scheme: 'tax_id', issuingCountry: 'PT', value: '123456789' });
    await expect(confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 })).resolves.toMatchObject({ relationship: { recordState: 'confirmed' } });
  });

  it('gives typed errors: an unknown category, a fixed term without an end, a draft with findings, a stale version', async () => {
    const { t, first } = await specialist();
    const personId = await person(t);
    await expect(draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: { category: 'apprentice' } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_category', issues: [{ path: ['category'] }] } });
    await expect(draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), workEmail: 'not-an-address' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'work_email' } });

    const fixed = await draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'intern', start: day('2026-12-01'), contractTerms: { contractType: 'fixed_term' }, facts: await placementFacts(t, first) });
    expect(fixed.findings).toEqual([expect.objectContaining({ severity: 'error', group: 'contract_terms', field: ['plannedEnd'], labelKey: 'huvela.people.relationships_core.errors.planned_end_required' })]);
    await expect(confirmRelationship(t.ctx, { relationshipId: fixed.relationship.id }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'hire_has_findings', issues: [{ path: ['contract_terms', 'plannedEnd'] }] } });

    const missing = await draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), facts: await placementFacts(t, first) });
    expect(missing.findings).toEqual([expect.objectContaining({ group: 'contract_terms', labelKey: 'huvela.people.relationships_core.errors.group_required' })]);

    const good = await draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'officer', start: day('2026-12-01'), contractTerms: {}, facts: await placementFacts(t, first) });
    await expect(confirmRelationship(t.ctx, { relationshipId: good.relationship.id }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
    await confirmRelationship(t.ctx, { relationshipId: good.relationship.id }, { expectedVersion: 1 });
    await expect(confirmRelationship(t.ctx, { relationshipId: good.relationship.id }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'not_a_draft' } });
    expect(await traits(t.ctx, { relationshipId: good.relationship.id, date: day('2027-01-01') })).toMatchObject({ kind: 'officer', tracksTime: false, accruesLeave: false, mayManage: true });
  });
});

describe('cancelling a relationship that has not started', () => {
  it('cancels a confirmed pre-hire, closes its hire Movement, tells the pack\'s filing area and ends the record\'s purpose', async () => {
    const { t, first } = await specialist();
    const unregister = registerProcessingDeclarations(privacy.map(declaration => ({ module: 'people', declaration })) as never);
    try {
      const personId = await person(t);
      const id = await hire(t, { personId, legalEntityId: first, start: '2026-12-10' });
      const cancelled = await expectAuditEvent(t, { action: 'people.relationship.cancelled', subject: { kind: 'employment_relationship', id } },
        () => cancelRelationship(t.ctx, { relationshipId: id, reason: 'Did not join' }, { expectedVersion: 2 }));
      expect(cancelled).toMatchObject({ recordState: 'cancelled', registrationNumber: '000001', version: 3 });
      expect((await status(t.ctx, { relationshipId: id, date: day('2026-12-20') })).state).toBe('cancelled');
      const [movement] = await t.db.select().from(peopleMovement).where(eq(peopleMovement.relationshipId, id));
      expect(movement!.state).toBe('cancelled');
      const [event] = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'people.relationship.cancelled.v1')));
      expect(event!.data).toMatchObject({ relationshipId: id, wasConfirmed: true });
      const retention = defineQuery('test.retention34', async ctx => retentionStateOf(ctx, { activity: 'people.personnel_record', legalEntityId: first, personId }));
      expect((await retention(t.ctx, {})).state).toBe('retained_restricted');
      expect(await roles(t.ctx, { personId, date: day('2026-12-20') })).toEqual([]);
    }
    finally {
      unregister();
    }
  });

  it('withdraws a draft\'s Movement, and refuses a relationship that started or a missing reason', async () => {
    const { t, first } = await specialist();
    const drafted = await draftRelationship(t.ctx, { personId: await person(t), legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: await placementFacts(t, first) });
    await expect(cancelRelationship(t.ctx, { relationshipId: drafted.relationship.id, reason: '' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'invalid_input' });
    await cancelRelationship(t.ctx, { relationshipId: drafted.relationship.id, reason: 'Wrong entity' }, { expectedVersion: 1 });
    const [movement] = await t.db.select().from(peopleMovement).where(eq(peopleMovement.relationshipId, drafted.relationship.id));
    expect(movement!.state).toBe('withdrawn');
    const started = await hire(t, { personId: await person(t, { ...ana, legalName: 'Bruno Lima' }), legalEntityId: first, start: '2026-01-05' });
    await expect(cancelRelationship(t.ctx, { relationshipId: started, reason: 'Late' }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'already_started' } });
  });
});

describe('the fact-group registry and the Movement core', () => {
  it('requires a registered group of a hire and writes it in the same transaction; a group not registered is not required', async () => {
    const { t, first } = await specialist();
    const written: { relationshipId: Id; movementId: Id; value: unknown }[] = [];
    let failing = false;
    // A group of the hire's row that is not registered: the Working-time Arrangement's code, with
    // worktime's own group taken out of the registry for the test and put back after it.
    const arrangement = factGroup('worktime.arrangement');
    if (arrangement) registerFactGroup(arrangement)();
    const unregister = registerFactGroup<{ amount: string }>({
      id: 'worktime.arrangement',
      dataClass: 'compensation',
      labelKey: 'test.schedule',
      calledFor: traitsOf => traitsOf.onPayroll,
      async validate(_ctx, { proposed }) {
        const amount = (proposed as { amount?: string } | undefined)?.amount;
        return { value: { amount: amount ?? '' }, issues: amount ? [] : [{ field: ['amount'], labelKey: 'test.amount_required' }] };
      },
      async apply(_ctx, input) {
        if (failing) throw new Error('pay store unavailable');
        const movementId = input.origin.movementId ?? input.relationshipId;
        written.push({ relationshipId: input.relationshipId, movementId, value: input.value });
        return { rowId: movementId };
      },
      async read() {
        return new Map();
      },
      preview: () => [],
    });
    try {
      const personId = await person(t);
      const placed = await placementFacts(t, first);
      delete placed['worktime.arrangement'];
      const without = await draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: placed });
      expect(without.findings).toEqual([expect.objectContaining({ group: 'worktime.arrangement', labelKey: 'huvela.people.relationships_core.errors.group_required' })]);

      const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: { ...placed, 'worktime.arrangement': { amount: '5000.00' } } });
      expect(drafted.findings).toEqual([]);
      failing = true;
      await expect(confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 })).rejects.toThrow('pay store unavailable');
      expect((await facts(t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-12-02'), groups: ['status'] })).groups.status).toMatchObject({ state: 'unknown' });
      failing = false;
      const confirmed = await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
      expect(written).toEqual([{ relationshipId: drafted.relationship.id, movementId: confirmed.movementId, value: { amount: '5000.00' } }]);
    }
    finally {
      unregister();
      if (arrangement) registerFactGroup(arrangement);
    }
    const after = await draftRelationship(t.ctx, { personId: await person(t, { ...ana, legalName: 'Bruno Lima' }), legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: await placementFacts(t, first) });
    expect(after.findings).toEqual([]);
  });

  it('refuses any update or delete of an applied Movement in the database, but the move to cancelled', async () => {
    const { t, first } = await specialist();
    const id = await hire(t, { personId: await person(t), legalEntityId: first, start: '2026-12-10' });
    const [movement] = await t.db.select().from(peopleMovement).where(eq(peopleMovement.relationshipId, id));
    expect(movement!.state).toBe('applied');
    await refusedAsImmutable(t.db.update(peopleMovement).set({ reasonCode: 'merit' }).where(eq(peopleMovement.id, movement!.id)));
    await refusedAsImmutable(t.db.delete(peopleMovement).where(eq(peopleMovement.id, movement!.id)));
    await refusedAsImmutable(t.db.update(peopleMovement).set({ state: 'cancelled', effectiveDate: day('2027-01-01') }).where(eq(peopleMovement.id, movement!.id)));
    await t.db.update(peopleMovement).set({ state: 'cancelled', version: movement!.version + 1 }).where(eq(peopleMovement.id, movement!.id));
  });
});

describe('due work', () => {
  it('watches a draft\'s start and stops at confirmation; watches a fixed term\'s end', async () => {
    const { t, first } = await specialist();
    const drafted = await draftRelationship(t.ctx, { personId: await person(t), legalEntityId: first, kind: 'intern', start: day('2026-12-01'), contractTerms: { contractType: 'fixed_term', plannedEnd: day('2027-05-31') }, facts: await placementFacts(t, first) });
    const work = async () => t.db.select({ kind: dueWork.kind, key: dueWork.idempotencyKey, status: dueWork.status }).from(dueWork).where(eq(dueWork.organizationId, t.organization.id));
    expect(await work()).toEqual([{ kind: 'people.startUnconfirmed', key: `start-unconfirmed:${drafted.relationship.id}`, status: 'scheduled' }]);
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
    expect(await work()).toEqual(expect.arrayContaining([
      { kind: 'people.startUnconfirmed', key: `start-unconfirmed:${drafted.relationship.id}`, status: 'cancelled' },
      { kind: 'people.termEnding', key: `term-ending:${drafted.relationship.id}`, status: 'scheduled' },
    ]));
  });
});

describe('the people list', () => {
  it('filters by status and Legal Entity, and lists the worklists and columns', async () => {
    const { t, first, second } = await specialist();
    const active = await person(t);
    await hire(t, { personId: active, legalEntityId: first, start: '2025-01-02' });
    const preHire = await person(t, { ...ana, legalName: 'Bruno Lima' });
    await hire(t, { personId: preHire, legalEntityId: second, start: '2026-12-20' });
    const drafted = await person(t, { ...ana, legalName: 'Carla Dias' });
    await draftRelationship(t.ctx, { personId: drafted, legalEntityId: first, kind: 'employee', start: day('2026-11-20'), contractTerms: {}, facts: await placementFacts(t, first) });
    const ending = await person(t, { ...ana, legalName: 'Davi Souza' });
    const intern = await draftRelationship(t.ctx, { personId: ending, legalEntityId: first, kind: 'intern', start: day('2026-03-01'), contractTerms: { contractType: 'fixed_term', plannedEnd: day('2026-12-01') }, facts: await placementFacts(t, first) });
    await confirmRelationship(t.ctx, { relationshipId: intern.relationship.id }, { expectedVersion: 1 });

    const ids = async (input: Parameters<typeof listPeople>[1]) => (await listPeople(t.ctx, input)).items.map(item => item.id).sort();
    expect(await ids({ filters: { 'relationships-core.status': 'active' } })).toEqual([active, ending].sort());
    expect(await ids({ filters: { 'relationships-core.status': 'pre_hire' } })).toEqual([preHire]);
    expect(await ids({ filters: { 'relationships-core.status': 'active,pre_hire' } })).toEqual([active, ending, preHire].sort());
    expect(await ids({ filters: { 'relationships-core.legal_entity': `${second},not-an-id` } })).toEqual([preHire]);
    expect(await ids({ filters: { 'relationships-core.legal_entity': second } })).toEqual([preHire]);
    expect(await ids({ worklist: 'relationships-core.unconfirmed_starts' })).toEqual([drafted]);
    expect(await ids({ worklist: 'relationships-core.terms_ending' })).toEqual([ending]);
    const row = (await listPeople(t.ctx, { filters: { 'relationships-core.legal_entity': second } })).items[0]!;
    expect(row.columns['relationships-core.status']).toEqual([expect.objectContaining({ legalEntityId: second, kind: 'employee', state: 'pre_hire' })]);
  });
});

describe('access cases', () => {
  /** A Person with one relationship in each Legal Entity, and a viewer whose Grant covers only the first. */
  async function twoRelationships() {
    const { t, first, second } = await specialist();
    const personId = await person(t);
    const inside = await hire(t, { personId, legalEntityId: first, start: '2024-01-02' });
    const outside = await hire(t, { personId, legalEntityId: second, start: '2025-01-02' });
    const viewer = await t.asUser({ id: 'viewer-first' }, { permissions: ['huvela.people.view', 'huvela.people.manage'] });
    await grantFor(t, viewer, { capabilities: PEOPLE, legalEntityIds: [first] });
    return { t, first, second, personId, inside, outside, viewer };
  }

  it('a Grant over one Legal Entity reaches the Person through the relationship there, and never reveals or counts the other', async () => {
    const { personId, inside, outside, viewer, second } = await twoRelationships();
    const seen = await employmentOf(viewer.ctx, { personId });
    expect(seen.relationships.map(item => item.id)).toEqual([inside]);
    expect(JSON.stringify(seen)).not.toContain(outside);
    const list = await listPeople(viewer.ctx, {});
    expect(list.items.map(item => item.id)).toEqual([personId]);
    expect(JSON.stringify(list)).not.toContain(outside);
    expect((await listPeople(viewer.ctx, { filters: { 'relationships-core.legal_entity': second } })).total).toBe(0);
    expect((await listPeople(viewer.ctx, { filters: { 'relationships-core.status': 'active' } })).total).toBe(1);
    await expect(confirmRelationship(viewer.ctx, { relationshipId: outside }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'no_access' });
  });

  it('a viewer whose Grant has no Legal Entity of the Person does not reach them at all', async () => {
    const { t, personId } = await twoRelationships();
    const [third] = await testLegalEntities(t, 1);
    const stranger = await t.asUser({ id: 'viewer-third' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, stranger, { capabilities: PEOPLE, legalEntityIds: [third!] });
    expect((await employmentOf(stranger.ctx, { personId })).relationships).toEqual([]);
    expect((await listPeople(stranger.ctx, {})).total).toBe(0);
  });

  it('a manager reaches the relationship that reports to them, not another one of the same Person', async () => {
    const { t, first, personId, inside, outside } = await twoRelationships();
    const boss = await person(t, { ...ana, legalName: 'Marta Chefe' });
    const bossRelationship = await hire(t, { personId: boss, legalEntityId: first, start: '2020-01-02' });
    t.people.addPerson({ personId: boss, name: 'Marta Chefe' });
    t.people.addRelationship({ relationshipId: bossRelationship, personId: boss, legalEntityId: first, start: day('2020-01-02') });
    t.people.addPerson({ personId, name: 'Ana Costa' });
    t.people.addRelationship({ relationshipId: inside, personId, legalEntityId: first, start: day('2024-01-02'), managerId: bossRelationship });
    const manager = await t.asUser({ id: 'manager' }, { permissions: ['huvela.people.view'] });
    await linkFor(t, manager, boss);
    const seen = await employmentOf(manager.ctx, { personId });
    expect(seen.relationships.map(item => item.id)).toEqual([inside]);
    expect(seen.relationships[0]!.employment).toMatchObject({ kind: 'employee', state: 'active' });
    expect(JSON.stringify(seen)).not.toContain(outside);
  });

  it('a viewer without employment gets the work contact and no contract fact', async () => {
    const { t, first } = await specialist();
    const personId = await person(t);
    const id = await hire(t, { personId, legalEntityId: first, start: '2024-01-02' });
    await changeWorkContact(t.ctx, { relationshipId: id, workEmail: 'ana@taruvel.example' }, { expectedVersion: 2 });
    const directory = await t.asUser({ id: 'viewer-directory' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, directory, { capabilities: PEOPLE, dataClasses: ['directory', 'personal_identity'] });
    const seen = await employmentOf(directory.ctx, { personId });
    expect(seen.relationships).toEqual([expect.objectContaining({ id, workEmail: 'ana@taruvel.example', employment: null })]);
    expect(JSON.stringify(seen)).not.toContain('000001');
  });

  it('a cancelled relationship stays in HR\'s population, marked cancelled', async () => {
    const { t, first } = await specialist();
    const personId = await person(t);
    const id = await hire(t, { personId, legalEntityId: first, start: '2026-12-10' });
    await cancelRelationship(t.ctx, { relationshipId: id, reason: 'Did not join' }, { expectedVersion: 2 });
    const hr = await t.asUser({ id: 'viewer-hr' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, hr, { capabilities: PEOPLE, legalEntityIds: [first] });
    expect((await employmentOf(hr.ctx, { personId })).relationships[0]!.employment).toMatchObject({ recordState: 'cancelled', state: 'cancelled', cancelReason: 'Did not join' });
  });

  it('nobody drafts or confirms a relationship of their own through a Grant', async () => {
    const { t, first } = await specialist();
    const personId = await person(t);
    const self = await t.asUser({ id: 'self-hr' }, { permissions: ['huvela.people.view', 'huvela.people.manage'] });
    await grantFor(t, self, { capabilities: PEOPLE });
    t.people.addPerson({ personId, name: 'Ana Costa' });
    // A worker already (ADR 0081): a linked pre-hire would be refused by their stage before this rule.
    t.people.addRelationship({ personId, legalEntityId: first, start: day('2020-01-02') });
    await linkFor(t, self, personId);
    await expect(draftRelationship(self.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: await placementFacts(t, first) }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.no_self_write' } });
    const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: first, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: await placementFacts(t, first) });
    await expect(confirmRelationship(self.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.no_self_write' } });
  });
});

describe('the absence overlay', () => {
  const unregister: (() => void)[] = [];
  afterEach(() => {
    for (const undo of unregister.splice(0)) undo();
  });

  /** Who asked the overlay, per call, and the ids it was asked about. */
  interface OverlayCall {
    readonly viewer: string;
    readonly relationshipIds: readonly Id[];
    readonly date: LocalDate;
  }

  const viewerOf = (ctx: { actor: { kind: 'user'; userId: string } | { kind: 'machine'; principalId: string } }) =>
    ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;

  /**
   * A fake overlay standing in for time off: a whole-day leave for one relationship and a partial
   * day for another. It labels the leave only for the viewer it trusts, and its objects carry a
   * type code that `people` must not pass on.
   */
  function fakeOverlay(input: { id: string; fullDay: readonly Id[]; partial: readonly Id[]; trusted: string }): OverlayCall[] {
    const calls: OverlayCall[] = [];
    unregister.push(registerAbsenceOverlay({
      id: input.id,
      async away(ctx, query) {
        const viewer = viewerOf(ctx);
        calls.push({ viewer, relationshipIds: [...query.relationshipIds].sort(), date: query.date });
        const answer = new Map<Id, AbsenceRef>();
        const ref = (relationshipId: Id, coverage: AbsenceRef['coverage']): AbsenceRef => Object.assign({
          id: `absence-${relationshipId}` as Id, from: day('2026-11-02'), to: day('2026-11-20'), toIsEstimate: true, coverage,
          label: viewer === input.trusted ? 'medical' : null,
        }, { kind: 'sick_leave' });
        for (const relationshipId of input.fullDay) if (query.relationshipIds.includes(relationshipId)) answer.set(relationshipId, ref(relationshipId, 'full_day'));
        for (const relationshipId of input.partial) if (query.relationshipIds.includes(relationshipId)) answer.set(relationshipId, ref(relationshipId, 'partial'));
        return answer;
      },
    }));
    return calls;
  }

  async function threePeople() {
    const { t, first } = await specialist();
    const onLeave = await hire(t, { personId: await person(t), legalEntityId: first, start: '2025-01-02' });
    const partDay = await hire(t, { personId: await person(t, { ...ana, legalName: 'Bruno Alves', givenNames: 'Bruno', familyNames: 'Alves' }), legalEntityId: first, start: '2025-01-02' });
    const present = await hire(t, { personId: await person(t, { ...ana, legalName: 'Carla Dias', givenNames: 'Carla', familyNames: 'Dias' }), legalEntityId: first, start: '2025-01-02' });
    return { t, first, onLeave, partDay, present };
  }

  it('makes a person away from a full-day reference, not from a partial day, and hands on no type', async () => {
    const { t, onLeave, partDay, present } = await threePeople();
    fakeOverlay({ id: 'test.leaves', fullDay: [onLeave], partial: [partDay], trusted: viewerOf(t.ctx) });
    const away = (await status(t.ctx, { relationshipId: onLeave, date: day('2026-11-10') })).away;
    expect(away).toStrictEqual({ id: `absence-${onLeave}`, from: '2026-11-02', to: '2026-11-20', toIsEstimate: true, coverage: 'full_day', label: 'medical' });
    expect(away).not.toHaveProperty('kind');
    expect((await status(t.ctx, { relationshipId: partDay, date: day('2026-11-10') })).away).toBeNull();
    expect(await status(t.ctx, { relationshipId: present, date: day('2026-11-10') })).toMatchObject({ state: 'active', away: null });
  });

  it('asks the overlay with the viewer\'s context, once per batch, so the label is the viewer\'s', async () => {
    const { t, onLeave, partDay, present } = await threePeople();
    const calls = fakeOverlay({ id: 'test.leaves', fullDay: [onLeave], partial: [partDay], trusted: viewerOf(t.ctx) });
    const colleague = await t.asUser({ id: 'colleague' }, { permissions: ['huvela.people.view'] });
    const date = day('2026-11-10');
    const seenByHr = await statuses(t.ctx, { relationshipIds: [onLeave, partDay, present], date });
    const seenByColleague = await statuses(colleague.ctx, { relationshipIds: [onLeave, partDay, present], date });
    expect(calls).toEqual([
      { viewer: viewerOf(t.ctx), relationshipIds: [onLeave, partDay, present].sort(), date },
      { viewer: 'colleague', relationshipIds: [onLeave, partDay, present].sort(), date },
    ]);
    expect(seenByHr.get(onLeave)?.away?.label).toBe('medical');
    expect(seenByColleague.get(onLeave)?.away).toMatchObject({ coverage: 'full_day', label: null });
    expect(JSON.stringify([...seenByColleague.values()])).not.toContain('sick_leave');
    expect([...seenByColleague.values()].filter(item => item.away !== null).map(item => item.relationshipId)).toEqual([onLeave]);
  });

  it('takes a full-day reference from a later overlay when an earlier one answers only part of the day', async () => {
    const { t, onLeave } = await threePeople();
    fakeOverlay({ id: 'test.hours', fullDay: [], partial: [onLeave], trusted: viewerOf(t.ctx) });
    fakeOverlay({ id: 'test.leaves', fullDay: [onLeave], partial: [], trusted: viewerOf(t.ctx) });
    expect((await status(t.ctx, { relationshipId: onLeave, date: day('2026-11-10') })).away).toMatchObject({ coverage: 'full_day' });
  });

  it('reports nobody away before the relationship starts, and asks no overlay when no relationship is known', async () => {
    const { t, first } = await threePeople();
    const future = await hire(t, { personId: await person(t, { ...ana, legalName: 'Diego Melo', givenNames: 'Diego', familyNames: 'Melo' }), legalEntityId: first, start: '2026-12-01' });
    const calls = fakeOverlay({ id: 'test.leaves', fullDay: [future], partial: [], trusted: viewerOf(t.ctx) });
    expect(await status(t.ctx, { relationshipId: future, date: day('2026-11-10') })).toMatchObject({ state: 'pre_hire', away: null });
    expect((await statuses(t.ctx, { relationshipIds: [newId()], date: day('2026-11-10') })).size).toBe(0);
    expect(calls).toHaveLength(1);
  });
});

describe('the Processing Registry', () => {
  it('declares the personnel record with export and erase handlers', async () => {
    const { t, first } = await specialist();
    const personId = await person(t);
    await hire(t, { personId, legalEntityId: first, start: '2025-01-02' });
    expect(privacy.map(item => [item.activity, item.legalBasis, item.retention, [...item.dataClasses], typeof item.export, typeof item.erase])).toEqual([
      ['people.personnel_record', 'contract', 'labour.records', ['employment', 'directory'], 'function', 'function'],
    ]);
    const exported = defineQuery('test.exportPersonnel', async ctx => privacy[0].export(ctx, personId));
    expect(await exported(t.ctx, {})).toMatchObject([{ registrationNumber: '000001', status: [{ status: 'active' }], contractTerms: [{ workerCategory: 'employee' }], movements: [{ type: 'hire', state: 'applied' }] }]);
  });
});

describe('the demo', () => {
  it('confirms the story\'s relationships of every kind through the entry point, with the named cases, and leaves its hires in preparation drafts', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
      ],
    });
    const rows = await t.db.select().from(peopleRelationship).where(eq(peopleRelationship.organizationId, t.organization.id));
    expect(rows.length).toBeGreaterThanOrEqual(50);
    const bound = bindStory(story, { organizationId: t.organization.id, anchor: day('2026-11-14') });
    const drafts = bound.relationships.filter(item => item.draft).map(item => item.id).sort();
    expect(drafts.length).toBeGreaterThan(0);
    expect(rows.filter(row => row.recordState === 'draft').map(row => row.id).sort()).toEqual(drafts);
    expect(rows.every(row => row.recordState === 'confirmed' || row.recordState === 'draft')).toBe(true);
    // Confirmed employees are numbered everywhere (a draft gets its number at confirmation); the
    // Brazil pack gives interns and officers no employee-series number.
    expect(rows.filter(row => row.kind === 'employee' && row.recordState === 'confirmed').every(row => row.registrationNumber !== null)).toBe(true);
    expect(new Set(rows.map(row => row.kind))).toEqual(new Set(['employee', 'intern', 'officer', 'contractor', 'external_worker']));
    // The contractor and the external workers never hold a number.
    expect(rows.filter(row => row.kind === 'contractor' || row.kind === 'external_worker').map(row => row.registrationNumber)).toEqual([null, null, null, null]);
    const people = new Map<Id, number>();
    for (const row of rows) people.set(row.personId, (people.get(row.personId) ?? 0) + 1);
    expect([...people.values()].filter(count => count > 1)).toHaveLength(1);
    expect(rows.some(row => row.registrationNumber?.startsWith('LG-'))).toBe(true);
    expect(rows.some(row => LocalDate.compare(row.startDate, LocalDate.addDays(day('2026-11-14'), 1)) > 0)).toBe(true);
    const audit = await auditEventsOf(t);
    expect(audit.filter(event => event.action === 'people.relationship.confirmed')).toHaveLength(rows.length - drafts.length);
  }, 120_000);
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/employment',
  route: employmentRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const personId = await person(t);
    await hire(t, { personId, legalEntityId: legalEntityId!, start: '2025-01-02' });
    return { method: 'GET', params: { personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ relationships: [] }),
  population: {
    capability: 'huvela.people.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const personId = await person(t);
      const id = await hire(t, { personId, legalEntityId: subject.legalEntityId, start: '2025-01-02' });
      return { request: { method: 'GET', params: { personId } }, markers: [id] };
    },
  },
  dataClasses: {
    capability: 'huvela.people.view',
    classes: ['employment'],
    fields: ['registrationNumber', 'contractTerms', 'traits'],
    arrange: async (t, subject) => {
      const personId = await person(t);
      await hire(t, { personId, legalEntityId: subject.legalEntityId, start: '2025-01-02' });
      return { request: { method: 'GET', params: { personId } } };
    },
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/relationships',
  route: draftRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { method: 'POST', body: { personId: await person(t), legalEntityId, kind: 'employee', start: '2026-12-01', contractTerms: {} } };
  },
  // The other Organization holds the Permission but neither the Person nor a Grant: nothing is drafted.
  anotherOrganization: response => expect(response.status).toBeGreaterThanOrEqual(403),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/relationships/[relationshipId]/confirm',
  route: confirmRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const drafted = await draftRelationship(t.ctx, { personId: await person(t), legalEntityId: legalEntityId!, kind: 'employee', start: day('2026-12-01'), contractTerms: {}, facts: await placementFacts(t, legalEntityId!) });
    return { method: 'POST', params: { relationshipId: drafted.relationship.id }, body: {} };
  },
});
