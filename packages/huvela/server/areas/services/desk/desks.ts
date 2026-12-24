/**
 * Desks (ADR 0091), under `huvela.services.configure`:
 *
 * - `saveDesk(ctx, { key, name, profiles, members?, leads?, fallback? })` creates a Desk or
 *   overwrites one (send the version you read). `profiles` are the Access Profiles whose holders
 *   are its Desk Agents; `members` narrows them to named Persons (`null` or absent: every holder);
 *   `leads` are its Desk Leads, among the members when there is a list. The administrator profile
 *   is refused. One Desk is the Organization's fallback Desk.
 * - `desks(ctx, {})`: every Desk with the names of the Persons it names, for the settings page.
 *
 * For the other groups: `findDesk`, `deskByKey` and `desksByIds` read the rows as they are.
 */
import { and, eq, inArray, ne } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { SERVICES_CONFIGURE } from '../offer/kinds';
import { type DeskInput, checkDesk, isDeskProblem } from './domain/desk';
import { noPermission, notFound, refuse } from './errors';
import { deskKind } from './kinds';
import { servicesDesk } from './schema';

export type DeskRow = typeof servicesDesk.$inferSelect;

export interface DeskView {
  readonly id: Id;
  readonly key: string;
  readonly name: string;
  readonly profiles: readonly string[];
  /** `null`: every holder of its profiles is an agent. */
  readonly members: readonly { readonly personId: Id; readonly name: string }[] | null;
  readonly leads: readonly { readonly personId: Id; readonly name: string }[];
  readonly fallback: boolean;
  readonly version: number;
}

export interface SaveDeskInput extends DeskInput {
  readonly key: string;
}

const where = (ctx: OperationContext, ...conditions: Parameters<typeof and>) => and(eq(servicesDesk.organizationId, ctx.organization.id), ...conditions);

export async function deskByKey(ctx: OperationContext, key: string, options: { lock?: boolean } = {}): Promise<DeskRow | null> {
  const query = ctx.tx.select().from(servicesDesk).where(where(ctx, eq(servicesDesk.key, key)));
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

export async function findDesk(ctx: OperationContext, id: Id): Promise<DeskRow> {
  const [row] = await ctx.tx.select().from(servicesDesk).where(where(ctx, eq(servicesDesk.id, id)));
  if (!row) throw notFound('desk');
  return row;
}

export async function desksByIds(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, DeskRow>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(servicesDesk).where(where(ctx, inArray(servicesDesk.id, [...new Set(ids)])));
  return new Map(rows.map(row => [row.id, row]));
}

async function checkPersons(ctx: OperationContext, ids: readonly Id[], field: 'members' | 'leads'): Promise<void> {
  if (ids.length === 0) return;
  const known = await people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
  const unknown = ids.findIndex(id => !known.has(id));
  if (unknown >= 0) throw refuse('invalid_input', 'unknown_person', [field, unknown]);
}

/** Writes a Desk without the Permission check; the command, the defaults and the demo come here. */
export async function writeDesk(ctx: CommandContext, input: SaveDeskInput): Promise<DeskRow> {
  const checked = checkDesk(input);
  if (isDeskProblem(checked)) throw refuse('invalid_input', checked.rule, checked.field, checked.params ?? {});
  const members = checked.members as readonly Id[] | null;
  const leads = checked.leads as readonly Id[];
  await checkPersons(ctx, members ?? [], 'members');
  await checkPersons(ctx, leads, 'leads');
  const existing = await deskByKey(ctx, checked.key, { lock: true });
  if (existing) ctx.expectVersion(existing.version);
  if (checked.fallback) {
    const [other] = await ctx.tx.select({ key: servicesDesk.key }).from(servicesDesk)
      .where(where(ctx, eq(servicesDesk.fallback, true), ...(existing ? [ne(servicesDesk.id, existing.id)] : [])));
    if (other) throw refuse('domain_rule_violated', 'fallback_taken', ['fallback'], { desk: other.key });
  }
  const values = { name: checked.name, profileKeys: checked.profiles, memberPersonIds: members, leadPersonIds: leads, fallback: checked.fallback };
  const table = servicesDesk;
  if (existing) {
    const [row] = await ctx.tx.update(table).set({ ...values, version: existing.version + 1 }).where(where(ctx, eq(table.id, existing.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'services.desk.saved',
      subject: { kind: deskKind, id: existing.id },
      changes: [{
        table,
        id: existing.id,
        fields: [
          { column: table.name, from: existing.name, to: values.name },
          { column: table.profileKeys, from: JSON.stringify(existing.profileKeys), to: JSON.stringify(values.profileKeys) },
          { column: table.memberPersonIds, from: JSON.stringify(existing.memberPersonIds), to: JSON.stringify(values.memberPersonIds) },
          { column: table.leadPersonIds, from: JSON.stringify(existing.leadPersonIds), to: JSON.stringify(values.leadPersonIds) },
          { column: table.fallback, from: existing.fallback, to: values.fallback },
        ],
      }],
    });
    return row!;
  }
  const [row] = await ctx.tx.insert(table).values({ organizationId: ctx.organization.id, key: checked.key, ...values }).returning();
  await recordAuditEvent(ctx, {
    action: 'services.desk.saved',
    subject: { kind: deskKind, id: row!.id },
    changes: [{
      table,
      id: row!.id,
      fields: [
        { column: table.key, to: checked.key },
        { column: table.name, to: values.name },
        { column: table.profileKeys, to: JSON.stringify(values.profileKeys) },
        { column: table.memberPersonIds, to: JSON.stringify(values.memberPersonIds) },
        { column: table.leadPersonIds, to: JSON.stringify(values.leadPersonIds) },
        { column: table.fallback, to: values.fallback },
      ],
    }],
  });
  return row!;
}

async function viewOf(ctx: OperationContext, rows: readonly DeskRow[]): Promise<DeskView[]> {
  const ids = [...new Set(rows.flatMap(row => [...(row.memberPersonIds ?? []), ...row.leadPersonIds]))];
  const names = ids.length === 0 ? new Map<Id, string>() : await people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
  const named = (list: readonly Id[]) => list.map(personId => ({ personId, name: names.get(personId) ?? '' }));
  return rows.map(row => ({
    id: row.id,
    key: row.key,
    name: row.name,
    profiles: row.profileKeys,
    members: row.memberPersonIds === null ? null : named(row.memberPersonIds),
    leads: named(row.leadPersonIds),
    fallback: row.fallback,
    version: row.version,
  }));
}

/** Creates or overwrites a Desk. */
export const saveDesk = defineCommand('services.saveDesk', async (ctx, input: SaveDeskInput): Promise<DeskView> => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  const [view] = await viewOf(ctx, [await writeDesk(ctx, input)]);
  return view!;
});

/** Every Desk of the Organization, by key. */
export const desks = defineQuery('services.desks', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly DeskView[] }> => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  const rows = await ctx.tx.select().from(servicesDesk).where(where(ctx)).orderBy(servicesDesk.key);
  return { items: await viewOf(ctx, rows) };
});
