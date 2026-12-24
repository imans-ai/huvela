/**
 * The names the group registers under: its Request Types, its due work, its list contributions,
 * its Notification type and its Home card. Kept apart so the files that use them do not import one
 * another.
 */

/** A termination: the dated fact and its approval. */
export const TERMINATION_REQUEST = 'people.termination';
/** A reinstatement: the end removed, the same relationship and Registration Number. */
export const REINSTATEMENT_REQUEST = 'people.reinstatement';
/** A transfer between Legal Entities: the origin's termination and the destination's hire, one decision. */
export const ENTITY_TRANSFER_REQUEST = 'people.entity_transfer';

/** The people list's worklist of relationships ending soon. */
export const LEAVING_WORKLIST = 'relationships-chains.leaving';
/** The people list's filter on the succession kind of a relationship. */
export const SUCCESSION_FILTER = 'relationships-chains.succession';
/** The Person Record's header badge (leaving on a date, former worker). */
export const ENDING_BADGES = 'relationships-chains.ending';
/** The Home card of a manager whose reports are leaving. */
export const LEAVING_REPORTS_CARD = 'people.leaving-reports';

/** How far ahead "leaving" looks, in days. */
export const LEAVING_HORIZON_DAYS = 60;
