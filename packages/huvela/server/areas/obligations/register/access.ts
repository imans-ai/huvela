/**
 * Access to the register. An obligation about a person (an admission, a termination) is read and
 * changed through the access module with the relationship as subject, so a viewer outside the
 * population neither sees nor counts it; an obligation about a Legal Entity or a run is an
 * Organization record, checked on the Host Permission alone. The capabilities are reached through
 * Grants only: no self or manager rule reaches them (a manager sees nothing of the register, an
 * employee never sees it).
 */
import { type SQL, and, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { type ProjectedRow, authorize, readWithAccess } from '../../../kernel/access';
import type { QueryDescriptor } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { notFound } from './errors';
import { obligationKind, requirePermission } from './kinds';
import { obligationsObligation } from './schema';

type ObligationRow = typeof obligationsObligation.$inferSelect;

const subject = { person: obligationsObligation.personId, relationship: obligationsObligation.relationshipId, legalEntity: obligationsObligation.legalEntityId };

/** Obligations about a person, read through the access module; `condition` narrows the rows. */
export async function readAboutPeople<R extends { id: Id }>(ctx: OperationContext, input: {
  capability: PermissionCode;
  describe?: QueryDescriptor;
  query: (scope: { readonly where: SQL; readonly select: { readonly accessRules: SQL<string[]>; readonly accessPersonId: typeof obligationsObligation.personId } }) => Promise<readonly R[]>;
}): Promise<ProjectedRow<R>[]> {
  return readWithAccess<R>(ctx, {
    capability: input.capability,
    subjectKind: obligationKind,
    subject,
    tables: [obligationsObligation],
    ...(input.describe ? { describe: input.describe } : {}),
    query: ({ where, select }) => input.query({ where, select: { accessRules: select.accessRules, accessPersonId: obligationsObligation.personId } }),
  });
}

/** The obligation locked for a write, after the access check for its subject. */
export async function authorizeObligationWrite(ctx: CommandContext, obligationId: Id, capability: PermissionCode): Promise<ObligationRow> {
  requirePermission(ctx, capability);
  const [row] = await ctx.tx.select().from(obligationsObligation)
    .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.id, obligationId)))
    .for('update');
  if (!row) throw notFound('obligation');
  if (row.personId) {
    await authorize(ctx, {
      capability,
      subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      classes: ['employment'],
    });
  }
  return row;
}
