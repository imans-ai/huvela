/** Subject kinds, pages and the capability of the `handoff` group. */
import { defineSubjectKind } from '../../../kernel/ids';

export const handoffKind = defineSubjectKind('worktime_handoff');
export const exportProfileKind = defineSubjectKind('worktime_export_profile');

/**
 * Reading and accepting hand-offs and exporting them, through a Grant (the time administrator and
 * the payroll analyst); also the Host Permission of the hand-off page.
 */
export const EXPORT_CAPABILITY = 'huvela.time.export';

export const HANDOFFS_PAGE = '/huvela/time/handoffs';
