/**
 * The `people` area's Organization settings store: one table of typed keys, each declared by the
 * operation group that owns it (`definePeopleSetting`, registered from its composition file). A key
 * holds its default until the Organization changes it. Reading needs only to be signed in through a
 * route that checks its own Permission; changing needs `huvela.people.configure`, the version the
 * screen read, and records an audit event.
 *
 * This group declares two keys: the Person Code (off by default) and, where the pack lets the
 * Organization choose, the primary and unique identifier scheme.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { newId } from '../../../../kernel/ids';
import { type PeopleSetting, definePeopleSetting, peopleSettingDeclaration, peopleSettingDeclarations } from './ports';
import { refuse } from './errors';
import { peopleSettingKind } from './kinds';
import { peopleSetting } from './schema';

/** Whether new Persons get a Person Code, a human-facing number that survives a rehire. */
export const personCodeSetting = definePeopleSetting({
  id: 'identity-persons.person_code',
  labelKey: 'huvela.people.identity_persons.settings.person_code',
  schema: z.boolean(),
  defaultValue: false,
});

/** The identifier scheme the Organization makes primary and unique, where its pack lets it choose (`generic`). */
export const primarySchemeSetting = definePeopleSetting<string | null>({
  id: 'identity-persons.primary_scheme',
  labelKey: 'huvela.people.identity_persons.settings.primary_scheme',
  schema: z.string().trim().min(1).max(40).nullable(),
  defaultValue: null,
});

export interface PeopleSettingView {
  readonly key: string;
  readonly labelKey: string;
  readonly value: unknown;
  /** 0 while the key holds its default (no row yet). */
  readonly version: number;
}

/** A setting's value as an audit event holds it: a scalar as it is, anything else as JSON. */
function plain(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return JSON.stringify(value);
}

async function storedRow(ctx: OperationContext, key: string) {
  const [row] = await ctx.tx.select().from(peopleSetting)
    .where(and(eq(peopleSetting.organizationId, ctx.organization.id), eq(peopleSetting.key, key)))
    .limit(1);
  return row ?? null;
}

/** The value of a declared key for this Organization, or its default. */
export async function settingValue<T>(ctx: OperationContext, setting: PeopleSetting<T>): Promise<T> {
  const row = await storedRow(ctx, setting.id);
  if (!row) return setting.defaultValue;
  const parsed = setting.schema.safeParse(row.value);
  return parsed.success ? parsed.data : setting.defaultValue;
}

/** Writes a declared key's value and records the audit event; returns the new version. The caller checked the value. */
export async function storeSetting<T>(ctx: CommandContext, setting: PeopleSetting<T>, value: T, current?: Awaited<ReturnType<typeof storedRow>>): Promise<number> {
  const row = current === undefined ? await storedRow(ctx, setting.id) : current;
  let id = row?.id;
  let version = 1;
  if (row) {
    version = row.version + 1;
    await ctx.tx.update(peopleSetting).set({ value, version }).where(eq(peopleSetting.id, row.id));
  }
  else {
    id = newId();
    await ctx.tx.insert(peopleSetting).values({ id, organizationId: ctx.organization.id, key: setting.id, value });
  }
  await recordAuditEvent(ctx, {
    action: 'people.setting.changed',
    subject: { kind: peopleSettingKind, id: id! },
    changes: [{ table: peopleSetting, id: id!, fields: [{ column: peopleSetting.value, from: plain(row?.value ?? setting.defaultValue), to: plain(value) }] }],
  });
  return version;
}

/** Every declared key with its value and version, in key order. */
export const peopleSettings = defineQuery('people.settings', async (ctx, _input: Record<string, never>): Promise<PeopleSettingView[]> => {
  const rows = await ctx.tx.select().from(peopleSetting).where(eq(peopleSetting.organizationId, ctx.organization.id));
  const byKey = new Map(rows.map(row => [row.key, row]));
  return [...peopleSettingDeclarations()].sort((a, b) => a.id.localeCompare(b.id)).map((setting) => {
    const row = byKey.get(setting.id);
    const parsed = row ? setting.schema.safeParse(row.value) : null;
    return { key: setting.id, labelKey: setting.labelKey, value: parsed?.success ? parsed.data : setting.defaultValue, version: row?.version ?? 0 };
  });
});

/**
 * Changes one key (send the version read, `0` for a key still at its default). Refuses a key no
 * group declared and a value of the wrong shape.
 */
export const changePeopleSetting = defineCommand('people.changeSetting', async (ctx, input: { key: string; value?: unknown }): Promise<PeopleSettingView> => {
  if (!ctx.can('huvela.people.configure')) throw new HuvelaError('no_permission', { params: { permission: 'huvela.people.configure' } });
  const setting = peopleSettingDeclaration(input.key);
  if (!setting) throw refuse('invalid_input', 'unknown_setting', ['key'], { key: input.key });
  const parsed = setting.schema.safeParse(input.value);
  if (!parsed.success) throw refuse('invalid_input', 'setting_value', ['value'], { key: input.key });
  const row = await storedRow(ctx, setting.id);
  ctx.expectVersion(row?.version ?? 0);
  const version = await storeSetting(ctx, setting, parsed.data, row);
  return { key: setting.id, labelKey: setting.labelKey, value: parsed.data, version };
});
