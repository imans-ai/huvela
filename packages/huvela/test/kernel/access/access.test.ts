/**
 * The access module through its entry point: populations over the fake people port, class removal,
 * the access log, writes, Grants, break-glass, the first claim, links, profiles and their versions,
 * the demo personas and the switcher, and the shared matrix run against a sample entity and the
 * module's own routes.
 */
import { readFileSync } from 'node:fs';
import type { PermissionCode } from '@imans/app-kit';
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { shallowRef } from 'vue';
import { huvelaApp } from '../../../huvela.app';
import { installPersonaPermissions } from '../../../app/kernel/access/persona-session';
import { sectionRows } from '../../../app/kernel/screens/landing';
import { loadDemo } from '../../../server/demo/runner';
import {
  type WriteRequest, authorize, claimAdministrator, createProfile, createProfileVersion, ensureDefaultPersona, endGrant, getProfile, grantAccess, leavePersona, linkPerson, listGrants, listLinks, listProfiles, listSeenUsers,
  myAccess, openBreakGlass, personaChoices, registerCapability, registerPersonaPermissionCeiling, searchUsers, switchPersona, unlinkPerson,
} from '../../../server/kernel/access';
import { defaults } from '../../../server/kernel/access/defaults';
import { demo } from '../../../server/kernel/access/demo';
import { accessGrant, accessProfileVersion } from '../../../server/kernel/access/schema';
import { accessLog } from '../../../server/kernel/audit/schema';
import { defineQuery } from '../../../server/kernel/http';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { admitRespondent, myAdmissions, openCollection, publishQuestionnaire } from '../../../server/kernel/questionnaire';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import claimRoute from '../../../server/api/huvela/ui/access/claim.post';
import endGrantRoute from '../../../server/api/huvela/ui/access/grants/[id]/end.post';
import grantsRoute from '../../../server/api/huvela/ui/access/grants.get';
import createGrantRoute from '../../../server/api/huvela/ui/access/grants.post';
import linksRoute from '../../../server/api/huvela/ui/access/links.get';
import meRoute from '../../../server/api/huvela/ui/access/me.get';
import personasRoute from '../../../server/demo/personas.get';
import leavePersonaRoute from '../../../server/demo/persona-leave.post';
import personaPermissionsRoute from '../../../server/demo/persona-permissions.get';
import switchPersonaRoute from '../../../server/demo/persona-switch.post';
import profilesRoute from '../../../server/api/huvela/ui/access/profiles.get';
import versionRoute from '../../../server/api/huvela/ui/access/profiles/[id]/versions.post';
import homeRoute from '../../../server/api/huvela/ui/nav/home.get';
import healthCertificateSettingsRoute from '../../../server/api/huvela/ui/occupational-health/certificate-settings.get';
import safetySettingsRoute from '../../../server/api/huvela/ui/safety/settings.get';
import { defaults as occupationalHealthDefaults } from '../../../server/areas/occupational-health/exams/defaults';
import { defaults as safetyDefaults } from '../../../server/areas/safety/psychosocial/defaults';
import {
  type TestContext, accessAdministrator, auditEventsOf, createFixtureTables, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor,
  linkFor, seen, testLegalEntities,
} from '../../support';
import {
  accessSampleRecord, createRecord, exportRecords, getRecord, getRoute, listRecords, listRoute, renameRoute, retainedRoute, selfRoute,
} from './sample';

beforeAll(async () => {
  await createFixtureTables({ accessSampleRecord });
  registerDefaults('access', defaults);
});

const day = (text: string) => LocalDate.parse(text);
const START = day('2024-01-02');
const READ = ['huvela.people.view'];

/** An Organization whose own user arranges records under a Grant over everyone, with two Legal Entities. */
async function organization() {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.people.retained_read'] });
  const [paulista, lisboa] = await testLegalEntities(t, 2);
  return { t, paulista: paulista!, lisboa: lisboa! };
}

async function viewer(t: TestContext, id = 'viewer', permissions: 'all' | readonly string[] = 'all') {
  return t.asUser({ id, name: id }, { permissions: permissions as 'all' });
}

async function recordFor(t: TestContext, relationship: { personId: Id; relationshipId: Id; legalEntityId: Id } | { personId: Id }, extra: { salary?: string; diagnosis?: string } = {}) {
  const ids = 'relationshipId' in relationship
    ? { personId: relationship.personId, relationshipId: relationship.relationshipId, legalEntityId: relationship.legalEntityId }
    : { personId: relationship.personId };
  return createRecord(t.ctx, { ...ids, name: 'Record', salary: extra.salary ?? '5000.00', diagnosis: extra.diagnosis ?? null });
}

const names = async (user: TestContext) => (await listRecords(user.ctx, {})).items;

/** Asks `authorize` inside an operation, as an area's command does. */
const ask = defineQuery('access-test.authorize', async (ctx, input: WriteRequest) => authorize(ctx, input));

describe('the access context', () => {
  it('records a signed-in user as seen, and says whom they are linked to', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    const user = await viewer(t, 'maria');
    await linkFor(t, user, maria.personId);
    const mine = await myAccess(user.ctx, {});
    expect(mine).toMatchObject({ userId: 'maria', person: { id: maria.personId, name: 'Maria Souza' }, managesSomeone: false, demo: false });
    const admin = await accessAdministrator(t);
    expect((await listSeenUsers(admin.ctx, {})).find(item => item.userId === 'maria')).toMatchObject({ name: 'maria', personId: maria.personId, personName: 'Maria Souza' });
  });

  it('searches the users by name, e-mail or linked Person, linked or not, with Grants or not, one page at a time', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    await linkFor(t, await viewer(t, 'maria'), maria.personId);
    await seen(await viewer(t, 'joao'));
    const admin = await accessAdministrator(t);
    const ids = async (input: Parameters<typeof searchUsers>[1]) => (await searchUsers(admin.ctx, input)).items.map(item => item.userId);

    expect(await ids({ q: 'MARIA' })).toEqual(['maria']);
    expect(await ids({ q: 'souza' })).toEqual(['maria']);
    expect((await searchUsers(admin.ctx, { q: 'maria' })).items[0]).toMatchObject({ personName: 'Maria Souza', link: { version: 1 } });
    expect(await ids({ linked: ['linked'] })).toContain('maria');
    expect(await ids({ linked: ['linked'] })).not.toContain('joao');
    expect(await ids({ linked: ['not_linked'] })).toContain('joao');
    const holders = await ids({ grants: ['with'] });
    expect(holders).toContain(t.session.user.id);
    expect(holders).not.toContain('maria');
    expect(await ids({ grants: ['without'], linked: ['not_linked'] })).toContain('joao');
    expect((await searchUsers(admin.ctx, { linked: ['linked', 'not_linked'] })).total).toBe((await searchUsers(admin.ctx, {})).total);
    const all = await searchUsers(admin.ctx, {});
    expect(await searchUsers(admin.ctx, { pageSize: 1, page: 2 })).toMatchObject({ total: all.total, page: 2, items: [all.items[1]] });
    const other = await t.otherOrganization({ permissions: 'all' });
    expect((await searchUsers(other.ctx, {})).items.map(item => item.userId)).not.toContain('maria');
  });
});

