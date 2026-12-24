/**
 * The subject kinds of the privacy module's records (ADR 0013), registered from its composition
 * file, and the "today" retention is decided on.
 */
import type { Context } from '../http';
import { defineSubjectKind } from '../ids';
import { type LocalDate, TimeZone, today } from '../time';

export const processingOverlayKind = defineSubjectKind('processing_overlay');
export const retentionStateKind = defineSubjectKind('retention_state');
export const legalHoldKind = defineSubjectKind('legal_hold');
export const disposalBatchKind = defineSubjectKind('disposal_batch');
/** The confirmation of an activity's retention period at a Legal Entity. */
export const retentionConfirmationKind = defineSubjectKind('retention_confirmation');
/** A data subject's objection to an activity counting their records in statistics (ADR 0162). */
export const statisticsObjectionKind = defineSubjectKind('statistics_objection');
/** One item under an item clock. */
export const clockedItemKind = defineSubjectKind('privacy_clocked_item');
/** One data-subject export, as the access log names it (its id is the export's, its Person the subject's). */
export const personExportKind = defineSubjectKind('privacy_export');

/**
 * The date retention is decided on: the UTC date, one for the whole Organization. Retention runs in
 * months and years, so the hours between zones never decide whether a record is due.
 */
export const privacyToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
