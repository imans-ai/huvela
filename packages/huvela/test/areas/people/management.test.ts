/**
 * Operation group `management` of the `people` area through its entry point: Unit Heads and Acting
 * Managers with their access diff, `managerOf` and `reports` over the real placement groups, the
 * graph validity the Reporting Line delegates to (a cycle refused, two edits that together would
 * form one cannot both commit), the event, typed errors, audit events, a version conflict,
 * notifications and due work, the people list's worklist, the people-port adapter behind the access
 * module (the access cases as data), "My team", the Processing Registry and the demo.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appointActing, appointHead, createPerson, draftRelationship, confirmRelationship, endAppointment, listPeople, managerOf, managersByLevel, myTeam,
  peoplePortAdapter, previewAppointment, reports, teamMember, unitManagement,
} from '../../../server/areas/people';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as managementDemo } from '../../../server/areas/people/management/demo';
import { privacy } from '../../../server/areas/people/management/privacy';
import { peopleManagementAppointment, peopleReportingEdge } from '../../../server/areas/people/management/schema';
import { applyMovement, insertMovement, validateMovement } from '../../../server/areas/people/relationships/core/movements';
import { peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import type { MovementType } from '../../../server/areas/people/relationships/core/ports';
import { type AbsenceRef, registerAbsenceOverlay } from '../../../server/areas/people/ports';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { saveUnit } from '../../../server/areas/org';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import { bindStory } from '../../../server/demo/domain/story';
import { story } from '../../../server/demo/story';
import { setSubstitute } from '../../../server/kernel/approvals';
import { createContext, defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { notification } from '../../../server/kernel/notifications/schema';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { type PeoplePort, people } from '../../../server/kernel/people-port';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import teamMemberRoute from '../../../server/api/huvela/ui/people/team/[relationshipId].get';
import teamRoute from '../../../server/api/huvela/ui/people/team.get';
import unitManagementRoute from '../../../server/api/huvela/ui/people/units/[unitId]/management.get';
import headRoute from '../../../server/api/huvela/ui/people/appointments/head.post';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent, testLegalEntities,
} from '../../support';
import { OPENED, placementFacts, placementStructure } from './placement';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];
let names = 0;

/** Serves the people port of every context of `t` from the people area, as the composition root does outside tests. */
function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

async function specialist(): Promise<{ t: TestContext; first: Id; second: Id }> {
  const t = await createTestContext({ permissions: 'all' });
  realPeople(t);
  await grantFor(t, t, { capabilities: PEOPLE });
  const [first, second] = await testLegalEntities(t, 2);
  return { t, first: first!, second: second! };
}

/** A unit under the test structure's root (or under `parentId`). */
async function unit(t: TestContext, name: string, parentId?: Id): Promise<Id> {
  const structure = await placementStructure(t);
  return (await saveUnit(t.ctx, { name, parentId: parentId ?? structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: OPENED })).id;
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/** Drafts and confirms a relationship in a unit (default: the root), in `unit_head` mode unless a manager is named. */
async function hire(t: TestContext, input: { legalEntityId: Id; unitId?: Id; managerId?: Id; start?: string; kind?: 'employee' | 'intern'; dottedLineIds?: Id[] }): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `Bruna Teles ${names}`, givenNames: 'Bruna', familyNames: `Teles ${names}`, birthDate: day('1988-03-04') } })).id;
  const structure = await placementStructure(t);
  const facts = await placementFacts(t, input.legalEntityId, {
    assignment: { unitId: input.unitId ?? structure.unitId, jobId: structure.jobId },
    reporting_line: input.managerId
      ? { mode: 'explicit', managerRelationshipId: input.managerId, dottedLineIds: input.dottedLineIds ?? [] }
      : { mode: 'unit_head', dottedLineIds: input.dottedLineIds ?? [] },
  });
  const contractTerms = input.kind === 'intern' ? { contractType: 'fixed_term' as const, plannedEnd: day('2027-12-31') } : {};
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: input.legalEntityId, kind: input.kind ?? 'employee', start: day(input.start ?? '2024-01-02'), contractTerms, facts });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId };
}

/** Delivers the outbox: the group rebuilds who manages whom after each applied Movement. */
async function settle(t: TestContext): Promise<void> {
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
}

/** A later Movement through the Movement core (the Movement lifecycle is built on the same functions). */
const moveRelationship = defineCommand('test.managementMove36', async (ctx, input: { relationship: Hired; type: MovementType; effectiveDate: LocalDate; changes: Record<string, unknown> }) => {
  const subject = { id: input.relationship.id, personId: input.relationship.personId, legalEntityId: input.relationship.legalEntityId, country: 'PT', kind: 'employee' as const };
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: input.effectiveDate, proposed: input.changes });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) {
    // The check took the organisation-design lock; nothing else was written.
    await recordTestAuditEvent(ctx);
    return { errors };
  }
  const movement = await insertMovement(ctx, { subject, type: input.type, reasonCode: null, effectiveDate: input.effectiveDate, validated });
  await applyMovement(ctx, movement, subject);
  return { errors: [] };
});