describe('populations over the people port', () => {
  it('the self rule: a linked Person reads their own records, nobody else\'s', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId: paulista, start: START });
    const mine = await recordFor(t, maria);
    await recordFor(t, joao);
    const user = await viewer(t, 'maria');
    await linkFor(t, user, maria.personId);
    const rows = await names(user);
    expect(rows.map(row => row.id)).toEqual([mine.id]);
    expect(rows[0]).toMatchObject({ salary: '5000.00' });
    // Own clinical health is read under the self rule; planning and talent never.
    expect(rows[0]!.accessHidden).toEqual(['proposal', 'potential']);
  });

  it('the reporting-line rule: a manager reads directory data of current reports, never their pay', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId: paulista, start: START, managerId: maria.relationshipId });
    const report = await recordFor(t, joao);
    const user = await viewer(t, 'maria');
    await linkFor(t, user, maria.personId);
    const [row] = (await names(user)).filter(item => item.id === report.id);
    expect(row).toMatchObject({ name: 'Record' });
    expect(row).not.toHaveProperty('salary');
    expect(row!.accessHidden).toEqual(expect.arrayContaining(['salary', 'diagnosis']));
  });

  it('a former manager reads nothing; a reporting line that starts later confers nothing today', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    const ana = t.people.addRelationship({ name: 'Ana Prado', legalEntityId: paulista, start: START });
    const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId: paulista, start: START, managerId: maria.relationshipId });
    const future = t.people.addRelationship({ name: 'Rui Neves', legalEntityId: paulista, start: day('2027-01-04'), managerId: maria.relationshipId });
    const report = await recordFor(t, joao);
    await recordFor(t, future);
    const user = await viewer(t, 'maria');
    await linkFor(t, user, maria.personId);
    expect((await names(user)).map(row => row.id)).toEqual([report.id]);
    // João now reports to Ana: Maria keeps nothing.
    t.people.addRelationship({ relationshipId: joao.relationshipId, personId: joao.personId, legalEntityId: paulista, start: START, managerId: ana.relationshipId });
    expect(await names(user)).toEqual([]);
  });

  it('an Acting Manager has the manager\'s population inside the period only', async () => {
    const { t, paulista } = await organization();
    const head = t.people.addRelationship({ name: 'Paulo Head', legalEntityId: paulista, start: START });
    const acting = t.people.addRelationship({ name: 'Ana Prado', legalEntityId: paulista, start: START });
    const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId: paulista, start: START, managerId: head.relationshipId });
    const report = await recordFor(t, joao);
    const user = await viewer(t, 'ana');
    await linkFor(t, user, acting.personId);
    t.people.setActing(head.relationshipId, acting.relationshipId, { from: day('2026-11-01'), to: day('2026-11-30') });
    expect((await names(user)).map(row => row.id)).toEqual([report.id]);
    t.people.setActing(head.relationshipId, acting.relationshipId, { from: day('2026-10-01'), to: day('2026-10-31') });
    expect(await names(user)).toEqual([]);
  });

  it('a Contract Coordinator and a Dotted-line Manager have no population', async () => {
    const { t, paulista } = await organization();
    const coordinator = t.people.addRelationship({ name: 'Carla Coordinator', legalEntityId: paulista, start: START });
    const dotted = t.people.addRelationship({ name: 'Davi Dotted', legalEntityId: paulista, start: START });
    const worker = t.people.addRelationship({
      name: 'Wesley Worker', legalEntityId: paulista, start: START, contractCoordinatorId: coordinator.relationshipId, dottedLineManagerId: dotted.relationshipId,
    });
    await recordFor(t, worker);
    for (const [id, person] of [['carla', coordinator.personId], ['davi', dotted.personId]] as const) {
      const user = await viewer(t, id);
      await linkFor(t, user, person);
      expect(await names(user)).toEqual([]);
    }
  });

  it('a Grant over a unit covers its descendants', async () => {
    const { t, paulista } = await organization();
    const parent = deterministicId('access-test', 'unit:plant');
    const child = deterministicId('access-test', 'unit:line-1');
    t.people.setUnitParent(child, parent);
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista, start: START, unitIds: [child] });
    const record = await recordFor(t, worker);
    const user = await viewer(t);
    await grantFor(t, user, { capabilities: READ, unitIds: [parent] });
    expect((await names(user)).map(row => row.id)).toEqual([record.id]);
  });

  it('a Person with no relationship is reachable only through an Organization-wide Grant', async () => {
    const { t, paulista } = await organization();
    const candidate = t.people.addPerson({ name: 'Otávio Barreto' });
    const record = await recordFor(t, { personId: candidate });
    const entity = await viewer(t, 'entity-wide');
    await grantFor(t, entity, { capabilities: READ, legalEntityIds: [paulista] });
    expect(await names(entity)).toEqual([]);
    const everyone = await viewer(t, 'organization-wide');
    await grantFor(t, everyone, { capabilities: READ });
    expect((await names(everyone)).map(row => row.id)).toEqual([record.id]);
  });

  it('two relationships, one outside the population: its rows stay hidden, the Person-level fields read through the inside one', async () => {
    const { t, paulista, lisboa } = await organization();
    const inside = t.people.addRelationship({ name: 'Fernanda Dupla', legalEntityId: paulista, start: START });
    const outside = t.people.addRelationship({ personId: inside.personId, legalEntityId: lisboa, start: START });
    const insideRecord = await recordFor(t, inside);
    await recordFor(t, outside);
    const user = await viewer(t);
    await grantFor(t, user, { capabilities: READ, dataClasses: ['directory'], legalEntityIds: [paulista] });
    const rows = await names(user);
    expect(rows.map(row => row.id)).toEqual([insideRecord.id]);
    expect(rows[0]).toMatchObject({ name: 'Record', relationshipId: inside.relationshipId });
    expect(JSON.stringify(rows)).not.toContain(outside.relationshipId);
  });

  it('two Grants that only together would cover a row do not: each row keeps what one Grant gives', async () => {
    const { t, paulista } = await organization();
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista, start: START });
    await recordFor(t, worker);
    const user = await viewer(t);
    await grantFor(t, user, { capabilities: READ, dataClasses: ['directory'] });
    await grantFor(t, user, { capabilities: READ, dataClasses: ['compensation'] });
    const [row] = await names(user);
    expect(row).toMatchObject({ name: 'Record' });
    expect(row).not.toHaveProperty('salary');
  });

  it('a sensitive class also needs its own Permission; being Host owner alone exposes nothing', async () => {
    const { t, paulista } = await organization();
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista, start: START });
    await recordFor(t, worker);
    const owner = await viewer(t, 'owner');
    expect(await names(owner)).toEqual([]);
    const user = await viewer(t, 'no-pay-permission');
    user.session.revoke('huvela.compensation.read');
    await grantFor(t, user, { capabilities: READ });
    const [row] = await names(user);
    expect(row).not.toHaveProperty('salary');
  });

  it('an ended Grant or one that has not started gives nothing', async () => {
    const { t, paulista } = await organization();
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista, start: START });
    await recordFor(t, worker);
    const user = await viewer(t);
    await grantFor(t, user, { capabilities: READ, from: day('2026-12-01') });
    expect(await names(user)).toEqual([]);
    const now = await grantFor(t, user, { capabilities: READ });
    expect(await names(user)).toHaveLength(1);
    const admin = await accessAdministrator(t);
    await endGrant(admin.ctx, { id: now.id, reason: 'Moved to another team' });
    expect(await names(user)).toEqual([]);
  });
});

