/**
 * The `seeding` kernel module through its entry point: reference defaults inserted once per
 * version and never over a customer's edit, the demo marker, and the existing-data probes.
 */
import { and, asc, eq } from 'drizzle-orm';
import { text } from 'drizzle-orm/pg-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { tenantTable } from '../../server/db/schema/columns';
import { exemptFromAudit } from '../../server/kernel/audit';
import { type CommandContext, defineCommand, defineQuery } from '../../server/kernel/http';
import {
  type DefaultItem, defineDefaults, demoMarker, ensureDefaults, existingData, isDemoOrganization, markDemoOrganization, registerDefaults,
  registerExistingDataProbe,
} from '../../server/kernel/seeding';
import { LocalDate } from '../../server/kernel/time';
import { createFixtureTables, createTestContext } from '../support';

/** A fixture module with reference data a customer may edit, standing in for Access Profiles. */
const fixtureProfile = tenantTable('fixture_profile', {
  code: text('code').notNull(),
  label: text('label').notNull(),
});

const addProfile = defineCommand('fixture.addProfile', async (ctx, input: { code: string; label: string }) => {
  exemptFromAudit(ctx, { reason: 'test fixture' });
  await ctx.tx.insert(fixtureProfile).values({ organizationId: ctx.organization.id, ...input });
});
const relabelProfile = defineCommand('fixture.relabelProfile', async (ctx, input: { code: string; label: string }) => {
  exemptFromAudit(ctx, { reason: 'test fixture' });
  await ctx.tx.update(fixtureProfile).set({ label: input.label })
    .where(and(eq(fixtureProfile.organizationId, ctx.organization.id), eq(fixtureProfile.code, input.code)));
});
const profiles = defineQuery('fixture.profiles', async ctx => ctx.tx.select({ code: fixtureProfile.code, label: fixtureProfile.label })
  .from(fixtureProfile).where(eq(fixtureProfile.organizationId, ctx.organization.id)).orderBy(asc(fixtureProfile.createdAt), asc(fixtureProfile.code)));

const calls: { key: string; previousVersion: number | null }[] = [];
const profileDefault = (code: string, version: number, label: string): DefaultItem => ({
  key: code,
  version,
  async insert(ctx: CommandContext, { previousVersion }) {
    calls.push({ key: `${code}@${version}`, previousVersion });
    await addProfile(ctx, { code: previousVersion === null ? code : `${code}.v${version}`, label });
  },
});

const cleanups: (() => void)[] = [];
const register = (...args: Parameters<typeof registerDefaults>) => cleanups.push(registerDefaults(...args));

beforeAll(() => createFixtureTables({ fixtureProfile }));
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  calls.length = 0;
});

