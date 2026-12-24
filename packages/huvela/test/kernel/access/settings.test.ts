/**
 * The access settings through the module's entry point and routes: the capability catalogue
 * with its owners, needs and presets; a profile's name and description, duplicating and retiring
 * it; the Grants list's search, filters and paging; the Grant detail; Organization scoping; and the
 * demo the pages show.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemo } from '../../../server/demo/runner';
import {
  capabilityCatalogue, createProfile, createProfileVersion, duplicateProfile, endGrant, getGrant, getProfile, grantAccess, listGrants, listProfiles, registerCapability,
  retireProfile, searchGrants,
} from '../../../server/kernel/access';
import { defaults } from '../../../server/kernel/access/defaults';
import { demo } from '../../../server/kernel/access/demo';
import type { Id } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import catalogueRoute from '../../../server/api/huvela/ui/access/catalogue.get';
import grantRoute from '../../../server/api/huvela/ui/access/grants/[id].get';
import grantsRoute from '../../../server/api/huvela/ui/access/grants.get';
import duplicateRoute from '../../../server/api/huvela/ui/access/profiles/[id]/duplicate.post';
import retireRoute from '../../../server/api/huvela/ui/access/profiles/[id]/retire.post';
import { type TestContext, accessAdministrator, createTestContext, expectAuditEvent, seen, testLegalEntities } from '../../support';

beforeAll(() => {
  registerDefaults('access', defaults);
});

/** An Organization with its defaults, two Legal Entities and an access administrator. */
async function organization() {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [paulista, lisboa] = await testLegalEntities(t, 2);
  const admin = await accessAdministrator(t);
  await seen(admin);
  return { t, admin, paulista: paulista!, lisboa: lisboa! };
}

async function user(t: TestContext, id: string, name = id) {
  const other = await t.asUser({ id, name, email: `${id}@taruvel.example` }, { permissions: ['huvela.self.use'] });
  await seen(other);
  return other;
}

const byKey = async (admin: TestContext, key: string) => (await listProfiles(admin.ctx, {})).find(profile => profile.key === key)!;
const day = (offset: number) => LocalDate.addDays(LocalDate.parse('2026-11-14'), offset);