const manager = (t: TestContext, relationshipId: Id, date = TODAY) => managerOf(t.ctx, { relationshipId, date });

/**
 * Root (head: boss) with Production (head: lead) and Quality (vacant); a member of each, and a
 * second Legal Entity's analyst in Production.
 */
async function plant() {
  const { t, first, second } = await specialist();
  const root = (await placementStructure(t)).unitId;
  const production = await unit(t, 'Produção');
  const quality = await unit(t, 'Qualidade');
  const boss = await hire(t, { legalEntityId: first });
  const lead = await hire(t, { legalEntityId: first, unitId: production });
  const operator = await hire(t, { legalEntityId: first, unitId: production });
  const analyst = await hire(t, { legalEntityId: first, unitId: quality });
  const abroad = await hire(t, { legalEntityId: second, unitId: production });
  await appointHead(t.ctx, { unitId: root, relationshipId: boss.id, from: day('2024-01-02') });
  await appointHead(t.ctx, { unitId: production, relationshipId: lead.id, from: day('2024-01-02') });
  await settle(t);
  return { t, first, second, root, production, quality, boss, lead, operator, analyst, abroad };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('who manages a relationship', () => {
  it('resolves the unit head, the head\'s own manager, a vacant headship upward and nobody above the root', async () => {
    const { t, boss, lead, operator, analyst } = await plant();
    expect(await manager(t, operator.id)).toEqual({ relationshipId: lead.id, source: 'unit_head', substantiveRelationshipId: lead.id });
    expect(await manager(t, lead.id)).toEqual({ relationshipId: boss.id, source: 'inherited', substantiveRelationshipId: boss.id });
    expect(await manager(t, analyst.id)).toEqual({ relationshipId: boss.id, source: 'inherited', substantiveRelationshipId: boss.id });
    expect(await manager(t, boss.id)).toEqual({ relationshipId: null, source: 'none', substantiveRelationshipId: null });
    expect(await managersByLevel(t.ctx, { relationshipId: operator.id, date: TODAY })).toEqual([
      expect.objectContaining({ relationshipId: lead.id }),
      expect.objectContaining({ relationshipId: boss.id }),
    ]);
    expect(await managerOf(t.ctx, { relationshipId: operator.id, date: day('2023-06-01') })).toMatchObject({ source: 'none' });
  });

  it('follows an explicit line, and gives none (never another manager) once that manager\'s relationship is not in force', async () => {
    const { t, first, lead } = await plant();
    const assistant = await hire(t, { legalEntityId: first, managerId: lead.id });
    expect(await manager(t, assistant.id)).toMatchObject({ relationshipId: lead.id, source: 'explicit' });
    expect(await managerOf(t.ctx, { relationshipId: assistant.id, date: day('2023-12-31') })).toMatchObject({ source: 'none' });
    // A named manager who leaves: nobody manages the report from the next day, and HR is told through the worklist.
    const leaving = await hire(t, { legalEntityId: first });
    const report = await hire(t, { legalEntityId: first, managerId: leaving.id });
    const ended = await moveRelationship(t.ctx, { relationship: leaving, type: 'termination', effectiveDate: day('2026-11-01'), changes: { status: {} } });
    expect(ended.errors).toEqual([]);
    await settle(t);
    expect(await managerOf(t.ctx, { relationshipId: report.id, date: day('2026-10-31') })).toMatchObject({ relationshipId: leaving.id, source: 'explicit' });
    expect(await manager(t, report.id)).toEqual({ relationshipId: null, source: 'none', substantiveRelationshipId: null });
    expect((await listPeople(t.ctx, { worklist: 'management.manager_missing' })).items.map(item => item.id)).toEqual([report.personId]);
  });

  it('lists reports at depth one and at every depth, as ids and as a query predicate', async () => {
    const { t, boss, lead, operator, analyst, abroad } = await plant();
    const direct = await reports(t.ctx, { relationshipId: boss.id, date: TODAY, depth: 1 });
    expect([...direct.ids].sort()).toEqual([lead.id, analyst.id].sort());
    const all = await reports(t.ctx, { relationshipId: boss.id, date: TODAY });
    expect([...all.ids].sort()).toEqual([lead.id, analyst.id, operator.id, abroad.id].sort());
    const viaPredicate = defineQuery('test.reportsWhere36', async (ctx) => {
      const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship).where(all.where(peopleRelationship.id));
      return rows.map(row => row.id).sort();
    });
    expect(await viaPredicate(t.ctx, {})).toEqual([...all.ids].sort());
    const depthOne = defineQuery('test.reportsWhereOne36', async (ctx) => {
      const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship).where(direct.where(peopleRelationship.id));
      return rows.map(row => row.id).sort();
    });
    expect(await depthOne(t.ctx, {})).toEqual([...direct.ids].sort());
  });

  it('is what the composition root registers in every environment, in place of the development cast', async () => {
    const t = await createTestContext();
    const bare = createContext({ host: { session: t.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock });
    expect(people(bare)).toBe(peoplePortAdapter);
    // Development requests are served by it too: the demo middleware gives the cast to the demo load only.
    const middleware = readFileSync(fileURLToPath(new URL('../../../server/demo/middleware.ts', import.meta.url)), 'utf8');
    expect(middleware).not.toContain('configureRequestContext');
  });

  it('the people-port adapter answers the kernel with the same function', async () => {
    const { t, lead, operator, production } = await plant();
    const ask = defineQuery('test.port36', async ctx => ({
      manager: await peoplePortAdapter.managerOf(ctx, { relationshipId: operator.id, on: TODAY }),
      reports: await peoplePortAdapter.reports(ctx, { managerRelationshipId: lead.id, on: TODAY, depth: 1 }),
      head: await peoplePortAdapter.unitHead(ctx, { unitId: production, on: TODAY }),
      units: await peoplePortAdapter.unitsOf(ctx, { relationshipId: operator.id, on: TODAY }),
      history: (await peoplePortAdapter.relationshipHistory(ctx, { personId: operator.personId })).map(item => item.relationshipId),
    }));
    expect(await ask(t.ctx, {})).toMatchObject({ manager: { relationshipId: lead.id, source: 'unit_head' }, head: lead.id, units: [production], history: [operator.id] });
    expect((await ask(t.ctx, {})).reports).toContain(operator.id);
  });
});

