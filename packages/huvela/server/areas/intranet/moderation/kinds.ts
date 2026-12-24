/**
 * What the intranet's moderation declares: the subject kinds of its records, the reference Access
 * Profile of community moderators, the processing activity of moderation records, the pages
 * notifications link to, and the Host Permission that edits the word list.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineSubjectKind } from '../../../kernel/ids';

export const moderationCaseKind = defineSubjectKind('intranet_moderation_case');
export const restrictionKind = defineSubjectKind('intranet_publishing_restriction');
export const wordListKind = defineSubjectKind('intranet_word_list');

export const INTRANET_CONFIGURE: PermissionCode = 'huvela.intranet.configure';

/** The reference Access Profile of community moderators: `huvela.intranet.moderate` over the Organization. */
export const COMMUNITY_MODERATOR_PROFILE = 'intranet.community_moderator';

/** The processing activity of Content Reports, cases, decisions, hand-overs and restrictions. */
export const MODERATION_ACTIVITY = 'intranet.moderation';

export const MODERATION_PAGE = '/huvela/intranet/moderation';
export const casePage = (id: string) => `/huvela/intranet/moderation/${id}`;