describe('the capability catalogue', () => {
  it('lists every code the module knows, with its owner and what it needs', async () => {
    const { admin } = await organization();
    const unregister = registerCapability('huvela.sample.approve', { owner: 'sample', self: 'none', manager: 'none', needs: { read: 'huvela.sample.view', dataClasses: ['employment'] } });
    try {
      await createProfile(admin.ctx, { name: 'Odd one', capabilities: ['huvela.sample.unlisted'], dataClasses: ['directory'] });
      const { capabilities } = await capabilityCatalogue(admin.ctx, {});
      const entry = (code: string) => capabilities.find(item => item.code === code);
      expect(entry('huvela.self.use')).toMatchObject({ owner: 'access', readCapability: null, dataClasses: [], grantOnly: false });
      expect(entry('huvela.people.merge')).toMatchObject({ grantOnly: true });
      // A class Permission opens its Data Class; its change code also needs its read code.
      expect(entry('huvela.compensation.read')).toMatchObject({ dataClasses: ['compensation'], readCapability: null });
      expect(entry('huvela.protected.manage')).toMatchObject({ dataClasses: ['protected'], readCapability: 'huvela.protected.read' });
      // Declared with the registration.
      expect(entry('huvela.sample.approve')).toMatchObject({ owner: 'sample', readCapability: 'huvela.sample.view', dataClasses: ['employment'] });
      // Known only because a profile holds it: no owner.
      expect(entry('huvela.sample.unlisted')).toMatchObject({ owner: null, readCapability: null, dataClasses: [] });
      // A code of a default profile that nobody registered is there too.
      expect(entry('huvela.people.view')).toBeDefined();
      expect(capabilities.map(item => item.code)).toEqual([...capabilities.map(item => item.code)].sort());
    }
    finally {
      unregister();
    }
  });

  it('offers the default profiles at their current versions as presets, never a customer\'s own', async () => {
    const { admin } = await organization();
    const hr = await byKey(admin, 'hr_generalist');
    await createProfileVersion(admin.ctx, { profileId: hr.id, capabilities: [...hr.current.capabilities, 'huvela.directory.view'], dataClasses: hr.current.dataClasses }, { expectedVersion: 1 });
    await createProfile(admin.ctx, { name: 'Ours', capabilities: ['huvela.people.view'], dataClasses: ['directory'] });
    const { presets } = await capabilityCatalogue(admin.ctx, {});
    expect(presets.map(preset => preset.key)).toEqual(['employee', 'manager', 'hr_generalist', 'payroll_analyst', 'recruiter', 'health_professional', 'privacy_officer', 'administrator']);
    expect(presets.find(preset => preset.key === 'hr_generalist')).toMatchObject({
      labelKey: 'huvela.access.profiles.defaults.hr_generalist',
      version: 2,
      capabilities: expect.arrayContaining(['huvela.directory.view', 'huvela.people.manage']),
    });
  });

  it('needs huvela.access.view', async () => {
    const { t } = await organization();
    const nobody = await t.asUser({ id: 'nobody' }, { permissions: ['huvela.self.use'] });
    await expect(capabilityCatalogue(nobody.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('a profile of the customer\'s own', () => {
  it('carries a description, and changes its name and description with its next version', async () => {
    const { t, admin } = await organization();
    const made = await createProfile(admin.ctx, { name: 'Benefits', description: 'Plans and eligibility.', capabilities: ['huvela.people.view'], dataClasses: ['directory'] });
    expect(made).toMatchObject({ name: 'Benefits', description: 'Plans and eligibility.', state: 'in_force', retiredAt: null, version: 1 });
    const renamed = await expectAuditEvent(t, { action: 'access.profile.versioned', changed: ['access_profile.name', 'access_profile.description'] }, () => createProfileVersion(admin.ctx, {
      profileId: made.id, name: 'Benefits analyst', description: 'Plans, eligibility and enrolment.', capabilities: ['huvela.people.view'], dataClasses: ['directory'],
    }, { expectedVersion: 1 }));
    expect(renamed).toMatchObject({ name: 'Benefits analyst', description: 'Plans, eligibility and enrolment.', version: 2 });
    // Absent: kept. The same content again changes nothing.
    await expect(createProfileVersion(admin.ctx, { profileId: made.id, capabilities: ['huvela.people.view'], dataClasses: ['directory'] }, { expectedVersion: 2 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.access.errors.nothing_changed' });
    await expect(createProfileVersion(admin.ctx, { profileId: made.id, name: ' ', capabilities: ['huvela.people.view'], dataClasses: ['directory'] }, { expectedVersion: 2 }))
      .rejects.toMatchObject({ details: { issues: [{ path: ['name'] }] } });
    // The version the page was opened on: a stale one is a conflict.
    await expect(createProfileVersion(admin.ctx, { profileId: made.id, capabilities: ['huvela.people.view', 'huvela.org.view'], dataClasses: ['directory'] }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('a default profile takes neither a name nor a description', async () => {
    const { admin } = await organization();
    const employee = await byKey(admin, 'employee');
    expect(employee).toMatchObject({ isDefault: true, description: null, state: 'in_force' });
    await expect(createProfileVersion(admin.ctx, { profileId: employee.id, name: 'Staff', capabilities: employee.current.capabilities, dataClasses: employee.current.dataClasses }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.access.errors.reference_basics' });
  });

  it('is duplicated from any profile\'s current version under a new name', async () => {
    const { t, admin } = await organization();
    const payroll = await byKey(admin, 'payroll_analyst');
    const copy = await expectAuditEvent(t, { action: 'access.profile.created' }, () => duplicateProfile(admin.ctx, { id: payroll.id, name: 'Payroll analyst (copy)' }));
    expect(copy).toMatchObject({ name: 'Payroll analyst (copy)', isDefault: false, version: 1, labelKey: null });
    expect(copy.current.capabilities).toEqual(payroll.current.capabilities);
    expect(copy.current.dataClasses).toEqual(payroll.current.dataClasses);
    await expect(duplicateProfile(admin.ctx, { id: payroll.id, name: '  ' })).rejects.toMatchObject({ details: { issues: [{ path: ['name'] }] } });
  });

  it('is retired once no Grant of it is in force or scheduled, and then gives no Grant and takes no version', async () => {
    const { t, admin, paulista } = await organization();
    await user(t, 'bruno');
    const made = await createProfile(admin.ctx, { name: 'Audit', capabilities: ['huvela.people.view'], dataClasses: ['directory'] });
    const grant = await grantAccess(admin.ctx, { userId: 'bruno', profileId: made.id, legalEntityIds: [paulista], reason: 'Audit' });
    await grantAccess(admin.ctx, { userId: 'bruno', profileId: made.id, legalEntityIds: [paulista], from: day(10), reason: 'Next audit' });
    await expect(retireProfile(admin.ctx, { id: made.id }, { expectedVersion: 1 })).rejects.toMatchObject({ i18nKey: 'huvela.access.errors.profile_in_use', params: { count: '2' } });
    await endGrant(admin.ctx, { id: grant.id }, { expectedVersion: 1 });
    const scheduled = (await listGrants(admin.ctx, { profileId: made.id, state: 'scheduled' }))[0]!;
    await endGrant(admin.ctx, { id: scheduled.id }, { expectedVersion: 1 });
    await expect(retireProfile(admin.ctx, { id: made.id }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'version_conflict' });
    const retired = await expectAuditEvent(t, { action: 'access.profile.retired', changed: ['access_profile.retired_at'] }, () => retireProfile(admin.ctx, { id: made.id }, { expectedVersion: 1 }));
    expect(retired).toMatchObject({ state: 'retired', retiredAt: expect.any(String) });
    await expect(grantAccess(admin.ctx, { userId: 'bruno', profileId: made.id, legalEntityIds: [paulista], reason: 'Again' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.access.errors.profile_retired', details: { issues: [{ path: ['profileId'] }] } });
    await expect(createProfileVersion(admin.ctx, { profileId: made.id, capabilities: ['huvela.org.view'], dataClasses: ['directory'] }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.access.errors.profile_retired' });
    await expect(retireProfile(admin.ctx, { id: made.id }, { expectedVersion: 1 })).rejects.toMatchObject({ i18nKey: 'huvela.access.errors.profile_retired' });
    expect((await getProfile(admin.ctx, { id: made.id })).state).toBe('retired');
    // A retired profile can still be copied.
    expect(await duplicateProfile(admin.ctx, { id: made.id, name: 'Audit 2027' })).toMatchObject({ state: 'in_force' });
  });

  it('a default profile is never retired', async () => {
    const { admin } = await organization();
    const recruiter = await byKey(admin, 'recruiter');
    await expect(retireProfile(admin.ctx, { id: recruiter.id }, { expectedVersion: 1 })).rejects.toMatchObject({ i18nKey: 'huvela.access.errors.reference_retire' });
  });
});

describe('the Grants list', () => {
  /** Eight Grants: users Ana, Bruno and Carla over profiles, Legal Entities, kinds and states. */
  async function arranged() {
    const base = await organization();
    const { t, admin, paulista, lisboa } = base;
    await user(t, 'ana', 'Ana Prado');
    await user(t, 'bruno', 'Bruno Lima');
    await user(t, 'carla', 'Carla Dias');
    const hr = await byKey(admin, 'hr_generalist');
    const recruiter = await byKey(admin, 'recruiter');
    const benefits = await createProfile(admin.ctx, { name: 'Benefits desk', capabilities: ['huvela.people.view'], dataClasses: ['directory'] });
    const give = (userId: string, profileId: Id, extra: Partial<Parameters<typeof grantAccess>[1]> = {}) => grantAccess(admin.ctx, {
      userId, profileId, legalEntityIds: [paulista], reason: `${userId} works`, ...extra,
    });
    const anaHr = await give('ana', hr.id);
    const anaEvery = await give('ana', recruiter.id, { legalEntityIds: null, justification: 'Hires for both' });
    const brunoLisboa = await give('bruno', hr.id, { legalEntityIds: [lisboa] });
    const brunoTemporary = await give('bruno', benefits.id, { kind: 'temporary', until: day(30) });
    const carlaScheduled = await give('carla', recruiter.id, { from: day(5) });
    const carlaEnded = await give('carla', hr.id);
    await endGrant(admin.ctx, { id: carlaEnded.id }, { expectedVersion: 1 });
    const anaBenefits = await give('ana', benefits.id);
    const brunoRecruiter = await give('bruno', recruiter.id);
    return { ...base, hr, recruiter, benefits, grants: { anaHr, anaEvery, brunoLisboa, brunoTemporary, carlaScheduled, carlaEnded, anaBenefits, brunoRecruiter } };
  }

  const ids = (page: { items: readonly { id: string }[] }) => page.items.map(item => item.id).sort();

  it('searches by holder and by profile, the copy of a default profile\'s name given by the client', async () => {
    const { admin, hr, grants } = await arranged();
    expect(ids(await searchGrants(admin.ctx, { q: 'ana p' }))).toEqual([grants.anaHr.id, grants.anaEvery.id, grants.anaBenefits.id].sort());
    expect(ids(await searchGrants(admin.ctx, { q: 'BRUNO' }))).toEqual([grants.brunoLisboa.id, grants.brunoTemporary.id, grants.brunoRecruiter.id].sort());
    expect(ids(await searchGrants(admin.ctx, { q: 'benefits DESK' }))).toEqual([grants.brunoTemporary.id, grants.anaBenefits.id].sort());
    expect(ids(await searchGrants(admin.ctx, { q: 'generalista', profileMatches: [hr.id] }))).toEqual([grants.anaHr.id, grants.brunoLisboa.id].sort());
    // A typed % is a letter.
    expect((await searchGrants(admin.ctx, { q: '%' })).total).toBe(0);
  });

  it('filters by state (in force and scheduled by default), holder, profile, kind and a Legal Entity the population reaches', async () => {
    const { admin, lisboa, recruiter, grants } = await arranged();
    expect((await searchGrants(admin.ctx, {})).total).toBe(7);
    expect(ids(await searchGrants(admin.ctx, { state: 'scheduled' }))).toEqual([grants.carlaScheduled.id]);
    expect(ids(await searchGrants(admin.ctx, { state: 'ended' }))).toEqual([grants.carlaEnded.id]);
    expect((await searchGrants(admin.ctx, { state: 'in_force' })).total).toBe(6);
    expect((await searchGrants(admin.ctx, { state: 'all' })).total).toBe(8);
    expect(ids(await searchGrants(admin.ctx, { userId: 'carla', state: 'all' }))).toEqual([grants.carlaScheduled.id, grants.carlaEnded.id].sort());
    expect(ids(await searchGrants(admin.ctx, { profileId: recruiter.id }))).toEqual([grants.anaEvery.id, grants.carlaScheduled.id, grants.brunoRecruiter.id].sort());
    expect(ids(await searchGrants(admin.ctx, { kind: 'temporary' }))).toEqual([grants.brunoTemporary.id]);
    // Over Lisbon: the Grant limited to it and the one over every Legal Entity.
    expect(ids(await searchGrants(admin.ctx, { legalEntityId: lisboa }))).toEqual([grants.brunoLisboa.id, grants.anaEvery.id].sort());
    expect(ids(await searchGrants(admin.ctx, { q: 'ana', profileId: recruiter.id, legalEntityId: lisboa }))).toEqual([grants.anaEvery.id]);
  });

  it('pages newest first with the total of every page', async () => {
    const { admin, grants } = await arranged();
    const first = await searchGrants(admin.ctx, { state: 'all', pageSize: 3 });
    const second = await searchGrants(admin.ctx, { state: 'all', pageSize: 3, page: 2 });
    const third = await searchGrants(admin.ctx, { state: 'all', pageSize: 3, page: 3 });
    expect([first.total, first.page, first.pageSize, first.items.length]).toEqual([8, 1, 3, 3]);
    expect(second.items).toHaveLength(3);
    expect(third.items).toHaveLength(2);
    const every = [...first.items, ...second.items, ...third.items];
    expect(new Set(every.map(item => item.id)).size).toBe(8);
    expect(every[0]!.id).toBe(grants.carlaScheduled.id);
    expect((await searchGrants(admin.ctx, { state: 'all', pageSize: 3, page: 9 })).items).toEqual([]);
    expect((await searchGrants(admin.ctx, { pageSize: 1000 })).pageSize).toBe(100);
  });

  it('shows one Grant read-only: population, period, reason, who gave it and when', async () => {
    const { admin, paulista, grants } = await arranged();
    const detail = await getGrant(admin.ctx, { id: grants.anaHr.id });
    expect(detail).toMatchObject({
      id: grants.anaHr.id,
      userName: 'Ana Prado',
      reason: 'ana works',
      grantedBy: 'access-administrator',
      grantedByName: 'Access Administrator',
      grantedAt: expect.any(String),
      legalEntities: [{ id: paulista, name: expect.stringMatching(/^Test Company/) }],
      endedBy: null,
      endedByName: null,
      profile: { key: 'hr_generalist' },
    });
    expect(await getGrant(admin.ctx, { id: grants.anaEvery.id })).toMatchObject({ legalEntities: null, justification: 'Hires for both' });
    expect(await getGrant(admin.ctx, { id: grants.carlaEnded.id })).toMatchObject({ state: 'ended', endedBy: 'access-administrator', endedByName: 'Access Administrator' });
  });

  it('stays inside the Organization', async () => {
    const { grants } = await arranged();
    const other = await organization();
    expect((await searchGrants(other.admin.ctx, { state: 'all' })).total).toBe(0);
    await expect(getGrant(other.admin.ctx, { id: grants.anaHr.id })).rejects.toMatchObject({ code: 'not_found' });
    const { capabilities, presets } = await capabilityCatalogue(other.admin.ctx, {});
    expect(capabilities.some(item => item.code === 'huvela.people.view')).toBe(true);
    expect(presets.every(preset => preset.version === 1)).toBe(true);
    await expect(retireProfile(other.admin.ctx, { id: grants.anaBenefits.profile.id }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'not_found' });
    await expect(duplicateProfile(other.admin.ctx, { id: grants.anaBenefits.profile.id, name: 'Stolen' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('answers through the routes, with the query string\'s text and numbers', async () => {
    const { admin, hr, benefits, grants } = await arranged();
    const page = await admin.request<{ items: { id: string }[]; total: number; page: number; pageSize: number }>(grantsRoute, {
      query: { q: 'generalista', profileMatches: `${hr.id},${benefits.id}`, state: 'all', page: '1', pageSize: '2' },
    });
    expect(page).toMatchObject({ status: 200, body: { total: 5, page: 1, pageSize: 2 } });
    expect(page.body.items).toHaveLength(2);
    expect(await admin.request(grantsRoute, { query: { pageSize: '0' } })).toMatchObject({ status: 400 });
    const detail = await admin.request(grantRoute, { params: { id: grants.anaHr.id } });
    expect(detail).toMatchObject({ status: 200, body: { grantedByName: 'Access Administrator' } });
    const catalogue = await admin.request<{ capabilities: unknown[]; presets: unknown[] }>(catalogueRoute);
    expect(catalogue.status).toBe(200);
    expect(catalogue.body.presets).toHaveLength(8);
    const copy = await admin.request<{ id: string; version: number }>(duplicateRoute, { method: 'POST', params: { id: hr.id }, body: { name: 'HR (copy)' } });
    expect(copy).toMatchObject({ status: 201, body: { name: 'HR (copy)' } });
    const retired = await admin.request(retireRoute, { method: 'POST', params: { id: copy.body.id }, body: {}, headers: { 'if-match': '"1"' } });
    expect(retired).toMatchObject({ status: 200, body: { state: 'retired' } });
  });
});

describe('the demo of the access settings', () => {
  it('holds a retired and an inconsistent profile of the group\'s own and about thirty Grants in every state and population', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'access', demo }] });
    const profiles = await listProfiles(t.ctx, {});
    const own = profiles.filter(profile => !profile.isDefault);
    expect(own.map(profile => profile.state).sort()).toEqual(['in_force', 'in_force', 'retired']);
    const benefits = own.find(profile => profile.name === 'Analista de benefícios')!;
    // It changes the organisation without reading it, and reads compensation without the class.
    expect(benefits.current.capabilities).toEqual(expect.arrayContaining(['huvela.org.manage', 'huvela.compensation.read']));
    expect(benefits.current.capabilities).not.toContain('huvela.org.view');
    expect(benefits.current.dataClasses).not.toContain('compensation');
    expect(benefits.description).toBeTruthy();
    const all = await searchGrants(t.ctx, { state: 'all', pageSize: 100 });
    expect(all.total).toBeGreaterThanOrEqual(30);
    expect(new Set(all.items.map(grant => grant.state))).toEqual(new Set(['in_force', 'scheduled', 'expired', 'ended']));
    expect(new Set(all.items.map(grant => grant.kind))).toEqual(new Set(['standard', 'temporary']));
    const reach = new Set(all.items.map(grant => (grant.legalEntityIds === null ? 'every' : String(grant.legalEntityIds.length))));
    expect(reach).toEqual(new Set(['every', '1', '2']));
    expect((await searchGrants(t.ctx, {})).total).toBeGreaterThan(20);
  });
});
