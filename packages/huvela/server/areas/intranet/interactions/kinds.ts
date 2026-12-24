/**
 * What the intranet's posts, comments, reactions and Community Guidelines declare: the subject
 * kinds of their records, the processing activity their data belongs to and the item clocks that
 * end each post and comment on its own day.
 */
import { defineSubjectKind } from '../../../kernel/ids';

export const commentKind = defineSubjectKind('intranet_comment');
export const guidelinesKind = defineSubjectKind('intranet_guidelines');

/** The processing activity of posts, comments, reactions, mentions and guidelines confirmations. */
export const SOCIAL_ACTIVITY = 'intranet.social_participation';

/** The retention rule code of social participation: the item clocks below carry it per record. */
export const SOCIAL_RETENTION = 'intranet.social_participation';
