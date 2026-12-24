import { MANAGE_LIBRARY, authorizeLibraryDocument, checkLibraryReview, libraryFolderKind, libraryItemKind, libraryLeaverWork, libraryReviewWork, onLibraryPersonChanged, reconcileLibraryLeaver } from '../../areas/intranet';
import { registerPublishedArticles } from '../../areas/intranet/ports';
import { movementApplied, relationshipCancelled } from '../../areas/people';
import { publishedArticles } from '../../areas/services';
import { registerCapability } from '../../kernel/access';
import { registerSubjectAuthorizer } from '../../kernel/documents';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { registerWorkHandler } from '../../kernel/scheduler';
import { registerSearch } from './search';

export function register(): void {
  subjectKinds.register(libraryFolderKind, 'intranet');
  subjectKinds.register(libraryItemKind, 'intranet');
  registerCapability(MANAGE_LIBRARY, { owner: 'intranet', self: 'none', manager: 'none' });
  registerSubjectAuthorizer(libraryItemKind, authorizeLibraryDocument, { perDocument: true });
  registerWorkHandler(libraryReviewWork, async (ctx, { payload }) => checkLibraryReview(ctx, payload));
  registerWorkHandler(libraryLeaverWork, async (ctx, { payload }) => reconcileLibraryLeaver(ctx, payload.personId));
  subscribe(movementApplied, { name: 'intranet.libraryAfterMovement', handle: async (ctx, { data }) => onLibraryPersonChanged(ctx, data) });
  subscribe(relationshipCancelled, { name: 'intranet.libraryAfterCancellation', handle: async (ctx, { data }) => onLibraryPersonChanged(ctx, { personId: data.personId, effectiveDate: data.startDate }) });
  registerPublishedArticles(publishedArticles);
  registerSearch();
}