describe('appointing a Unit Head', () => {
  it('shows the access diff before it is applied, applies it with an audit event and the event, and ends it', async () => {
    const { t, first, quality, boss, analyst } = await plant();
    const head = await hire(t, { legalEntityId: first, unitId: quality });
    await settle(t);
    const proposal = { unitId: quality, relationshipId: head.id, from: day('2026-12-01') };
    const preview = await previewAppointment(t.ctx, { action: 'head', ...proposal });
    expect(preview.diff).toEqual({
      on: '2026-12-01',
      hidden: 0,
      changes: [expect.objectContaining({
        relationshipId: analyst.id,
        personId: analyst.personId,
        name: expect.stringContaining('Bruna'),
        before: expect.objectContaining({ relationshipId: boss.id, source: 'inherited' }),
        after: expect.objectContaining({ relationshipId: head.id, source: 'unit_head' }),
      })],
    });
    expect(await manager(t, analyst.id)).toMatchObject({ relationshipId: boss.id });

    const applied = await expectAuditEvent(t, { action: 'people.unit_head.appointed', subject: { kind: 'management_appointment', personId: head.personId } }, () => appointHead(t.ctx, proposal));
    expect(applied.diff).toEqual(preview.diff);
    expect(applied.appointment).toMatchObject({ role: 'head', unitId: quality, relationshipId: head.id, from: '2026-12-01', until: null, version: 1 });
    // Authority is as of the date: nothing changes before the first day.
    expect(await manager(t, analyst.id)).toMatchObject({ relationshipId: boss.id });
    expect(await managerOf(t.ctx, { relationshipId: analyst.id, date: day('2026-12-01') })).toMatchObject({ relationshipId: head.id, source: 'unit_head' });
    const events = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, 'people.management.changed.v1')));
    expect(events.map(event => event.data)).toContainEqual({ effectiveDate: '2026-12-01', relationshipIds: [analyst.id], unitIds: [quality] });

    await expect(endAppointment(t.ctx, { appointmentId: applied.appointment.id, lastDay: day('2027-03-31') }, { expectedVersion: 3 })).rejects.toMatchObject({ code: 'version_conflict' });
    const ended = await expectAuditEvent(t, { action: 'people.management_appointment.ended', subject: { kind: 'management_appointment', id: applied.appointment.id } },
      () => endAppointment(t.ctx, { appointmentId: applied.appointment.id, lastDay: day('2027-03-31'), reason: 'Mudou de área' }, { expectedVersion: 1 }));
    expect(ended.appointment).toMatchObject({ until: '2027-03-31', endReason: 'Mudou de área', version: 2 });
    expect(ended.diff.changes).toEqual([expect.objectContaining({ relationshipId: analyst.id, after: expect.objectContaining({ relationshipId: boss.id }) })]);
    expect(await managerOf(t.ctx, { relationshipId: analyst.id, date: day('2027-04-01') })).toMatchObject({ relationshipId: boss.id, source: 'inherited' });
    // Ending before the first day cancels it.
    const cancelled = await endAppointment(t.ctx, { appointmentId: applied.appointment.id, lastDay: day('2026-11-30') }, { expectedVersion: 2 });
    expect(cancelled.appointment.cancelled).toBe(true);
    expect(await managerOf(t.ctx, { relationshipId: analyst.id, date: day('2027-01-01') })).toMatchObject({ relationshipId: boss.id });
  });

  it('refuses a self-appointment, a relationship that may not manage, a taken headship and bad dates, with typed errors', async () => {
    const { t, first, production, quality, lead, analyst } = await plant();
    const intern = await hire(t, { legalEntityId: first, unitId: quality, kind: 'intern' });
    await expect(appointHead(t.ctx, { unitId: quality, relationshipId: intern.id, from: TODAY }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'may_not_manage', issues: [{ path: ['relationshipId'] }] } });
    await expect(appointHead(t.ctx, { unitId: production, relationshipId: analyst.id, from: TODAY }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'headship_taken' } });
    await expect(appointHead(t.ctx, { unitId: quality, relationshipId: analyst.id, from: TODAY, until: day('2026-01-01') }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'until_before_from' } });
    await expect(appointHead(t.ctx, { unitId: quality, relationshipId: analyst.id, from: day('2023-01-01') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'appointee_not_in_force' } });
    await expect(appointActing(t.ctx, { relationshipId: analyst.id, from: TODAY, until: day('2026-12-31') }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'target_required' } });
    await expect(appointHead(t.ctx, { unitId: lead.id, relationshipId: analyst.id, from: TODAY })).rejects.toMatchObject({ code: 'not_found' });

    const hr = await t.asUser({ id: 'hr-self' }, { permissions: 'all' });
    await grantFor(t, hr, { capabilities: PEOPLE });
    await linkFor(t, hr, analyst.personId);
    await expect(appointHead(hr.ctx, { unitId: quality, relationshipId: analyst.id, from: TODAY }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'self_appointment' } });
    await expect(previewAppointment(hr.ctx, { action: 'head', unitId: quality, relationshipId: analyst.id, from: TODAY })).rejects.toMatchObject({ details: { rule: 'self_appointment' } });
    expect((await auditEventsOf(t)).filter(event => event.action === 'people.unit_head.appointed')).toHaveLength(2);
  });

  it('names in the diff only the relationships the viewer may see, and counts the others', async () => {
    const { t, first, quality, analyst, abroad, production } = await plant();
    const head = await hire(t, { legalEntityId: first, unitId: quality });
    const narrow = await t.asUser({ id: 'hr-first' }, { permissions: 'all' });
    await grantFor(t, narrow, { capabilities: PEOPLE, legalEntityIds: [first] });
    const lead2 = await hire(t, { legalEntityId: first, unitId: quality });
    await settle(t);
    // A head of Production from the first entity changes the second entity's analyst too.
    await expect(previewAppointment(narrow.ctx, { action: 'head', unitId: quality, relationshipId: head.id, from: TODAY }))
      .resolves.toMatchObject({ diff: { hidden: 0, changes: expect.arrayContaining([expect.objectContaining({ relationshipId: analyst.id })]) } });
    const acting = await previewAppointment(narrow.ctx, { action: 'acting', unitId: production, relationshipId: lead2.id, from: TODAY, until: day('2026-12-31') });
    expect(acting.diff.hidden).toBe(1);
    expect(JSON.stringify(acting.diff)).not.toContain(abroad.id);
  });
});

