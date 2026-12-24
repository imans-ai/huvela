/**
 * Composition registration of the `access` kernel module: the subject kinds of its records, the
 * Home cards that record signed-in users as seen and offer the first administrator claim, the
 * handler of its due work, the unit tree `scopesOf` reads (served by `org`), and the adapter
 * through which a Designated Reviewer's Grant reads the holder's confidentiality Acceptance from
 * the documents kernel, which `access` may not import. Run once at boot by the composition root.
 *
 * The adapter answers for any Person, not only the signed-in one: `profileHolders` asks it about
 * the holders an approval route or a Task owner rule considers. The documents kernel offers no read
 * of "this Person accepted the version in force of this policy" without a Permission of its own, so
 * the adapter reads its tables here, where the wiring lives; it moves to a documents read when one
 * exists.
 */
import { and, eq } from 'drizzle-orm';
import { unitDescendants } from '../areas/org';
import { demoPersonaPermissions, registerAccess, registerGrantAcceptance, registerUnitTree } from '../kernel/access';
import { acceptance, document, documentPolicy } from '../kernel/documents/schema';
import { registerDemoPermissionSource } from '../kernel/http';

export function register(): void {
  registerAccess();
  registerDemoPermissionSource(async ctx => (await demoPersonaPermissions(ctx, {})).permissions);
  // `scopesOf` expands a Grant's units to every unit under them today (ADR 0174).
  registerUnitTree({ descendants: (ctx, input) => unitDescendants(ctx, input) });
  registerGrantAcceptance({
    // The version in force is the policy Document's current version: a newer version of the text
    // asks again, and an Acceptance of an earlier one does not carry over (ADR 0007).
    accepted: async (ctx, { policyId, personId }) => {
      const [row] = await ctx.tx.select({ id: acceptance.id })
        .from(documentPolicy)
        .innerJoin(document, and(eq(document.organizationId, documentPolicy.organizationId), eq(document.id, documentPolicy.documentId)))
        .innerJoin(acceptance, and(
          eq(acceptance.organizationId, document.organizationId),
          eq(acceptance.documentId, document.id),
          eq(acceptance.versionId, document.currentVersionId),
          eq(acceptance.personId, personId),
        ))
        .where(and(eq(documentPolicy.organizationId, ctx.organization.id), eq(documentPolicy.id, policyId)))
        .limit(1);
      return row !== undefined;
    },
  });
}
