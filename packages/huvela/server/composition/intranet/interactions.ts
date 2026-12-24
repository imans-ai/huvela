/**
 * Composition registration of operation group `interactions` of the `intranet` area: the subject
 * kinds of comments and guidelines confirmations, the notification types of mentions, replies and
 * comments on my post, the item clocks of posts and comments, and the merge re-pointing; and, with
 * `documents`, the subject authorizer of `intranet_comment`, so the files of a comment are read by
 * whoever sees its text. Run at boot by `server/composition/intranet.ts`, in the group order.
 */
import { commentAttachmentAccess, commentKind, registerInteractions } from '../../areas/intranet';
import { registerSubjectAuthorizer } from '../../kernel/documents';

export function register(): void {
  registerInteractions();
  registerSubjectAuthorizer(commentKind, commentAttachmentAccess, { perDocument: true });
}
