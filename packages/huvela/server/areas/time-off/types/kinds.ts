/**
 * The subject kind of an Absence Type record (ADR 0013), registered from the group's composition
 * file.
 */
import { defineSubjectKind } from '../../../kernel/ids';

export const absenceTypeKind = defineSubjectKind('time_off_absence_type');