describe('the access log', () => {
  it('a sensitive read writes exactly one entry naming the Grant; a read of no sensitive class writes none', async () => {
    const { t, paulista } = await organization();
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista, start: START });
    const record = await recordFor(t, worker);
    const user = await viewer(t, 'payroll');
    const grant = await grantFor(t, user, { capabilities: READ, dataClasses: ['directory', 'compensation'] });
    await getRecord(user.ctx, { id: record.id });
    const logged = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'payroll')));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ grantId: grant.id, rule: null, dataClass: 'compensation', access: 'read', subjectIds: [record.id], personIds: [worker.personId] });

    const directory = await viewer(t, 'directory');
    await grantFor(t, directory, { capabilities: READ, dataClasses: ['directory'] });
    await getRecord(directory.ctx, { id: record.id });
    expect(await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'directory')))).toEqual([]);
  });

  it('a read under the self rule names the rule', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    await recordFor(t, maria);
    const user = await viewer(t, 'maria');
    await linkFor(t, user, maria.personId);
    await names(user);
    const logged = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'maria')));
    expect(logged).toMatchObject([{ grantId: null, rule: 'access.self', dataClass: 'compensation' }]);
  });

  it('an export must be covered, for every class, by one Grant', async () => {
    const { t, paulista } = await organization();
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista, start: START });
    await recordFor(t, worker);
    const partial = await viewer(t, 'partial');
    await grantFor(t, partial, { capabilities: ['huvela.people.export'], dataClasses: ['directory'] });
    await expect(exportRecords(partial.ctx, {})).rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.export_not_covered' } });
    const full = await viewer(t, 'full');
    await grantFor(t, full, { capabilities: ['huvela.people.export'] });
    expect((await exportRecords(full.ctx, {})).items).toHaveLength(1);
    const logged = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'full')));
    expect(logged.map(row => [row.access, row.dataClass])).toEqual([['export', 'compensation']]);
  });
});

