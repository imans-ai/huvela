/**
 * Processing Registry declarations of operation group `work-access` of the `assets` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `assets.work_access`: Work Access and Access Reviews; class `employment`; basis legitimate
 *   interest and security; kept two years after removal (the log's default, pending validation;
 *   resolved by the pack's `assets.work_access` rule where available). No
 *   credential is ever held.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { workAccessKind } from './kinds';
import { assetsAccessReview, assetsWorkAccess } from './schema';

const without = (row: object, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
const THIRD_PARTIES = ['organizationId', 'requestedBy', 'activatedBy', 'removalRequestedBy', 'removalConfirmedBy', 'claimedBy', 'answeredBy'];

export const privacy = [
  {
    activity: 'assets.work_access',
    purposeKey: 'huvela.assets.work_access.privacy.work_access',
    dataClasses: ['employment'],
    tables: [assetsWorkAccess, assetsAccessReview],
    legalBasis: 'legitimate_interest',
    retention: 'assets.work_access',
    async export(ctx: OperationContext, personId: Id) {
      const of = ctx.organization.id;
      const access = await ctx.tx.select().from(assetsWorkAccess).where(and(eq(assetsWorkAccess.organizationId, of), eq(assetsWorkAccess.personId, personId)));
      const reviews = await ctx.tx.select().from(assetsAccessReview).where(and(eq(assetsAccessReview.organizationId, of), eq(assetsAccessReview.personId, personId)));
      return { access: access.map(row => without(row, THIRD_PARTIES)), reviews: reviews.map(row => without(row, THIRD_PARTIES)) };
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      const of = ctx.organization.id;
      const ids = (await ctx.tx.select({ id: assetsWorkAccess.id }).from(assetsWorkAccess)
        .where(and(eq(assetsWorkAccess.organizationId, of), eq(assetsWorkAccess.personId, personId), eq(assetsWorkAccess.legalEntityId, scope.legalEntityId), eq(assetsWorkAccess.state, 'removed'),
          scope.instance?.kind === workAccessKind ? eq(assetsWorkAccess.id, scope.instance.id) : undefined))).map(row => row.id);
      if (ids.length === 0) return;
      await ctx.tx.delete(assetsAccessReview).where(and(eq(assetsAccessReview.organizationId, of), inArray(assetsAccessReview.workAccessId, ids)));
      await ctx.tx.delete(assetsWorkAccess).where(and(eq(assetsWorkAccess.organizationId, of), inArray(assetsWorkAccess.id, ids)));
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
