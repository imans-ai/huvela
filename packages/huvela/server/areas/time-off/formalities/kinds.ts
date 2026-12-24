/**
 * The subject kind of an Absence Formality (ADR 0013), registered from the group's composition
 * file, and the capabilities it works under.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineSubjectKind } from '../../../kernel/ids';

export const formalityKind = defineSubjectKind('time_off_formality');

/** Reading Formalities. */
export const VIEW: PermissionCode = 'huvela.time_off.view';
/** Completing a Formality locally or waiving it. */
export const MANAGE: PermissionCode = 'huvela.time_off.manage';

/** The page of an absence, where its Formalities show. */
export const absencePage = (absenceId: string): string => `/huvela/time-off/absences/${absenceId}`;
/** The leaves page, whose overdue-Formalities worklist links here. */
export const FORMALITIES_PAGE = '/huvela/time-off/leaves?tab=formalities';