describe('an Acting Manager', () => {
  it('covers a headship for the period only, tells the Acting Manager and watches its end', async () => {
    const { t, first, production, lead, operator } = await plant();
    const cover = await hire(t, { legalEntityId: first, unitId: production });
    await settle(t);
    const applied = await expectAuditEvent(t, { action: 'people.acting_manager.appointed', subject: { kind: 'management_appointment' } },
      () => appointActing(t.ctx, { unitId: production, relationshipId: cover.id, from: day('2026-11-01'), until: day('2026-11-30') }));
    expect(applied.review).toMatchObject({ warnings: expect.any(Array) });
    expect(await manager(t, operator.id)).toEqual({ relationshipId: cover.id, source: 'acting', substantiveRelationshipId: lead.id });
    expect(await managerOf(t.ctx, { relationshipId: operator.id, date: day('2026-12-01') })).toMatchObject({ relationshipId: lead.id, source: 'unit_head' });
    await expect(appointActing(t.ctx, { unitId: production, relationshipId: operator.id, from: day('2026-11-20'), until: day('2026-12-10') }))
      .rejects.toMatchObject({ details: { rule: 'cover_taken' } });

    const told = await t.db.select().from(notification).where(and(eq(notification.organizationId, t.organization.id), eq(notification.type, 'people.acting_started')));
    expect(told).toEqual([expect.objectContaining({ recipientPersonId: cover.personId, params: { fromOn: '2026-11-01', untilOn: '2026-11-30' } })]);
    const watched = await t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, 'people.actingEnding')));
    expect(watched).toEqual([expect.objectContaining({ status: 'scheduled', payload: { appointmentId: applied.appointment.id, until: '2026-11-30' } })]);
  });

  it('covers a named manager for the period, never the covered manager\'s own line', async () => {
    const { t, first, lead } = await plant();
    const assistant = await hire(t, { legalEntityId: first, managerId: lead.id });
    const cover = await hire(t, { legalEntityId: first });
    await settle(t);
    await appointActing(t.ctx, { coveredRelationshipId: lead.id, relationshipId: cover.id, from: day('2026-11-10'), until: day('2026-11-20') });
    expect(await manager(t, assistant.id)).toEqual({ relationshipId: cover.id, source: 'acting', substantiveRelationshipId: lead.id });
    expect(await managerOf(t.ctx, { relationshipId: assistant.id, date: day('2026-11-21') })).toMatchObject({ relationshipId: lead.id, source: 'explicit' });
    await expect(appointActing(t.ctx, { coveredRelationshipId: cover.id, relationshipId: cover.id, from: TODAY, until: day('2026-11-20') }))
      .rejects.toMatchObject({ details: { rule: 'cover_self' } });
  });
});