describe('writes', () => {
  it('need the population and every class touched; a Grant never authorises a write about oneself', async () => {
    const { t, paulista, lisboa } = await organization();
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista, start: START });
    const user = await viewer(t, 'hr');
    const self = t.people.addRelationship({ name: 'Helena HR', legalEntityId: paulista, start: START });
    await linkFor(t, user, self.personId);
    await grantFor(t, user, { capabilities: ['huvela.people.manage'], dataClasses: ['directory'], legalEntityIds: [paulista] });
    await expect(createRecord(user.ctx, { ...worker, name: 'New' })).resolves.toHaveProperty('id');
    await expect(createRecord(user.ctx, { ...worker, name: 'New', salary: '1.00' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.classes_not_covered' } });
    const abroad = t.people.addRelationship({ name: 'Lia Lisboa', legalEntityId: lisboa, start: START });
    await expect(createRecord(user.ctx, { ...abroad, name: 'New' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.outside_population' } });
    await expect(createRecord(user.ctx, { ...self, name: 'Mine' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.no_self_write' } });
  });

  it('break-glass does not authorise a write about oneself either', async () => {
    const { t, paulista } = await organization();
    const self = t.people.addRelationship({ name: 'Helena HR', legalEntityId: paulista, start: START });
    await ensureDefaults(t.ctx);
    const user = await viewer(t, 'glass');
    await linkFor(t, user, self.personId);
    await openBreakGlass(user.ctx, { reason: 'Payroll incident INC-2231 at night' });
    await expect(ask(user.ctx, { capability: 'huvela.people.manage', subject: { personId: self.personId }, classes: ['directory'] }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'access.no_self_write' } });
  });

  it('a capability registered for self writes is written under the self rule; a manager write needs its registration', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId: paulista, start: START, managerId: maria.relationshipId });
    const user = await viewer(t, 'maria');
    await linkFor(t, user, maria.personId);
    const own = { personId: maria.personId, relationshipId: maria.relationshipId, legalEntityId: paulista };
    const report = { personId: joao.personId, relationshipId: joao.relationshipId, legalEntityId: paulista };
    const write = (subject: typeof own) => ask(user.ctx, { capability: 'huvela.test.request', subject, classes: ['employment'] });
    await expect(write(own)).rejects.toMatchObject({ code: 'no_access' });
    await expect(write(report)).rejects.toMatchObject({ code: 'no_access' });
    const unregister = registerCapability('huvela.test.request', { owner: 'test', self: 'write', manager: 'write' });
    try {
      await expect(write(own)).resolves.toEqual({ allowedBy: { rule: 'access.self' } });
      await expect(write(report)).resolves.toEqual({ allowedBy: { rule: 'access.reporting_line' } });
    }
    finally {
      unregister();
    }
  });
});

describe('Grants', () => {
  it('gives a seen user a profile over a population, with its audit event and event', async () => {
    const { t, paulista } = await organization();
    await ensureDefaults(t.ctx);
    const admin = await accessAdministrator(t);
    const user = await viewer(t, 'bruno');
    await seen(user);
    const hr = (await listProfiles(admin.ctx, {})).find(profile => profile.key === 'hr_generalist')!;
    const grant = await expectAuditEvent(t, { action: 'access.grant.created', reason: 'HR generalist for São Paulo' }, () => grantAccess(admin.ctx, {
      userId: 'bruno', profileId: hr.id, legalEntityIds: [paulista], reason: 'HR generalist for São Paulo',
    }));
    expect(grant).toMatchObject({ userId: 'bruno', userName: 'bruno', kind: 'standard', state: 'in_force', legalEntityIds: [paulista], profile: { key: 'hr_generalist', version: 1 } });
    const events = await t.db.select({ type: outboxEvent.type }).from(outboxEvent).where(eq(outboxEvent.organizationId, t.organization.id));
    expect(events.map(event => event.type)).toContain('access.grant.created.v1');
  });

  it('refuses granting oneself, an unseen user, a span without justification and a temporary Grant without an end', async () => {
    const { t, paulista, lisboa } = await organization();
    await ensureDefaults(t.ctx);
    const admin = await accessAdministrator(t);
    await seen(admin);
    const profile = (await listProfiles(admin.ctx, {}))[0]!;
    const base = { profileId: profile.id, reason: 'Because' };
    await expect(grantAccess(admin.ctx, { ...base, userId: 'access-administrator' })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.access.errors.self_grant' });
    await expect(grantAccess(admin.ctx, { ...base, userId: 'nobody' })).rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['userId'] }] } });
    const user = await viewer(t, 'bruno');
    await seen(user);
    await expect(grantAccess(admin.ctx, { ...base, userId: 'bruno', legalEntityIds: [paulista, lisboa] })).rejects.toMatchObject({ details: { issues: [{ path: ['justification'] }] } });
    await expect(grantAccess(admin.ctx, { ...base, userId: 'bruno' })).rejects.toMatchObject({ details: { issues: [{ path: ['justification'] }] } });
    await expect(grantAccess(admin.ctx, { ...base, userId: 'bruno', legalEntityIds: [paulista], kind: 'temporary' })).rejects.toMatchObject({ details: { issues: [{ path: ['until'] }] } });
    await expect(grantAccess(admin.ctx, { ...base, userId: 'bruno', legalEntityIds: [deterministicId('access-test', 'nowhere')] })).rejects.toMatchObject({ details: { issues: [{ path: ['legalEntityIds'] }] } });
    const viewerOnly = await viewer(t, 'viewer-only', ['huvela.access.view']);
    await expect(grantAccess(viewerOnly.ctx, { ...base, userId: 'bruno', legalEntityIds: [paulista] })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('ends a Grant once, refusing a stale version', async () => {
    const { t } = await organization();
    const user = await viewer(t);
    const grant = await grantFor(t, user, { capabilities: READ });
    const admin = await accessAdministrator(t);
    await expect(endGrant(admin.ctx, { id: grant.id }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'version_conflict' });
    const ended = await expectAuditEvent(t, { action: 'access.grant.ended', changed: ['access_grant.ended_at'] }, () => endGrant(admin.ctx, { id: grant.id, reason: 'Left' }, { expectedVersion: 1 }));
    expect(ended).toMatchObject({ state: 'ended', endReason: 'Left', version: 2 });
    await expect(endGrant(admin.ctx, { id: grant.id })).rejects.toMatchObject({ i18nKey: 'huvela.access.errors.already_ended' });
    expect(await listGrants(admin.ctx, { userId: 'viewer' })).toEqual([]);
    expect((await listGrants(admin.ctx, { userId: 'viewer', state: 'ended' })).map(item => item.id)).toEqual([grant.id]);
  });

  it('keeps the profile version a Grant was made with', async () => {
    const { t } = await organization();
    const user = await viewer(t);
    const grant = await grantFor(t, user, { capabilities: READ, dataClasses: ['directory'] });
    const admin = await accessAdministrator(t);
    const changed = await createProfileVersion(admin.ctx, { profileId: grant.profile.id, capabilities: READ, dataClasses: ['directory', 'compensation'], note: 'Pay too' }, { expectedVersion: 1 });
    expect(changed).toMatchObject({ version: 2, current: { number: 2, dataClasses: ['directory', 'compensation'] } });
    const [stored] = await t.db.select({ classes: accessProfileVersion.dataClasses }).from(accessGrant)
      .innerJoin(accessProfileVersion, eq(accessProfileVersion.id, accessGrant.profileVersionId))
      .where(eq(accessGrant.id, grant.id));
    expect(stored!.classes).toEqual(['directory']);
  });
});

describe('break-glass', () => {
  it('is short, reasoned, self-service, announced, and never reaches clinical health', async () => {
    const clock = manualClock(Instant.parse('2026-11-14T12:00:00.000Z'));
    const t = await createTestContext({ permissions: 'all', clock });
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: ['huvela.people.manage'] });
    const [paulista] = await testLegalEntities(t, 1);
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista!, start: START });
    await recordFor(t, worker, { diagnosis: 'J45' });
    const user = await viewer(t, 'on-call');
    await expect(openBreakGlass(user.ctx, { reason: 'short' })).rejects.toMatchObject({ details: { issues: [{ path: ['reason'] }] } });
    await expect(openBreakGlass(user.ctx, { reason: 'Payroll incident INC-2231', hours: 9 })).rejects.toMatchObject({ details: { issues: [{ path: ['hours'] }] } });
    const glass = await expectAuditEvent(t, { action: 'access.break_glass.opened' }, () => openBreakGlass(user.ctx, { reason: 'Payroll incident INC-2231' }));
    expect(glass).toMatchObject({ kind: 'break_glass', userId: 'on-call', endsAt: '2026-11-14T16:00:00.000Z' });
    const [row] = await names(user);
    expect(row).toMatchObject({ name: 'Record', salary: '5000.00' });
    expect(row).not.toHaveProperty('diagnosis');
    const events = await t.db.select({ type: outboxEvent.type }).from(outboxEvent).where(eq(outboxEvent.organizationId, t.organization.id));
    expect(events.map(event => event.type)).toContain('access.breakGlass.opened.v1');
    clock.advance(Duration.of({ hours: 5 }));
    expect(await names(user)).toEqual([]);
    const noPermission = await viewer(t, 'no-glass', ['huvela.people.view']);
    await expect(openBreakGlass(noPermission.ctx, { reason: 'Payroll incident INC-2231' })).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('the restricted Data Classes', () => {
  const RESTRICTED = { deduction: 'Pensão alimentícia, 30% do líquido', proposal: '6200.00', potential: 'high' };

  it('the self rule reads one\'s own restricted payroll lines, never one\'s planning or talent; a manager reads none of the three', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId: paulista, start: START, managerId: maria.relationshipId });
    const mine = await createRecord(t.ctx, { ...maria, name: 'Mine', ...RESTRICTED });
    const report = await createRecord(t.ctx, { ...joao, name: 'Report', ...RESTRICTED });
    const user = await viewer(t, 'maria');
    await linkFor(t, user, maria.personId);
    const rows = await names(user);
    const own = rows.find(row => row.id === mine.id)!;
    expect(own).toMatchObject({ deduction: RESTRICTED.deduction });
    expect(own.accessHidden).toEqual(expect.arrayContaining(['proposal', 'potential']));
    expect(own).not.toHaveProperty('proposal');
    const theirs = rows.find(row => row.id === report.id)!;
    for (const name of ['deduction', 'proposal', 'potential']) expect(theirs, name).not.toHaveProperty(name);
  });

  it('a Grant carrying payroll_restricted reads it and the read is logged; one without it does not', async () => {
    const { t, paulista } = await organization();
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista, start: START });
    const record = await createRecord(t.ctx, { ...worker, name: 'Record', ...RESTRICTED });
    const payroll = await viewer(t, 'payroll');
    const grant = await grantFor(t, payroll, { capabilities: READ, dataClasses: ['directory', 'payroll_restricted'] });
    expect(await getRecord(payroll.ctx, { id: record.id })).toMatchObject({ deduction: RESTRICTED.deduction });
    const logged = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'payroll')));
    expect(logged).toEqual([expect.objectContaining({ dataClass: 'payroll_restricted', grantId: grant.id })]);
    const other = await viewer(t, 'analyst');
    await grantFor(t, other, { capabilities: READ, dataClasses: ['directory', 'payroll_financial'] });
    expect(await getRecord(other.ctx, { id: record.id })).not.toHaveProperty('deduction');
  });

  it('break-glass never reaches talent, whatever its profile carries', async () => {
    const { t, paulista } = await organization();
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista, start: START });
    await createRecord(t.ctx, { ...worker, name: 'Record', ...RESTRICTED });
    const admin = await accessAdministrator(t);
    const profile = await createProfile(admin.ctx, { name: 'Talent review', capabilities: READ, dataClasses: ['directory', 'talent', 'payroll_restricted'] });
    const user = await viewer(t, 'on-call');
    await openBreakGlass(user.ctx, { reason: 'Payroll incident INC-2231', profileId: profile.id });
    const [row] = await names(user);
    expect(row).toMatchObject({ name: 'Record', deduction: RESTRICTED.deduction });
    expect(row).not.toHaveProperty('potential');
    const standard = await viewer(t, 'talent');
    await grantFor(t, standard, { capabilities: READ, dataClasses: ['directory', 'talent'] });
    expect((await names(standard))[0]).toMatchObject({ potential: RESTRICTED.potential });
  });

  it('no derived rule reaches compensation planning: only a Grant carrying the class', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId: paulista, start: START, managerId: maria.relationshipId });
    await createRecord(t.ctx, { ...joao, name: 'Report', ...RESTRICTED });
    const user = await viewer(t, 'maria');
    await linkFor(t, user, maria.personId);
    expect(() => registerCapability('huvela.compensation_planning.read', { owner: 'access', self: 'read', manager: 'read' })).toThrow(/Grant/);
    const planner = await viewer(t, 'planner');
    await grantFor(t, planner, { capabilities: READ, dataClasses: ['directory', 'compensation_planning'] });
    expect((await names(planner))[0]).toMatchObject({ proposal: RESTRICTED.proposal });
    expect((await names(user))[0]).not.toHaveProperty('proposal');
  });
});

