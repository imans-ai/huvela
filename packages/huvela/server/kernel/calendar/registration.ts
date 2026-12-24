/**
 * What the calendar module registers at boot, called from its composition file: the subject kind
 * of an Organization day. The packs' calendar datasets are registered by the composition file
 * itself, which is the only place that imports packs.
 */
import { subjectKinds } from '../ids';
import { calendarDayKind } from './days';

export function registerCalendar(): void {
  subjectKinds.register(calendarDayKind, 'calendar');
}
