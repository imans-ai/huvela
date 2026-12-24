/**
 * Processing Registry declarations of operation group `publications` of the `intranet` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `intranet.official_communication`: announcements, their versions and language variants and
 *   who authored them; class `internal_content`; basis legitimate interest (legal obligation where
 *   an announcement disseminates mandatory rules), pending validation. Announcements stay as
 *   organisational records: the export returns what the Person authored, and the erase handler
 *   removes the personal byline, never the announcement. Retention: the Official
 *   archive for 24 months after expiry, then publishers only until five years from publication,
 *   under the area's own rule code, which no pack bounds yet; the item-level sweep waits for the
 *   `privacy` kernel's item-scoped rule.
 * - Their images and PDF files: `intranet_attachment` rows (file name, alternative text) and the
 *   Documents of type `intranet_attachment` they point at, in the same class, kept with the
 *   announcement. A Document of an attachment is about no Person.
 *
 * The content is shared across the Legal Entities of the Organization, which for a foreign entity
 * is an international transfer.
 */
import { and, eq } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { OFFICIAL_RETENTION } from './kinds';
import { intranetAttachment, intranetPublication, intranetPublicationVariant, intranetPublicationVersion } from './schema';

async function exportAuthored(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select({ id: intranetPublication.id, kind: intranetPublication.kind, publishedAt: intranetPublication.publishedAt })
    .from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.authorPersonId, personId)));
  return { authored: rows };
}

async function eraseByline(ctx: OperationContext, personId: Id, _scope: ErasureScope) {
  // The announcement stays with its Issuer; only who wrote it is removed.
  await ctx.tx.update(intranetPublication).set({ authorPersonId: null })
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.authorPersonId, personId)));
}

export const privacy = [
  {
    activity: 'intranet.official_communication',
    purposeKey: 'huvela.intranet.publications.privacy.official_communication',
    dataClasses: ['internal_content'],
    tables: [intranetPublication, intranetPublicationVersion, intranetPublicationVariant, intranetAttachment],
    legalBasis: 'legitimate_interest',
    retention: OFFICIAL_RETENTION,
    async export(ctx: OperationContext, personId: Id) {
      return exportAuthored(ctx, personId);
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseByline(ctx, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
