/**
 * Export and erase of the area's rows about a Person: every table that carries `person_id` and
 * `legal_entity_id`. Export returns the rows as stored, with the held statement bytes left out;
 * erase (called only by the privacy module's disposal path) deletes one Legal Entity's rows.
 */
import { and, eq, getTableColumns } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { AnyTenantTable, ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

type PersonTable = AnyTenantTable & { personId: AnyPgColumn; legalEntityId: AnyPgColumn };

export async function exportRows(ctx: OperationContext, table: PersonTable, personId: Id, omit: readonly string[] = []): Promise<Record<string, unknown>[]> {
  const rows = await ctx.tx.select().from(table as AnyTenantTable)
    .where(and(eq(table.organizationId, ctx.organization.id), eq(table.personId, personId))) as Record<string, unknown>[];
  const keep = Object.keys(getTableColumns(table)).filter(name => !omit.includes(name));
  return rows.map(row => Object.fromEntries(keep.map(name => [name, row[name]])));
}

export async function eraseRows(ctx: OperationContext, table: PersonTable, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(table as AnyTenantTable)
    .where(and(eq(table.organizationId, ctx.organization.id), eq(table.personId, personId), eq(table.legalEntityId, scope.legalEntityId)));
}
