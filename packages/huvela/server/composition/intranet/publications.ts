/**
 * Composition registration of operation group `publications` of the `intranet` area: its subject
 * kinds, the announcement category Catalog, the approvals effect for `intranet.publication_review`,
 * the notification type, the due work `intranet.publishScheduled`, the capability rules and the
 * merge re-pointing; and, with `documents`, the subject authorizers of Publications and their
 * versioned attachments. Run at boot by `server/composition/intranet.ts`, in the group order.
 */
import { publicationAttachmentAccess, publicationAttachmentDocumentAccess, publicationAttachmentKind, publicationKind, registerPublications } from '../../areas/intranet';
import { registerPublicationRecordLink } from '../../areas/intranet/ports';
import { askHrRecordLinkKind } from '../../areas/services';
import { registerSubjectAuthorizer } from '../../kernel/documents';

export function register(): void {
  registerPublications();
  registerPublicationRecordLink(askHrRecordLinkKind);
  registerSubjectAuthorizer(publicationKind, publicationAttachmentAccess);
  registerSubjectAuthorizer(publicationAttachmentKind, publicationAttachmentDocumentAccess);
}
