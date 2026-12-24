import { eq, getTableColumns, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { HuvelaError } from '../errors';
import type { MergeRepoint } from './ports';

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('code' in error && error.code === '23505') return true;
  return error instanceof Error && error.cause !== error && isUniqueViolation(error.cause);
}

/**
 * Re-point explicitly named, scalar Person ID columns. Each update is scoped to the current
 * Organization. If both Persons own incompatible rows, refuse rather than discard either row.
 * The caller's merge transaction rolls back all prior re-pointing on refusal.
 */
export function columnMergeRepoint(input: {
  readonly module: string;
  readonly moves?: readonly AnyPgColumn[];
  readonly keeps?: readonly AnyPgColumn[];
}): MergeRepoint {
  const updates = (input.moves ?? []).map((column) => {
    const organization = getTableColumns(column.table).organizationId;
    if (!organization) throw new TypeError(`${input.module}: Person re-pointing requires an Organization column`);
    return { column, organization };
  });

  return {
    ...input,
    async repoint(ctx, { from, to }) {
      try {
        for (const { column, organization } of updates) {
          await ctx.tx.execute(sql`update ${column.table} set ${sql.identifier(column.name)} = ${to}
            where ${eq(organization, ctx.organization.id)} and ${eq(column, from)}`);
        }
      }
      catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw new HuvelaError('domain_rule_violated', {
          message: `Person references conflict in ${input.module}`,
          details: { rule: 'merge_reference_conflict', module: input.module },
          cause: error,
        });
      }
    },
  };
}