describe('reference defaults', () => {
  it('applies each default only once when first requests overlap', async () => {
    const t = await createTestContext();
    register('fixture-a', defineDefaults([profileDefault('employee', 1, 'Employee')]));
    const results = await Promise.all([ensureDefaults(t.ctx), ensureDefaults(t.ctx), ensureDefaults(t.ctx)]);
    expect(results.flat()).toEqual([{ module: 'fixture-a', key: 'employee', version: 1 }]);
    expect(await profiles(t.ctx, {})).toEqual([{ code: 'employee', label: 'Employee' }]);
    expect(calls).toEqual([{ key: 'employee@1', previousVersion: null }]);
  });

  it('inserts each version once per Organization, in registration order', async () => {
    const t = await createTestContext();
    register('fixture-a', defineDefaults([profileDefault('employee', 1, 'Employee'), profileDefault('manager', 1, 'Manager')]));
    register('fixture-empty', null);

    expect(await ensureDefaults(t.ctx)).toEqual([
      { module: 'fixture-a', key: 'employee', version: 1 },
      { module: 'fixture-a', key: 'manager', version: 1 },
    ]);
    expect(await ensureDefaults(t.ctx)).toEqual([]);

    // A newly registered module makes the next call look at the ledger again: only the new item goes in.
    register('fixture-b', defineDefaults([profileDefault('recruiter', 1, 'Recruiter')]));
    expect(await ensureDefaults(t.ctx)).toEqual([{ module: 'fixture-b', key: 'recruiter', version: 1 }]);
    expect((await profiles(t.ctx, {})).map(row => row.code)).toEqual(['employee', 'manager', 'recruiter']);
    expect(calls.map(call => call.key)).toEqual(['employee@1', 'manager@1', 'recruiter@1']);
  });

  it('leaves a row the customer edited alone, and inserts a new version beside it', async () => {
    const t = await createTestContext();
    register('fixture-a', defineDefaults([profileDefault('employee', 1, 'Employee')]));
    await ensureDefaults(t.ctx);
    await relabelProfile(t.ctx, { code: 'employee', label: 'Colaborador (nosso)' });

    register('fixture-c', defineDefaults([profileDefault('auditor', 1, 'Auditor')]));
    await ensureDefaults(t.ctx);
    expect(await profiles(t.ctx, {})).toContainEqual({ code: 'employee', label: 'Colaborador (nosso)' });

    register('fixture-a', defineDefaults([profileDefault('employee', 2, 'Employee (2027)')]));
    expect(await ensureDefaults(t.ctx)).toEqual([{ module: 'fixture-a', key: 'employee', version: 2 }]);
    expect(calls.at(-1)).toEqual({ key: 'employee@2', previousVersion: 1 });
    expect(await profiles(t.ctx, {})).toEqual([
      { code: 'employee', label: 'Colaborador (nosso)' },
      { code: 'auditor', label: 'Auditor' },
      { code: 'employee.v2', label: 'Employee (2027)' },
    ]);
  });

  it('gives every Organization its own defaults', async () => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    register('fixture-a', defineDefaults([profileDefault('employee', 1, 'Employee')]));
    await ensureDefaults(t.ctx);
    expect(await profiles(other.ctx, {})).toEqual([]);
    expect(await ensureDefaults(other.ctx)).toEqual([{ module: 'fixture-a', key: 'employee', version: 1 }]);
  });

  it('rolls back the defaults and their ledger entries together when an insert fails', async () => {
    const t = await createTestContext();
    const insert = async () => {
      throw new Error('insert failed');
    };
    const failing: DefaultItem = { key: 'broken', version: 1, insert };
    register('fixture-a', defineDefaults([profileDefault('employee', 1, 'Employee'), failing]));
    await expect(ensureDefaults(t.ctx)).rejects.toThrow('insert failed');
    expect(await profiles(t.ctx, {})).toEqual([]);

    register('fixture-a', defineDefaults([profileDefault('employee', 1, 'Employee')]));
    expect(await ensureDefaults(t.ctx)).toEqual([{ module: 'fixture-a', key: 'employee', version: 1 }]);
  });

  it('refuses a declaration with a repeated key or a version below one', () => {
    expect(() => defineDefaults([profileDefault('employee', 1, 'A'), profileDefault('employee', 2, 'B')])).toThrow(/share the key "employee"/);
    expect(() => defineDefaults([profileDefault('employee', 0, 'A')])).toThrow(/whole number from 1/);
  });
});

describe('the demo marker', () => {
  it('says an Organization is a demo Organization only once it is marked, with its anchor', async () => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    expect(await isDemoOrganization(t.ctx)).toBe(false);
    await markDemoOrganization(t.ctx, { anchor: LocalDate.parse('2026-11-14'), groupName: 'Grupo Exemplo', storyVersion: 1 });
    expect(await isDemoOrganization(t.ctx)).toBe(true);
    expect(await demoMarker(t.ctx, {})).toEqual({ anchor: '2026-11-14', groupName: 'Grupo Exemplo', storyVersion: 1 });
    expect(await isDemoOrganization(other.ctx)).toBe(false);
    await expect(markDemoOrganization(t.ctx, { anchor: LocalDate.parse('2026-12-01'), groupName: 'Grupo Exemplo', storyVersion: 1 })).rejects.toThrow();
  });

  it('reports the probes that find data', async () => {
    const t = await createTestContext();
    expect(await existingData(t.ctx, {})).toEqual([]);
    const off = registerExistingDataProbe('fixture.hasProfile', async ctx => (await ctx.tx.select().from(fixtureProfile).where(eq(fixtureProfile.organizationId, ctx.organization.id))).length > 0);
    try {
      expect(await existingData(t.ctx, {})).toEqual([]);
      await addProfile(t.ctx, { code: 'custom', label: 'Custom' });
      expect(await existingData(t.ctx, {})).toEqual(['fixture.hasProfile']);
    }
    finally {
      off();
    }
    expect(await existingData(t.ctx, {})).toEqual([]);
  });
});
