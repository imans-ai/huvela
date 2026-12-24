/**
 * The Timeline of an Absence Type's attributes (a change of a type has a date). Its subject is the
 * type row; no origin is required (a settings change, not a Movement).
 */
import { defineTimeline } from '../../../kernel/timeline';
import { absenceTypeKind } from './kinds';
import { timeOffAbsenceTypeVersion } from './schema';

export const absenceTypeVersions = defineTimeline({
  name: 'time-off.absence_type',
  table: timeOffAbsenceTypeVersion,
  subject: absenceTypeKind,
});