describe('the reporting graph', () => {
  it('refuses a Reporting Line that would close a cycle on some date of its interval', async () => {
    const { t, boss, lead } = await plant();
    const refused = await moveRelationship(t.ctx, { relationship: boss, type: 'reporting_change', effectiveDate: day('2027-01-01'), changes: { reporting_line: { mode: 'explicit', managerRelationshipId: lead.id, dottedLineIds: [] } } });
    expect(refused.errors).toEqual([expect.objectContaining({ group: 'reporting_line', field: ['managerRelationshipId'], labelKey: 'huvela.people.management.errors.cycle', params: { on: '2027-01-01' } })]);
  });

  it('refuses an appointment that closes a cycle, and of two edits that only together would form one, commits one', async () => {
    const { t, first, quality, boss } = await plant();
    // A reports explicitly to the boss; B sits in the vacant Quality and walks up to the boss.
    const a = await hire(t, { legalEntityId: first, managerId: boss.id });
    const b = await hire(t, { legalEntityId: first, unitId: quality });
    await settle(t);
    const coverBoss = () => appointActing(t.ctx, { coveredRelationshipId: boss.id, relationshipId: b.id, from: TODAY, until: day('2026-12-31') });
    const aOverQuality = () => appointActing(t.ctx, { unitId: quality, relationshipId: a.id, from: TODAY, until: day('2026-12-31') });
    const outcomes = await Promise.allSettled([coverBoss(), aOverQuality()]);
    expect(outcomes.map(outcome => outcome.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = outcomes.find(outcome => outcome.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: 'domain_rule_violated', details: { rule: 'cycle' }, params: { on: TODAY } });
    const rows = await t.db.select().from(peopleManagementAppointment).where(and(eq(peopleManagementAppointment.organizationId, t.organization.id), eq(peopleManagementAppointment.role, 'acting')));
    expect(rows).toHaveLength(1);
  });
});

describe('what follows a change elsewhere', () => {
  it('rebuilds the projection after a transfer, notifies both managers and publishes the change', async () => {
    const { t, quality, boss, lead, operator } = await plant();
    const structure = await placementStructure(t);
    await moveRelationship(t.ctx, { relationship: operator, type: 'transfer', effectiveDate: day('2026-12-01'), changes: { assignment: { unitId: quality, jobId: structure.jobId } } });
    await settle(t);
    expect(await managerOf(t.ctx, { relationshipId: operator.id, date: day('2026-12-01') })).toMatchObject({ relationshipId: boss.id, source: 'inherited' });
    const edges = await t.db.select().from(peopleReportingEdge).where(and(eq(peopleReportingEdge.organizationId, t.organization.id), eq(peopleReportingEdge.reportRelationshipId, operator.id)));
    expect(edges.map(edge => [edge.validFrom, edge.validTo, edge.managerRelationshipId]).sort()).toEqual([
      ['2024-01-02', '2026-12-01', lead.id],
      ['2026-12-01', null, boss.id],
    ]);
    const told = await t.db.select().from(notification).where(eq(notification.organizationId, t.organization.id));
    expect(told.filter(row => row.subjectId === operator.id).map(row => [row.type, row.recipientPersonId]).sort()).toEqual([
      ['people.report_incoming', boss.personId],
      ['people.report_leaving', lead.personId],
    ].sort());
    expect((await auditEventsOf(t)).some(event => event.action === 'people.manager.resolved_again' && event.subject.id === operator.id)).toBe(true);
    // A second delivery changes nothing.
    await settle(t);
    expect(await t.db.select().from(peopleReportingEdge).where(and(eq(peopleReportingEdge.organizationId, t.organization.id), eq(peopleReportingEdge.reportRelationshipId, operator.id)))).toHaveLength(2);
  });

  it('lists a relationship nobody manages in the people list\'s worklist and watches it, never reassigning it', async () => {
    const { t, first } = await specialist();
    const alone = await hire(t, { legalEntityId: first });
    const other = await hire(t, { legalEntityId: first });
    await settle(t);
    const listed = await listPeople(t.ctx, { worklist: 'management.manager_missing' });
    expect(listed.items.map(item => item.id).sort()).toEqual([alone.personId, other.personId].sort());
    const watched = await t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, 'people.managerMissing')));
    expect(watched.length).toBeGreaterThanOrEqual(2);
    // Heading the root: the head is the top of the tree, the other has a manager.
    await appointHead(t.ctx, { unitId: (await placementStructure(t)).unitId, relationshipId: alone.id, from: day('2024-01-02') });
    expect((await listPeople(t.ctx, { worklist: 'management.manager_missing' })).items).toEqual([]);
  });
});

