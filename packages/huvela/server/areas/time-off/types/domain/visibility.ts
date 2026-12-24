/**
 * The visibility floor of an Absence Type (ADR 0032). Pure.
 *
 * A line manager sees the type of a report's absence only when the type's visibility is
 * `category`; the core forces "dates only" for the health categories, whatever the type or the
 * Organization chose.
 */
import type { AbsenceCategory, ManagerVisibility } from '../ports';

/** Categories whose manager visibility the core forces to `dates_only`. */
export const HEALTH_CATEGORIES: readonly AbsenceCategory[] = ['sickness', 'work_accident'];

/** The visibility after the core floor. */
export function effectiveVisibility(category: AbsenceCategory, chosen: ManagerVisibility): ManagerVisibility {
  return HEALTH_CATEGORIES.includes(category) ? 'dates_only' : chosen;
}
