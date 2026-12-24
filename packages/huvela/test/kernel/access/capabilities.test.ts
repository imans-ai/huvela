/**
 * Capability ownership and reference Access Profiles of other modules, through
 * the access module's entry point: the boot test over the whole composition root, the refusals of
 * `registerCapability`, an own code's derived rules read by `readWithAccess` and `authorize`, and
 * profiles shipped and extended from another module's defaults.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { fragments } from '../../../manifest';
import type { ManifestFragment } from '../../../manifest/fragment';
import { compose, moduleNames } from '../../../server/composition';
import {
  SHARED_CAPABILITIES, type WriteRequest, authorize, capabilityRegistrations, defineReferenceProfile, extendReferenceProfile, getProfile, involvementRegistrations, listProfiles,
  readWithAccess, registerCapability,
} from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defineQuery } from '../../../server/kernel/http';
import { defineDefaults, ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import {
  accessAdministrator, createFixtureTables, createTestContext, grantFor, linkFor, testLegalEntities, testSubjectKind,
} from '../../support';
import { accessSampleRecord, createRecord } from './sample';

const START = LocalDate.parse('2024-01-02');
const SERVER = fileURLToPath(new URL('../../../server', import.meta.url));

beforeAll(async () => {
  await createFixtureTables({ accessSampleRecord });
});

/** Every `.ts` file under a folder. */
function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

/** The module a server file belongs to: its kernel module, area, or the module of its composition file. */
function moduleOf(file: string): string | null {
  const [zone, name] = relative(SERVER, file).split('/');
  if ((zone === 'kernel' || zone === 'areas') && name) return name;
  if (zone === 'composition' && name) return name.replace(/\.ts$/, '');
  return null;
}