describe('access through the people port (cases as data)', () => {
  interface Case {
    readonly name: string;
    /** Arranges the viewer's relationship and the report; returns who should and should not be readable. */
    readonly arrange: (world: Awaited<ReturnType<typeof plant>>) => Promise<{ viewer: Hired; reads: readonly Hired[]; readsNot: readonly Hired[] }>;
  }

  const cases: readonly Case[] = [
    {
      name: 'a manager reads directory and employment of current reports, and nothing of a former report',
      arrange: async ({ t, first, lead, operator }) => {
        const former = await hire(t, { legalEntityId: first, managerId: lead.id });
        await moveRelationship(t.ctx, { relationship: former, type: 'reporting_change', effectiveDate: day('2026-10-01'), changes: { reporting_line: { mode: 'unit_head', dottedLineIds: [] } } });
        return { viewer: lead, reads: [operator], readsNot: [former] };
      },
    },
    {
      name: 'a future-dated transfer confers nothing today',
      arrange: async ({ t, first, quality, lead }) => {
        const structure = await placementStructure(t);
        const coming = await hire(t, { legalEntityId: first, unitId: quality });
        await moveRelationship(t.ctx, { relationship: coming, type: 'transfer', effectiveDate: day('2027-01-04'), changes: { assignment: { unitId: (await unitOf(t, lead)), jobId: structure.jobId } } });
        return { viewer: lead, reads: [], readsNot: [coming] };
      },
    },
    {
      name: 'an Acting Manager has the population for the period only',
      arrange: async ({ t, first, production, operator }) => {
        const now = await hire(t, { legalEntityId: first });
        const later = await hire(t, { legalEntityId: first });
        await appointActing(t.ctx, { unitId: production, relationshipId: now.id, from: day('2026-11-01'), until: day('2026-11-30') });
        const quality2 = await unit(t, 'Qualidade 2');
        const member = await hire(t, { legalEntityId: first, unitId: quality2 });
        await appointActing(t.ctx, { unitId: quality2, relationshipId: later.id, from: day('2026-12-01'), until: day('2026-12-31') });
        return { viewer: now, reads: [operator], readsNot: [member] };
      },
    },
    {
      name: 'a Dotted-line Manager has no population',
      arrange: async ({ t, first }) => {
        const dotted = await hire(t, { legalEntityId: first });
        const worker = await hire(t, { legalEntityId: first, dottedLineIds: [dotted.id] });
        return { viewer: dotted, reads: [], readsNot: [worker] };
      },
    },
    {
      name: 'a Substitute has no population',
      arrange: async ({ t, first, lead, operator }) => {
        const substitute = await hire(t, { legalEntityId: first });
        await setSubstitute(t.ctx, { approverPersonId: lead.personId, substitutePersonId: substitute.personId, from: TODAY, to: day('2026-12-31') });
        return { viewer: substitute, reads: [], readsNot: [operator] };
      },
    },
  ];

  /** The unit a relationship is assigned to today. */
  async function unitOf(t: TestContext, relationship: Hired): Promise<Id> {
    const ask = defineQuery('test.unitOf36', async ctx => peoplePortAdapter.unitsOf(ctx, { relationshipId: relationship.id, on: TODAY }));
    return (await ask(t.ctx, {}))[0]!;
  }

  it.each(cases)('$name', async ({ arrange }) => {
    const world = await plant();
    const { t } = world;
    const { viewer, reads, readsNot } = await arrange(world);
    await settle(t);
    const user = await t.asUser({ id: `viewer-${viewer.id}` }, { permissions: ['huvela.team.use'] });
    await linkFor(t, user, viewer.personId);
    for (const report of reads) {
      const read = await teamMember(user.ctx, { relationshipId: report.id });
      expect(read).toMatchObject({ relationshipId: report.id, start: '2024-01-02', hidden: [] });
      expect(read.unit).not.toBeNull();
    }
    for (const report of readsNot) await expect(teamMember(user.ctx, { relationshipId: report.id })).rejects.toMatchObject({ code: 'not_found' });
    const team = (await myTeam(user.ctx, {})).reports.map(item => item.relationshipId);
    expect(team).toEqual(expect.arrayContaining(reads.map(item => item.id)));
    for (const report of readsNot) expect(team).not.toContain(report.id);
  });

  it('a Grant over a unit covers its descendants as of today', async () => {
    const { t, first, production, operator, analyst } = await plant();
    const line = await unit(t, 'Linha 1', production);
    const inLine = await hire(t, { legalEntityId: first, unitId: line });
    await settle(t);
    const hr = await t.asUser({ id: 'hr-production' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, hr, { capabilities: ['huvela.people.view'], unitIds: [production] });
    const seen = (await listPeople(hr.ctx, {})).items.map(item => item.id).sort();
    expect(seen).toEqual(expect.arrayContaining([operator.personId, inLine.personId]));
    expect(seen).not.toContain(analyst.personId);
  });
});

describe('My team', () => {
  it('shows the reports as of today, who is coming and leaving, and the acting periods', async () => {
    const { t, first, production, lead, operator, abroad } = await plant();
    const structure = await placementStructure(t);
    const coming = await hire(t, { legalEntityId: first, unitId: production, start: '2026-12-01' });
    await moveRelationship(t.ctx, { relationship: operator, type: 'transfer', effectiveDate: day('2026-12-15'), changes: { assignment: { unitId: structure.unitId, jobId: structure.jobId } } });
    const cover = await hire(t, { legalEntityId: first, unitId: production });
    await settle(t);
    await appointActing(t.ctx, { coveredRelationshipId: lead.id, relationshipId: cover.id, from: day('2026-12-20'), until: day('2026-12-31') });
    const user = await t.asUser({ id: 'lead' }, { permissions: ['huvela.team.use'] });
    await linkFor(t, user, lead.personId);
    const offOverlay = registerAbsenceOverlay({
      id: 'test.my-team-away',
      async away(_ctx, query) {
        const answer = new Map<Id, AbsenceRef>();
        const ref = (coverage: AbsenceRef['coverage']): AbsenceRef => ({ id: 'absence-1' as Id, from: day('2026-11-10'), to: day('2026-11-20'), toIsEstimate: false, coverage, label: 'medical' });
        if (query.relationshipIds.includes(abroad.id)) answer.set(abroad.id, ref('full_day'));
        if (query.relationshipIds.includes(cover.id)) answer.set(cover.id, ref('partial'));
        return answer;
      },
    });
    let team: Awaited<ReturnType<typeof myTeam>>;
    try {
      team = await myTeam(user.ctx, {});
    }
    finally {
      offOverlay();
    }
    expect(team).toMatchObject({ on: '2026-11-14', linked: true, viewer: { personId: lead.personId } });
    expect(team.reports.map(item => item.relationshipId).sort()).toEqual([operator.id, abroad.id, cover.id].sort());
    expect(team.reports.find(item => item.relationshipId === operator.id)).toMatchObject({ source: 'unit_head', leavingOn: '2026-12-14', unit: { name: 'Produção' }, job: { title: 'Analista' }, away: null });
    // Being covered for a while is not leaving.
    expect(team.reports.find(item => item.relationshipId === abroad.id)).toMatchObject({ leavingOn: null });
    // A whole-day absence shows its dates and no reason; a partial day is not away.
    expect(team.reports.find(item => item.relationshipId === abroad.id)?.away).toEqual({ from: '2026-11-10', until: '2026-11-20', untilIsEstimate: false });
    expect(team.reports.find(item => item.relationshipId === cover.id)?.away).toBeNull();
    expect(JSON.stringify(team)).not.toContain('medical');
    expect(team.incoming).toEqual([expect.objectContaining({ relationshipId: coming.id, startsOn: '2026-12-01' })]);
    expect(team.acting).toEqual([expect.objectContaining({ role: 'covered', holder: expect.objectContaining({ relationshipId: cover.id }), from: '2026-12-20', current: false })]);

    const unlinked = await t.asUser({ id: 'nobody' }, { permissions: ['huvela.team.use'] });
    expect(await myTeam(unlinked.ctx, {})).toEqual({ on: '2026-11-14', linked: false, viewer: null, reports: [], incoming: [], acting: [] });
  });

  it('the unit panel shows the head, who members report to and the appointments', async () => {
    const { t, quality, production, boss, lead } = await plant();
    const view = await unitManagement(t.ctx, { unitId: quality });
    expect(view).toMatchObject({ head: null, acting: null, membersReportTo: { manager: { relationshipId: boss.id }, source: 'inherited' }, memberCount: 1, canManage: true });
    const panel = await unitManagement(t.ctx, { unitId: production });
    expect(panel).toMatchObject({ head: { relationshipId: lead.id }, appointments: [expect.objectContaining({ role: 'head', current: true })] });
    expect(panel.members?.length).toBe(3);
  });
});

describe('the Processing Registry', () => {
  it('declares the appointments and the projection, exported for the Person', async () => {
    const { t, lead } = await plant();
    const [record] = privacy;
    expect(record.tables).toEqual([peopleManagementAppointment, peopleReportingEdge]);
    const exported = defineQuery('test.exportManagement36', async ctx => record.export(ctx, lead.personId));
    const rows = await exported(t.ctx, {});
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'appointment', role: 'head' }), expect.objectContaining({ kind: 'reporting' })]));
    expect(JSON.stringify(rows)).not.toContain('appointedBy');
  });
});

