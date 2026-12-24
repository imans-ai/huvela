/**
 * What the Spaces and Publications groups register at boot, called from their composition files:
 * the subject kinds, the announcement category Catalog, the Request Type
 * `intranet.publication_review`, the notification type, the due work, how the derived rules reach
 * the group's capabilities, and how the author's Person id moves when two Persons are merged.
 */
import { and, eq } from 'drizzle-orm';
import { registerCapability } from '../../../kernel/access';
import { registerRequestType } from '../../../kernel/approvals';
import { registerCatalogKind } from '../../../kernel/catalog';
import type { CommandContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { type MergeRepoint, registerMergeRepoint } from '../../../kernel/people-port';
import { registerItemClock } from '../../../kernel/privacy';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { onPublishDue, publicationReviewType } from './announcements';
import { childImageClock } from './image-policy';
import { INTRANET_ANNOUNCE, INTRANET_POST, INTRANET_VIEW, categoryCatalog, issuerKind, publicationAttachmentKind, publicationKind, spaceKind } from './kinds';
import { intranetPublication } from './schema';
import { importantAnnouncementType, publishScheduledWork } from './signals';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  await ctx.tx.update(intranetPublication).set({ authorPersonId: input.to })
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.authorPersonId, input.from)));
}

const mergeRepoint: MergeRepoint = { module: 'intranet.publications', moves: [intranetPublication.authorPersonId], repoint };

/** The Spaces group's share: its subject kind. */
export function registerSpaces(): void {
  subjectKinds.register(spaceKind, 'intranet');
}

export function registerPublications(): void {
  subjectKinds.register(issuerKind, 'intranet');
  subjectKinds.register(publicationKind, 'intranet');
  subjectKinds.register(publicationAttachmentKind, 'intranet');
  registerCatalogKind(categoryCatalog);
  registerRequestType(publicationReviewType);
  registerItemClock(childImageClock);
  registerNotificationType(importantAnnouncementType);
  registerWorkHandler(publishScheduledWork, async (ctx, work) => onPublishDue(ctx, work.payload.publicationId));
  // Reading and posting are decided by the visibility rule, never by a population: no derived
  // reach. `huvela.intranet.view` is open to the `pre_hire` stage for the Welcome Space (ADR 0081),
  // which the visibility rule limits to that Space. Speaking for an Issuer needs a Grant covering it.
  registerCapability(INTRANET_VIEW, { owner: 'intranet', self: 'none', manager: 'none', stages: ['worker', 'pre_hire'] });
  registerCapability(INTRANET_POST, { owner: 'intranet', self: 'none', manager: 'none' });
  registerCapability(INTRANET_ANNOUNCE, { owner: 'intranet', self: 'none', manager: 'none' });
  registerMergeRepoint(mergeRepoint);
}