describe('the first administrator claim', () => {
  it('works once, on an Organization that never had a Grant', async () => {
    const t = await createTestContext({ permissions: ['huvela.access.manage', 'huvela.access.view'] });
    await ensureDefaults(t.ctx);
    expect(await myAccess(t.ctx, {})).toMatchObject({ canClaim: true });
    const grant = await expectAuditEvent(t, { action: 'access.administrator.claimed' }, () => claimAdministrator(t.ctx, {}));
    expect(grant).toMatchObject({ userId: t.session.user.id, profile: { key: 'administrator' }, legalEntityIds: null, state: 'in_force' });
    await expect(claimAdministrator(t.ctx, {})).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.access.errors.already_claimed' });
    expect(await myAccess(t.ctx, {})).toMatchObject({ canClaim: false });
    const other = await t.otherOrganization({ permissions: ['huvela.access.view'] });
    await expect(claimAdministrator(other.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('links', () => {
  it('link a seen user to a Person explicitly, never oneself, one link each, ended with a version', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    const admin = await accessAdministrator(t);
    await seen(admin);
    const user = await viewer(t, 'maria');
    await seen(user);
    await expect(linkPerson(admin.ctx, { userId: 'access-administrator', personId: maria.personId })).rejects.toMatchObject({ i18nKey: 'huvela.access.errors.self_link' });
    await expect(linkPerson(admin.ctx, { userId: 'maria', personId: deterministicId('access-test', 'nobody') })).rejects.toMatchObject({ details: { issues: [{ path: ['personId'] }] } });
    const link = await expectAuditEvent(t, { action: 'access.person_user_link.created', subject: { personId: maria.personId } }, () => linkPerson(admin.ctx, { userId: 'maria', personId: maria.personId }));
    expect(link).toMatchObject({ userId: 'maria', personId: maria.personId, personName: 'Maria Souza', version: 1 });
    const other = await viewer(t, 'other');
    await seen(other);
    await expect(linkPerson(admin.ctx, { userId: 'other', personId: maria.personId })).rejects.toMatchObject({ i18nKey: 'huvela.access.errors.person_already_linked' });
    await expect(unlinkPerson(admin.ctx, { id: link.id }, { expectedVersion: 3 })).rejects.toMatchObject({ code: 'version_conflict' });
    await unlinkPerson(admin.ctx, { id: link.id, reason: 'Wrong person' }, { expectedVersion: 1 });
    expect(await listLinks(admin.ctx, {})).toEqual([]);
  });

  it('let a linked Person answer the questionnaires they were admitted to by Person', async () => {
    const { t, paulista } = await organization();
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista, start: START });
    const text = (en: string) => ({ 'pt-br': en, en, 'es': en });
    const { versionId } = await publishQuestionnaire(t.ctx, {
      definition: { key: 'test.check', title: text('Check'), items: [{ id: 'q1', type: 'text', text: text('How are you?'), required: false }] },
    });
    const opened = await openCollection(t.ctx, { versionId, identityMode: 'identified', dataClass: 'employment' });
    await admitRespondent(t.ctx, { collectionId: opened.id, respondent: { personId: maria.personId } });
    const user = await viewer(t, 'maria');
    expect(await myAdmissions(user.ctx, {})).toEqual([]);
    await linkFor(t, user, maria.personId);
    expect((await myAdmissions(user.ctx, {})).map(item => item.title.en)).toEqual(['Check']);
  });
});

describe('profiles', () => {
  it('ships the eight default profiles; the administrator never carries clinical health or whistleblowing identity', async () => {
    const t = await createTestContext({ permissions: ['huvela.access.manage', 'huvela.access.view'] });
    await ensureDefaults(t.ctx);
    const profiles = await listProfiles(t.ctx, {});
    expect(profiles.map(profile => profile.key)).toEqual(['employee', 'manager', 'hr_generalist', 'payroll_analyst', 'recruiter', 'health_professional', 'privacy_officer', 'administrator']);
    const administrator = profiles.find(profile => profile.key === 'administrator')!;
    expect(administrator.current.dataClasses).not.toContain('health_clinical');
    expect(administrator.current.dataClasses).not.toContain('whistleblowing_identity');
    expect(administrator.current.capabilities).toEqual(expect.arrayContaining(['huvela.people.merge', 'huvela.protected.manage', 'huvela.people.view']));
    await expect(createProfileVersion(t.ctx, { profileId: administrator.id, capabilities: administrator.current.capabilities, dataClasses: [...administrator.current.dataClasses, 'health_clinical'] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.access.errors.administrator_classes' });
    const versioned = await createProfileVersion(t.ctx, { profileId: administrator.id, capabilities: [...administrator.current.capabilities, 'huvela.timeoff.manage'], dataClasses: administrator.current.dataClasses });
    expect((await getProfile(t.ctx, { id: administrator.id })).versions.map(item => item.number)).toEqual([2, 1]);
    expect(versioned.version).toBe(2);
    await expectImmutable(t, accessProfileVersion);
  });
});

describe('the demo', () => {
  beforeAll(() => {
    registerPersonaPermissionCeiling(huvelaApp.suggestedRoles);
  });
  async function loaded() {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'access', demo }] });
    return t;
  }

  it('starts an unlinked demo owner as the administrator and remembers leaving across requests', async () => {
    const t = await loaded();
    const administrator = (await personaChoices(t.ctx, {})).find(choice => choice.key === 'administrator')!;
    t.people.addPerson({ personId: administrator.personId!, name: 'Cláudia Fernandes Rocha' });
    const [legalEntityId] = await testLegalEntities(t, 1);
    t.people.addRelationship({ personId: administrator.personId!, legalEntityId: legalEntityId!, start: START });
    const reload = () => t.asUser(t.session.user, { permissions: 'all' });
    const current = async (user: TestContext) => {
      const response = await user.request<{ persona: { key: string; name: string } | null }>(personaPermissionsRoute);
      expect(response.status).toBe(200);
      return response.body.persona;
    };

    await ensureDefaultPersona(t.ctx);
    expect(await current(t)).toEqual({ key: 'administrator', name: 'Cláudia Fernandes Rocha' });
    const initial = await myAccess(t.ctx, {});
    expect(initial.person).not.toBeNull();
    expect(initial.grants.map(grant => grant.profile.key).sort()).toEqual(['administrator', 'hr_generalist']);
    const next = await reload();
    await ensureDefaultPersona(next.ctx);
    expect(await current(next)).toEqual({ key: 'administrator', name: 'Cláudia Fernandes Rocha' });
    expect((await auditEventsOf(t)).filter(event => event.action === 'access.persona.taken')).toHaveLength(1);

    expect((await next.request(leavePersonaRoute, { method: 'POST', body: {} })).status).toBe(204);
    const afterLeave = await reload();
    await ensureDefaultPersona(afterLeave.ctx);
    expect(await current(afterLeave)).toBeNull();
    expect(await myAccess(afterLeave.ctx, {})).toMatchObject({ person: null, grants: [] });

    expect((await afterLeave.request(switchPersonaRoute, { method: 'POST', body: { key: 'processor' } })).status).toBe(200);
    const afterSwitch = await reload();
    await ensureDefaultPersona(afterSwitch.ctx);
    expect(await current(afterSwitch)).toEqual({ key: 'processor', name: 'Lívia Mattos' });
  });

  it('defaults only an unlinked user with the Host switch permission in a demo Organization, without adding Host Permissions', async () => {
    const t = await loaded();
    const editor = await t.asUser({ id: 'editor' }, { permissions: huvelaApp.suggestedRoles.editor });
    const machine = await t.asMachine({ id: 'automation', label: 'Automation', actsAsUserId: t.session.user.id });
    const other = await t.otherOrganization({ permissions: 'all' });
    for (const user of [editor, machine, other]) {
      await ensureDefaultPersona(user.ctx);
      expect(await myAccess(user.ctx, {})).toMatchObject({ person: null, grants: [] });
    }
    const existing = (await personaChoices(t.ctx, {})).find(choice => choice.key === 'employee')!;
    await t.request(switchPersonaRoute, { method: 'POST', body: { key: 'employee' } });
    await t.request(leavePersonaRoute, { method: 'POST', body: {} });
    t.people.addPerson({ personId: existing.personId!, name: 'Story employee' });
    const linked = await t.asUser({ id: 'linked' }, { permissions: ['huvela.demo.switch'] });
    await linkFor(t, linked, existing.personId!);
    await ensureDefaultPersona(linked.ctx);
    expect((await personaChoices(linked.ctx, {})).some(choice => choice.current)).toBe(false);
    expect((await listLinks(t.ctx, {})).find(link => link.userId === 'linked')?.personId).toBe(existing.personId);

    await ensureDefaultPersona(t.ctx); // The earlier explicit leave is still remembered.
    const admin = await t.asUser({ id: 'limited-admin' }, { permissions: ['huvela.demo.switch', 'huvela.self.use'] });
    await ensureDefaultPersona(admin.ctx);
    const session = await admin.request<{ persona: { key: string }; permissions: string[] }>(personaPermissionsRoute);
    expect(session.body.persona.key).toBe('administrator');
    expect([...session.body.permissions].sort()).toEqual(['huvela.demo.switch', 'huvela.self.use']);
    expect((await admin.request(grantsRoute)).status).toBe(403);
  });

  it('checks the real Host permission and keeps different users’ choices independent', async () => {
    const owner = await loaded();
    const admin = await owner.asUser({ id: 'demo-admin' }, { permissions: huvelaApp.suggestedRoles.admin });
    const editor = await owner.asUser({ id: 'demo-editor' }, { permissions: huvelaApp.suggestedRoles.editor });
    const take = (user: typeof owner, key: string) => user.request(switchPersonaRoute, { method: 'POST', body: { key } });
    expect((await editor.request(personasRoute)).status).toBe(403);
    expect((await take(editor, 'employee')).status).toBe(403);
    expect((await take(owner, 'manager')).status).toBe(200);
    expect((await take(admin, 'employee')).status).toBe(200);
    for (const [user, key] of [[owner, 'manager'], [admin, 'employee']] as const) {
      const choices = await user.request<Awaited<ReturnType<typeof personaChoices>>>(personasRoute);
      expect(choices.body.filter(choice => choice.current).map(choice => choice.key)).toEqual([key]);
    }
    expect((await admin.request(leavePersonaRoute, { method: 'POST', body: {} })).status).toBe(204);
    expect((await personaChoices(owner.ctx, {})).find(choice => choice.current)?.key).toBe('manager');
  });

  it('denies Access Profiles and Grants and filters nav rows while acting as Employee, then restores owner access on leave', async () => {
    const t = await loaded();
    const page = readFileSync(new URL('../../../app/pages/huvela/settings/access/index.vue', import.meta.url), 'utf8');
    const permission = 'huvela.access.view';
    expect(/permission: '([^']+)'/.exec(page)?.[1]).toBe(permission);
    async function shellAfterReload(user = t) {
      const response = await user.request<{ permissions: string[] | null; personas: { key: string; current: boolean }[] }>(personaPermissionsRoute);
      expect(response.status).toBe(200);
      const session = {
        user: shallowRef(user.session.user), organization: shallowRef(user.organization), can: (code: PermissionCode) => user.session.can(code),
      };
      const { permissions, personas } = response.body;
      const deniesPage = permissions === null ? () => false : installPersonaPermissions(session, permissions);
      const rows = (section: string) => sectionRows([huvelaApp], { app: 'huvela', section, can: code => session.can(code as PermissionCode) }).map(row => row.id);
      return { permissions, personas, denied: deniesPage(permission), can: session.can, rows };
    }

    const owner = await shellAfterReload();
    expect(owner.denied).toBe(false);
    expect(owner.rows('settings')).toContain('huvela-access-profiles');
    expect((await t.request(grantsRoute)).status).toBe(200);
    expect((await t.request(switchPersonaRoute, { method: 'POST', body: { key: 'employee' } })).status).toBe(200);
    const employee = await shellAfterReload();
    expect(employee.permissions).toEqual(huvelaApp.suggestedRoles.viewer);
    expect(employee.denied).toBe(true);
    expect(employee.can('huvela.access.manage')).toBe(false);
    expect(employee.can('huvela.demo.switch')).toBe(true);
    expect(employee.rows('settings')).not.toContain('huvela-access-profiles');
    expect(employee.rows('settings')).not.toContain('huvela-access-grants');
    expect(employee.rows('me')).toContain('huvela-me-statements');
    const grants = await t.request<{ code: string }>(grantsRoute);
    expect(grants.status).toBe(403);
    expect(grants.body.code).toBe('no_permission');
    expect((await t.request(personasRoute)).status).toBe(200);

    const other = await t.otherOrganization({ user: t.session.user, permissions: 'all' });
    expect(await shellAfterReload(other)).toMatchObject({ permissions: null, personas: [] });
    expect((await other.request(grantsRoute)).status).toBe(200);

    expect((await t.request(switchPersonaRoute, { method: 'POST', body: { key: 'processor' } })).status).toBe(200);
    const processor = await shellAfterReload();
    expect(processor.personas).toContainEqual(expect.objectContaining({ key: 'processor', current: true }));
    expect(processor.personas).toContainEqual(expect.objectContaining({ key: 'administrator', current: false }));
    expect(processor.permissions).toEqual(huvelaApp.suggestedRoles.viewer);
    expect(processor.can('huvela.payroll.view')).toBe(false);
    expect((await t.request(leavePersonaRoute, { method: 'POST', body: {} })).status).toBe(204);
    const restored = await shellAfterReload();
    expect(restored.personas).toContainEqual(expect.objectContaining({ key: 'administrator', current: false }));
    expect(restored.permissions).toBeNull();
    expect(restored.denied).toBe(false);
    expect(restored.rows('settings')).toContain('huvela-access-profiles');
    expect((await t.request(grantsRoute)).status).toBe(200);
  });

  it('links the personas of the cast and gives them Grants from the default profiles, one temporary and one ended', async () => {
    const t = await loaded();
    const links = await listLinks(t.ctx, {});
    expect(links.map(link => link.userId).sort()).toEqual(['administrator', 'employee', 'hr_generalist', 'manager', 'payroll_analyst', 'payroll_approver'].map(key => `demo-persona:${key}`));
    expect(links.some(link => link.userId === 'demo-persona:processor')).toBe(false);
    // The processor has no Grant; the payroll approver's comes from the profile the payroll area
    // ships.
    expect((await listGrants(t.ctx, { state: 'all' })).some(grant => grant.userId === 'demo-persona:processor')).toBe(false);
    // The other demo users hold Grants of their own; the personas' are these.
    const all = (await listGrants(t.ctx, { state: 'all' })).filter(grant => grant.userId.startsWith('demo-persona:'));
    expect(all.filter(grant => grant.kind === 'temporary' && grant.state === 'in_force')).toHaveLength(1);
    expect(all.filter(grant => grant.state === 'ended').map(grant => grant.userId)).toEqual(['demo-persona:employee']);
    const administrator = all.filter(grant => grant.userId === 'demo-persona:administrator');
    expect(administrator).toHaveLength(2);
    expect(administrator.find(grant => grant.profile.key === 'administrator')).toMatchObject({ legalEntityIds: null });
    expect(administrator.find(grant => grant.profile.key === 'hr_generalist')?.legalEntityIds).toHaveLength(1);
  });

  it('switches the signed-in user to a persona through the audited link and Grants', async () => {
    const t = await loaded();
    expect((await personaChoices(t.ctx, {})).map(choice => choice.key).sort()).toEqual(['administrator', 'employee', 'hr_generalist', 'manager', 'payroll_analyst', 'payroll_approver', 'processor']);
    // Leaving before taking any persona is a no-op, not an internal error.
    await expect(leavePersona(t.ctx, {})).resolves.toBeUndefined();
    await switchPersona(t.ctx, { key: 'payroll_analyst' });
    const mine = await myAccess(t.ctx, {});
    expect(mine.grants.map(grant => grant.profile.key).sort()).toEqual(['hr_generalist', 'payroll_analyst']);
    await switchPersona(t.ctx, { key: 'manager' });
    const again = await myAccess(t.ctx, {});
    expect(again.grants).toEqual([]);
    expect(again.person).not.toBeNull();
    expect((await personaChoices(t.ctx, {})).filter(choice => choice.current).map(choice => choice.key)).toEqual(['manager']);
    await leavePersona(t.ctx, {});
    const back = await myAccess(t.ctx, {});
    expect(back.grants).toEqual([]);
    expect(back.person).toBeNull();
    expect((await personaChoices(t.ctx, {})).some(choice => choice.current)).toBe(false);
    const other = await t.otherOrganization({ permissions: 'all' });
    await expect(switchPersona(other.ctx, { key: 'manager' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(leavePersona(other.ctx, {})).rejects.toMatchObject({ code: 'not_found' });
    expect(await personaChoices(other.ctx, {})).toEqual([]);
  });

  it('reissues the demo Administrator grant with new health settings capabilities', async () => {
    const t = await loaded();
    const administrator = (await personaChoices(t.ctx, {})).find(choice => choice.key === 'administrator')!;
    const [legalEntityId] = await testLegalEntities(t, 1);
    t.people.addRelationship({ personId: administrator.personId!, legalEntityId: legalEntityId!, start: START });
    await switchPersona(t.ctx, { key: 'administrator' });
    expect((await t.request(safetySettingsRoute)).status).toBe(403);

    const unregisterSafety = registerDefaults('safety', safetyDefaults);
    const unregisterHealth = registerDefaults('occupational-health', occupationalHealthDefaults);
    try {
      await ensureDefaults(t.ctx);
      await switchPersona(t.ctx, { key: 'administrator' });
      expect(await t.request(safetySettingsRoute)).toMatchObject({ status: 200, body: { canEdit: true } });
      expect((await t.request(healthCertificateSettingsRoute)).status).toBe(200);
      await switchPersona(t.ctx, { key: 'hr_generalist' });
      expect((await t.request(safetySettingsRoute)).status).toBe(403);
    }
    finally {
      unregisterHealth();
      unregisterSafety();
    }
  });

  it('refreshes Home under the chosen persona on a later request and restores the greeting on leave', async () => {
    const t = await loaded();
    const viewerName = async () => {
      const response = await t.request<{ cards: { id: string; data: { viewerName?: string } }[] }>(homeRoute);
      expect(response.status).toBe(200);
      return response.body.cards.find(card => card.id === 'nav.welcome')?.data.viewerName;
    };
    const original = await viewerName();
    expect(original).toBeDefined();

    for (const key of ['administrator', 'processor']) {
      const switched = await t.request(switchPersonaRoute, { method: 'POST', body: { key } });
      expect(switched.status).toBe(200);
      expect(switched.body).toMatchObject({ key, current: true });
      const choices = await t.request<Awaited<ReturnType<typeof personaChoices>>>(personasRoute);
      const [current] = choices.body.filter(choice => choice.current);
      expect(current?.key).toBe(key);
      expect(await viewerName()).toBe(current?.personName ?? current?.name);
    }

    expect((await t.request(leavePersonaRoute, { method: 'POST', body: {} })).status).toBe(204);
    expect(await viewerName()).toBe(original);
  });

  it('acts as the persona who is nobody in the cast: linked to no Person, with no Grant', async () => {
    const t = await loaded();
    const processor = (await personaChoices(t.ctx, {})).find(choice => choice.key === 'processor')!;
    expect(processor).toMatchObject({ userId: 'demo-persona:processor', name: 'Lívia Mattos', personId: null, personName: null, current: false });
    await switchPersona(t.ctx, { key: 'payroll_analyst' });
    const taken = await expectAuditEvent(t, { action: 'access.persona.taken' }, () => switchPersona(t.ctx, { key: 'processor' }));
    expect(taken).toMatchObject({ key: 'processor', personId: null, current: true });
    const mine = await myAccess(t.ctx, {});
    expect(mine.person).toBeNull();
    expect(mine.grants).toEqual([]);
    expect((await personaChoices(t.ctx, {})).filter(choice => choice.current).map(choice => choice.key)).toEqual(['processor']);
    await expectAuditEvent(t, { action: 'access.persona.left' }, () => leavePersona(t.ctx, {}));
    expect((await personaChoices(t.ctx, {})).some(choice => choice.current)).toBe(false);
    // Leaving again (a second tab) changes nothing and records nothing.
    const left = async () => (await auditEventsOf(t)).filter(event => event.action === 'access.persona.left').length;
    const before = await left();
    await expect(leavePersona(t.ctx, {})).resolves.toBeUndefined();
    expect(await left()).toBe(before);
    await switchPersona(t.ctx, { key: 'manager' });
    expect((await personaChoices(t.ctx, {})).filter(choice => choice.current).map(choice => choice.key)).toEqual(['manager']);
  });
});

describe('the routes', () => {
  it('grant, list and end through the route wrapper', async () => {
    const { t, paulista } = await organization();
    await ensureDefaults(t.ctx);
    const admin = await accessAdministrator(t);
    const user = await viewer(t, 'bruno');
    await seen(user);
    const profiles = await admin.request<{ id: string; key: string }[]>(profilesRoute);
    const hr = profiles.body.find(profile => profile.key === 'hr_generalist')!;
    const created = await admin.request<{ id: string; version: number }>(createGrantRoute, {
      method: 'POST', body: { userId: 'bruno', profileId: hr.id, legalEntityIds: [paulista], reason: 'HR generalist' },
    });
    expect(created).toMatchObject({ status: 201, body: { userId: 'bruno', state: 'in_force' } });
    const listed = await admin.request(grantsRoute, { query: { userId: 'bruno' } });
    expect(listed).toMatchObject({ status: 200, body: { items: [{ id: created.body.id }], total: 1, page: 1 } });
    const stale = await admin.request(endGrantRoute, { method: 'POST', params: { id: created.body.id }, body: {}, headers: { 'if-match': '"9"' } });
    expect(stale).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    const ended = await admin.request(endGrantRoute, { method: 'POST', params: { id: created.body.id }, body: { reason: 'Left' }, headers: { 'if-match': '"1"' } });
    expect(ended).toMatchObject({ status: 200, body: { state: 'ended' } });
    const version = await admin.request(versionRoute, { method: 'POST', params: { id: hr.id }, body: { capabilities: ['huvela.people.view'], dataClasses: ['directory'] }, headers: { 'if-match': '"1"' } });
    expect(version).toMatchObject({ status: 201, body: { version: 2 } });
    const me = await user.request(meRoute);
    expect(me).toMatchObject({ status: 200, body: { userId: 'bruno', grants: [] } });
  });
});

describeAccessCases({
  name: 'GET /sample/records (list)',
  route: listRoute,
  arrange: async () => ({}),
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { items: [] } }),
  population: {
    capability: 'huvela.people.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      await createRecord(t.ctx, { ...subject, name: 'Matrix record' });
      return { request: {} };
    },
  },
  dataClasses: {
    capability: 'huvela.people.view',
    classes: ['compensation', 'health_clinical'],
    fields: ['salary', 'diagnosis'],
    arrange: async (t, subject) => {
      await createRecord(t.ctx, { ...subject, name: 'Matrix record', salary: '9000.00', diagnosis: 'J45' });
      return { request: {} };
    },
  },
  secondRelationship: {
    capability: 'huvela.people.view',
    arrange: async (t, person) => {
      await createRecord(t.ctx, { personId: person.personId, ...person.inside, name: 'Inside' });
      await createRecord(t.ctx, { personId: person.personId, ...person.outside, name: 'Outside' });
      return { request: {} };
    },
  },
});

describeAccessCases({
  name: 'GET /sample/records (restricted payroll)',
  route: listRoute,
  arrange: async () => ({}),
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { items: [] } }),
  dataClasses: {
    capability: 'huvela.people.view',
    classes: ['payroll_restricted'],
    fields: ['deduction'],
    arrange: async (t, subject) => {
      await createRecord(t.ctx, { ...subject, name: 'Matrix record', deduction: 'Pensão alimentícia, 30% do líquido' });
      return { request: {} };
    },
  },
});