describe('the demo', () => {
  it('seeds the story\'s Unit Heads, a vacant Quality resolving to the plant manager, Maintenance with an Acting Manager and a planned cover of Logistics', async () => {
    const t = await createTestContext({ permissions: 'all' });
    realPeople(t);
    const loaded = await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
        { module: 'people-management', demo: { dependsOn: ['people-relationships'], seed: managementDemo.seed } },
      ],
    });
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${loaded.status}`);
    const bound = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    const ids = (key: string) => bound.relationships.find(item => item.key === key)!.id;
    const heads = await t.db.select().from(peopleManagementAppointment).where(and(eq(peopleManagementAppointment.organizationId, t.organization.id), eq(peopleManagementAppointment.role, 'head')));
    expect(heads.length).toBeGreaterThanOrEqual(12);
    expect(story.cases.vacantHeadship).toBe('unit:quality');
    expect(await manager(t, ids('relationship:quality-analyst'))).toMatchObject({ relationshipId: ids('relationship:plant-manager'), source: 'inherited' });
    expect(await manager(t, ids('relationship:maintenance-technician'))).toMatchObject({
      relationshipId: ids('relationship:maintenance-technician-acting'), source: 'acting', substantiveRelationshipId: ids('relationship:maintenance-coordinator'),
    });
    const coordinator = ids('relationship:production-coordinator');
    expect((await reports(t.ctx, { relationshipId: coordinator, date: TODAY, depth: 1 })).ids.length).toBeGreaterThanOrEqual(8);

    // The manager persona's "My team" shows every card state: someone leaving, someone coming, an
    // Acting Manager ahead, and a report the story keeps away today.
    const persona = bound.personas.find(item => item.key === 'manager')!;
    const user = await t.asUser({ id: 'demo-manager' }, { permissions: ['huvela.team.use'] });
    await linkFor(t, user, persona.personId);
    const team = await myTeam(user.ctx, {});
    expect(team.reports.length).toBeGreaterThanOrEqual(8);
    expect(team.reports.filter(item => item.leavingOn !== null)).toEqual([
      expect.objectContaining({ relationshipId: ids('relationship:operator-7'), leavingOn: LocalDate.addDays(loaded.anchor, 20) }),
    ]);
    expect(team.acting).toEqual([expect.objectContaining({ role: 'covered', holder: expect.objectContaining({ relationshipId: ids('relationship:shift-leader-day') }), current: false })]);
    expect(team.incoming).toEqual([expect.objectContaining({ relationshipId: ids('relationship:maintenance-technician-2'), startsOn: LocalDate.addDays(loaded.anchor, 14) })]);
    const away = bound.absences.filter(item => item.from <= loaded.anchor && loaded.anchor <= item.to).map(item => item.relationshipId);
    expect(team.reports.some(item => away.includes(item.relationshipId))).toBe(true);
    // The planned cover of Logistics: for 15 days from day 40 the unit's people report to the
    // forklift operator, then to their head again; ending it early shows someone gaining and losing
    // them.
    const operator = ids('relationship:forklift-operator');
    const head = ids('relationship:logistics-manager');
    expect(await manager(t, ids('relationship:forklift-operator-2'), bound.date({ days: 40 }))).toMatchObject({ relationshipId: operator, source: 'acting' });
    expect(await manager(t, ids('relationship:forklift-operator-2'), bound.date({ days: 55 }))).toMatchObject({ relationshipId: head, source: 'unit_head' });
    await grantFor(t, t, { capabilities: PEOPLE });
    const early = await previewAppointment(t.ctx, { action: 'end', appointmentId: bound.id('management:acting:logistics-vacation'), lastDay: bound.date({ days: 46 }) });
    expect(early.diff.on).toBe(bound.date({ days: 47 }));
    // The operator's three colleagues go back to the head, and so does the operator, who reported upward while covering.
    expect(early.diff.changes.filter(change => change.before?.relationshipId === operator && change.after?.relationshipId === head)).toHaveLength(3);
    expect(early.diff.changes.find(change => change.relationshipId === operator)).toMatchObject({
      before: { relationshipId: ids('relationship:operations-director'), source: 'inherited' }, after: { relationshipId: head, source: 'unit_head' },
    });
  }, 240_000);
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/team/[relationshipId]',
  route: teamMemberRoute,
  arrange: async (t) => {
    realPeople(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    const report = await hire(t, { legalEntityId: legalEntityId! });
    return { method: 'GET', params: { relationshipId: report.id } };
  },
  population: {
    capability: 'huvela.team.use',
    arrange: async (t, subject) => {
      realPeople(t);
      const report = await hire(t, { legalEntityId: subject.legalEntityId });
      return { request: { method: 'GET', params: { relationshipId: report.id } }, markers: [report.id] };
    },
    expect: 'not_found',
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/team',
  route: teamRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toMatchObject({ reports: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/units/[unitId]/management',
  route: unitManagementRoute,
  arrange: async (t) => {
    realPeople(t);
    return { method: 'GET', params: { unitId: (await placementStructure(t)).unitId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ head: null, memberCount: 0 }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/appointments/head',
  route: headRoute,
  arrange: async (t) => {
    realPeople(t);
    const [legalEntityId] = await testLegalEntities(t, 1);
    const head = await hire(t, { legalEntityId: legalEntityId! });
    return { method: 'POST', body: { unitId: (await placementStructure(t)).unitId, relationshipId: head.id, from: '2024-01-02' } };
  },
});
