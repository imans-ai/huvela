/**
 * Subject kinds, page addresses, the Period Lock owner and the capabilities of the `closing` group
 * (ADR 0044). One lock per Time Sheet version, kind `time_sheet`, reopened only by a holder of
 * `huvela.time.reopen` with a reason.
 */
import { defineSubjectKind } from '../../../kernel/ids';
import { definePeriodOwner } from '../../../kernel/periods';

export const timeSheetKind = defineSubjectKind('worktime_time_sheet');
export const timePeriodKind = defineSubjectKind('worktime_time_period');
export const periodCalendarKind = defineSubjectKind('worktime_period_calendar');
export const carriedDifferenceKind = defineSubjectKind('worktime_carried_difference');

export const worktimePeriods = definePeriodOwner({ owner: 'worktime', reopenPermission: 'huvela.time.reopen' });

/** A time specialist's capability for closing, waiving and resolving impacts, through a Grant. */
export const CLOSE_CAPABILITY = 'huvela.time.close';
/** Reading sheets in a Grant's population. */
export const VIEW_CAPABILITY = 'huvela.time.view';
/** Changing a Time Period Calendar (an Organization setting: Host Permission only). */
export const CONFIGURE_PERMISSION = 'huvela.time.configure';
/** Reopening a closed sheet (the Period Lock owner's reopen Permission). */
export const REOPEN_PERMISSION = 'huvela.time.reopen';
/**
 * The area's own capability for the manager's review of a current report's sheet: no self rule (a
 * reviewer never reviews their own sheet), a write over the reporting line.
 */
export const REVIEW_CAPABILITY = 'huvela.time.review';

export const MY_STATEMENT_PAGE = '/huvela/me/time/statement';
export const TEAM_SHEETS_PAGE = '/huvela/team/time/sheets';
export const SHEETS_PAGE = '/huvela/time/sheets';
export const CLOSING_PAGE = '/huvela/time/closing';