describeAccessCases({
  name: 'GET /sample/records/[id]',
  route: getRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Matrix Subject', legalEntityId: legalEntityId!, start: START });
    return { params: { id: (await recordFor(t, subject)).id } };
  },
  population: {
    capability: 'huvela.people.view',
    arrange: async (t, subject) => ({ request: { params: { id: (await createRecord(t.ctx, { ...subject, name: 'Matrix record' })).id } } }),
  },
});

describeAccessCases({
  name: 'PATCH /sample/records/[id] (a write)',
  route: renameRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Matrix Subject', legalEntityId: legalEntityId!, start: START });
    return { method: 'PATCH', params: { id: (await recordFor(t, subject)).id }, body: { name: 'Renamed' } };
  },
  selfWrite: {
    capability: 'huvela.people.manage',
    arrange: async (t, subject) => ({ request: { method: 'PATCH', params: { id: (await createRecord(t.ctx, { ...subject, name: 'Mine' })).id }, body: { name: 'Renamed' } } }),
  },
});

describeAccessCases({
  name: 'GET /sample/self-identification/[id] (self-only)',
  route: selfRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Matrix Subject', legalEntityId: legalEntityId!, start: START });
    return { params: { id: (await createRecord(t.ctx, { ...subject, name: 'Self', selfOnly: true })).id } };
  },
  selfOnly: {
    capability: 'huvela.self.use',
    arrange: async (t, subject) => ({ request: { params: { id: (await createRecord(t.ctx, { ...subject, name: 'Self', selfOnly: true })).id } } }),
  },
});

describeAccessCases({
  name: 'GET /sample/retained/[id] (a read with a reason)',
  route: retainedRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const subject = t.people.addRelationship({ name: 'Matrix Subject', legalEntityId: legalEntityId!, start: START });
    return { params: { id: (await createRecord(t.ctx, { ...subject, name: 'Retained', retained: true })).id }, query: { reason: 'Audit' } };
  },
  requiresReason: {
    capability: 'huvela.people.retained_read',
    arrange: async (t, subject) => ({ request: { params: { id: (await createRecord(t.ctx, { ...subject, name: 'Retained', retained: true })).id } } }),
    withReason: (request, reason) => ({ ...request, query: { reason } }),
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/access/claim',
  route: claimRoute,
  arrange: async () => ({ method: 'POST', body: {} }),
  anotherOrganization: response => expect(response.status).toBeLessThan(500),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/access/links',
  route: linksRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: legalEntityId!, start: START });
    const user = await t.asUser({ id: 'linked' });
    await linkFor(t, user, maria.personId);
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});
