/**
 * The subject kinds of the Collective Absence and Blackout Period parts (ADR 0013), registered from
 * the group's composition file, and the pages they open.
 */
import { type Id, defineSubjectKind } from '../../../../kernel/ids';

export const collectiveAbsenceKind = defineSubjectKind('time_off_collective_absence');
export const blackoutKind = defineSubjectKind('time_off_blackout_period');

export const COLLECTIVE_LIST_PAGE = '/huvela/time-off/collective';
export const collectivePage = (id: Id | string) => `${COLLECTIVE_LIST_PAGE}/${id}`;
export const BLACKOUTS_PAGE = '/huvela/time-off/blackouts';