const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('the boot test: capabilities over the whole composition root', () => {
  it('registers the shared capabilities once, from access, with their rules', () => {
    compose();
    const registrations = capabilityRegistrations();
    for (const [code, rules] of Object.entries(SHARED_CAPABILITIES)) {
      expect(registrations.find(item => item.code === code)).toEqual({ code, owner: 'access', ...rules });
    }
    expect(SHARED_CAPABILITIES).toEqual({
      'huvela.self.use': { self: 'write', manager: 'none', stages: ['worker', 'former'] },
      'huvela.team.use': { self: 'read', manager: 'read', stages: ['worker'] },
    });
  });

  it('registers every other code from the module whose Manifest fragment declares it', () => {
    compose();
    const declaredBy = new Map<string, string>();
    for (const [module, fragment] of fragments) {
      for (const permission of (fragment as ManifestFragment).permissions ?? []) declaredBy.set(permission.code as string, module);
    }
    const problems = capabilityRegistrations()
      .filter(item => !Object.hasOwn(SHARED_CAPABILITIES, item.code))
      .filter(item => !(moduleNames as readonly string[]).includes(item.owner) || declaredBy.get(item.code) !== item.owner)
      .map(item => `${item.code} registered by ${item.owner}, declared by ${declaredBy.get(item.code) ?? 'no Manifest fragment'}`);
    expect(problems).toEqual([]);
  });

  it('names, at every call site, the module the call sits in', () => {
    const problems: string[] = [];
    for (const file of sources(SERVER)) {
      if (relative(SERVER, file) === 'kernel/access/capabilities.ts') continue;
      const text = withoutComments(readFileSync(file, 'utf8'));
      for (const call of text.matchAll(/\bregisterCapability\(([\s\S]*?)\);/g)) {
        const owner = /owner: '([^']+)'/.exec(call[1] ?? '')?.[1];
        const module = moduleOf(file);
        if (module === null || owner !== module) problems.push(`${relative(SERVER, file)}: owner ${owner ?? '(not a literal)'} in module ${module ?? '(none)'}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('registers every Involvement Rule from its owner\'s composition file, under codes the owner registered', () => {
    compose();
    const problems: string[] = [];
    const sitesByModule = new Map<string, number>();
    for (const file of sources(SERVER)) {
      if (relative(SERVER, file).startsWith('kernel/access/')) continue;
      const text = withoutComments(readFileSync(file, 'utf8'));
      for (const call of text.matchAll(/\bregisterInvolvementRule\(([\s\S]*?)\);/g)) {
        const owner = /id: '([a-z0-9-]+)\./.exec(call[1] ?? '')?.[1];
        const module = moduleOf(file);
        if (!module || !relative(SERVER, file).startsWith('composition/') || (owner && owner !== module)) {
          problems.push(`${relative(SERVER, file)}: rule of ${owner ?? '(named declaration)'} in ${module ?? '(none)'}`);
        }
        else {
          sitesByModule.set(module, (sitesByModule.get(module) ?? 0) + 1);
        }
      }
    }
    const owners = new Map(capabilityRegistrations().map(item => [item.code, item.owner]));
    const rulesByModule = new Map<string, number>();
    for (const rule of involvementRegistrations()) {
      rulesByModule.set(rule.owner, (rulesByModule.get(rule.owner) ?? 0) + 1);
      for (const code of rule.capabilities) if (owners.get(code) !== rule.owner) problems.push(`${rule.id} reaches records under ${code}, owned by ${owners.get(code) ?? 'nobody'}`);
    }
    expect(rulesByModule).toEqual(sitesByModule);
    expect(problems).toEqual([]);
  });
});

describe('registerCapability', () => {
  it('refuses a shared code from an area, whatever its rules', () => {
    compose();
    expect(() => registerCapability('huvela.self.use', { owner: 'time-off', self: 'write', manager: 'none' })).toThrow(/belongs to access/);
    expect(() => registerCapability('huvela.team.use', { owner: 'worktime', self: 'read', manager: 'write' })).toThrow(/belongs to access/);
    expect(() => registerCapability('huvela.team.use', { owner: 'access', self: 'read', manager: 'write' })).toThrow(/other derived rules/);
  });

  it('refuses a code another module registered, a malformed owner and a Grant-only code with a derived rule', () => {
    const unregister = registerCapability('huvela.sample.request', { owner: 'sample', self: 'write', manager: 'none' });
    try {
      expect(() => registerCapability('huvela.sample.request', { owner: 'time-off', self: 'write', manager: 'none' })).toThrow(/owned by sample/);
      expect(() => registerCapability('huvela.sample.request', { owner: 'sample', self: 'write', manager: 'write' })).toThrow(/other derived rules/);
      expect(() => registerCapability('huvela.sample.request', { owner: 'sample', self: 'write', manager: 'none' })).not.toThrow();
    }
    finally {
      unregister();
    }
    expect(() => registerCapability('huvela.sample.other', { owner: 'Time Off', self: 'none', manager: 'none' })).toThrow(/owner/);
    expect(() => registerCapability('huvela.people.merge', { owner: 'people', self: 'none', manager: 'write' })).toThrow(/only through a Grant/);
  });

  it('keeps a code to workers unless its owner names other stages, and checks the list it is given', () => {
    const unregister = registerCapability('huvela.sample.request', { owner: 'sample', self: 'write', manager: 'none' });
    try {
      expect(capabilityRegistrations().find(item => item.code === 'huvela.sample.request')?.stages).toEqual(['worker']);
      expect(() => registerCapability('huvela.sample.request', { owner: 'sample', self: 'write', manager: 'none', stages: ['worker', 'former'] })).toThrow(/other stages/);
    }
    finally {
      unregister();
    }
    const opened = registerCapability('huvela.sample.view', { owner: 'sample', self: 'read', manager: 'read', stages: ['former', 'worker', 'pre_hire'] });
    try {
      expect(capabilityRegistrations().find(item => item.code === 'huvela.sample.view')?.stages).toEqual(['pre_hire', 'worker', 'former']);
    }
    finally {
      opened();
    }
    expect(() => registerCapability('huvela.sample.other', { owner: 'sample', self: 'read', manager: 'read', stages: ['former'] })).toThrow(/always includes worker/);
    expect(() => registerCapability('huvela.sample.other', { owner: 'sample', self: 'read', manager: 'read', stages: ['worker', 'guest' as never] })).toThrow(/not an Actor Stage/);
  });
});

const ask = defineQuery('access-capabilities-test.authorize', async (ctx, input: WriteRequest) => authorize(ctx, input));

const readSample = defineQuery('access-capabilities-test.read', async (ctx, input: { capability: string }) => readWithAccess(ctx, {
  capability: input.capability,
  subjectKind: testSubjectKind,
  subject: { person: accessSampleRecord.personId, relationship: accessSampleRecord.relationshipId, legalEntity: accessSampleRecord.legalEntityId },
  tables: accessSampleRecord,
  query: ({ where, select }) => ctx.tx.select({ id: accessSampleRecord.id, name: accessSampleRecord.name, ...select }).from(accessSampleRecord)
    .where(and(eq(accessSampleRecord.organizationId, ctx.organization.id), where)),
}));

/** Maria manages João; both have a record; Maria's user is linked to her. */
async function team() {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.people.manage'] });
  const [paulista] = await testLegalEntities(t, 1);
  const legalEntityId = paulista!;
  const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId, start: START });
  const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId, start: START, managerId: maria.relationshipId });
  await createRecord(t.ctx, { personId: maria.personId, relationshipId: maria.relationshipId, legalEntityId, name: 'Maria Souza' });
  await createRecord(t.ctx, { personId: joao.personId, relationshipId: joao.relationshipId, legalEntityId, name: 'João Lima' });
  const user = await t.asUser({ id: 'maria' }, { permissions: 'all' });
  await linkFor(t, user, maria.personId);
  return {
    user,
    own: { personId: maria.personId, relationshipId: maria.relationshipId, legalEntityId },
    report: { personId: joao.personId, relationshipId: joao.relationshipId, legalEntityId },
  };
}

describe('an area\'s own capability code', () => {
  it('is written under the self and reporting-line rules its owner registered', async () => {
    const { user, own, report } = await team();
    const write = (subject: typeof own) => ask(user.ctx, { capability: 'huvela.sample.request', subject, classes: ['employment'] });
    await expect(write(own)).rejects.toMatchObject({ code: 'no_access' });
    const unregister = registerCapability('huvela.sample.request', { owner: 'sample', self: 'write', manager: 'write' });
    try {
      await expect(write(own)).resolves.toEqual({ allowedBy: { rule: 'access.self' } });
      await expect(write(report)).resolves.toEqual({ allowedBy: { rule: 'access.reporting_line' } });
    }
    finally {
      unregister();
    }
  });

  it('is read under the reach its owner registered', async () => {
    const { user } = await team();
    const names = async () => (await readSample(user.ctx, { capability: 'huvela.sample.view' })).map(row => row.name).sort();
    expect(await names()).toEqual(['João Lima', 'Maria Souza']);
    const unregister = registerCapability('huvela.sample.view', { owner: 'sample', self: 'read', manager: 'none' });
    try {
      expect(await names()).toEqual(['Maria Souza']);
    }
    finally {
      unregister();
    }
  });

  it('leaves For me and My team on the shared Permissions', async () => {
    compose();
    const { user, own, report } = await team();
    await expect(ask(user.ctx, { capability: 'huvela.self.use', subject: own, classes: ['directory'] })).resolves.toEqual({ allowedBy: { rule: 'access.self' } });
    await expect(ask(user.ctx, { capability: 'huvela.self.use', subject: report, classes: ['directory'] })).rejects.toMatchObject({ code: 'no_access' });
    expect((await readSample(user.ctx, { capability: 'huvela.team.use' })).map(row => row.name).sort()).toEqual(['João Lima', 'Maria Souza']);
  });
});

describe('reference Access Profiles of another module', () => {
  it('ships a new profile and extends an access default from the module\'s own defaults, version by version', async () => {
    const t = await createTestContext();
    registerDefaults('access', accessDefaults);
    const shipped = (version: number, extra: readonly string[]) => defineDefaults([
      defineReferenceProfile({
        key: 'sample.leave_administrator',
        labelKey: 'huvela.sample.profiles.leave_administrator',
        version,
        capabilities: ['huvela.sample.manage', ...extra],
        dataClasses: ['directory', 'employment'],
      }),
      extendReferenceProfile({ profile: 'employee', version, capabilities: ['huvela.sample.request', ...extra], dataClasses: version > 1 ? ['time'] : [] }),
    ]);
    let unregister = registerDefaults('sample', shipped(1, []));
    try {
      await ensureDefaults(t.ctx);
      const admin = await accessAdministrator(t);
      const byKey = async (key: string) => (await listProfiles(admin.ctx, {})).find(profile => profile.key === key)!;
      const shippedProfile = await byKey('sample.leave_administrator');
      expect(shippedProfile).toMatchObject({ isDefault: true, labelKey: 'huvela.sample.profiles.leave_administrator', version: 1 });
      expect(shippedProfile.current).toMatchObject({ capabilities: ['huvela.sample.manage'], dataClasses: ['directory', 'employment'] });
      const employee = await byKey('employee');
      expect(employee.version).toBe(2);
      expect(employee.current).toMatchObject({ capabilities: ['huvela.self.use', 'huvela.directory.view', 'huvela.sample.request'], dataClasses: ['directory'] });

      unregister = registerDefaults('sample', shipped(2, ['huvela.sample.view']));
      await ensureDefaults(t.ctx);
      expect((await byKey('sample.leave_administrator')).current.capabilities).toEqual(['huvela.sample.manage', 'huvela.sample.view']);
      const extended = await getProfile(admin.ctx, { id: employee.id });
      expect(extended.versions.map(version => version.number)).toEqual([3, 2, 1]);
      expect(extended.current).toMatchObject({
        capabilities: ['huvela.self.use', 'huvela.directory.view', 'huvela.sample.request', 'huvela.sample.view'],
        dataClasses: ['directory', 'time'],
      });

      // Applied versions are not applied again.
      expect(await ensureDefaults(t.ctx)).toEqual([]);
    }
    finally {
      unregister();
    }
  });

  it('refuses a profile key outside the declaring module\'s namespace and a profile that does not exist', async () => {
    expect(() => defineReferenceProfile({ key: 'leave_administrator', labelKey: 'x', version: 1, capabilities: ['huvela.sample.manage'], dataClasses: [] })).toThrow(/module folder/);
    expect(() => extendReferenceProfile({ profile: 'employee', version: 0, capabilities: ['huvela.sample.request'] })).toThrow(/whole number/);
    const t = await createTestContext();
    const unregister = registerDefaults('sample', defineDefaults([extendReferenceProfile({ profile: 'sample.missing', version: 1, capabilities: ['huvela.sample.request'] })]));
    try {
      await expect(ensureDefaults(t.ctx)).rejects.toThrow(/does not exist/);
    }
    finally {
      unregister();
    }
  });
});
