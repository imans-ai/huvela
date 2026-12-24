/**
 * What a reader of an absence sees of its type (ADR 0032). Pure.
 *
 * - `shownFields`: the copies of the type and category an absence row keeps under the class `time`,
 *   filled only when the type's manager visibility, after the core floor, is `category`. A reader
 *   without `health_occupational` (a line manager) sees the type exactly through them.
 * - `overlayLabel`: what the people area's overlay may say about an absence to one viewer: the
 *   shown category, only for a viewer who reads time off about the person.
 */
import { effectiveVisibility } from '../../types/domain/visibility';
import type { AbsenceCategory, ManagerVisibility } from '../../types/ports';

/** The type and category kept for a reader of `time`, or `null` for both when the type shows dates only. */
export function shownFields(type: { readonly code: string; readonly category: AbsenceCategory; readonly managerVisibility: ManagerVisibility }): {
  readonly shownTypeCode: string | null;
  readonly shownCategory: AbsenceCategory | null;
} {
  const visible = effectiveVisibility(type.category, type.managerVisibility) === 'category';
  return visible ? { shownTypeCode: type.code, shownCategory: type.category } : { shownTypeCode: null, shownCategory: null };
}

/** The overlay's label for one viewer: the shown category for a viewer of time off, else nothing. */
export function overlayLabel(viewer: { readonly readsTimeOff: boolean }, shownCategory: AbsenceCategory | null): string | null {
  return viewer.readsTimeOff ? shownCategory : null;
}
