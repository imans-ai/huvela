/**
 * The punch page is a frame ("Pages and navigation": `/huvela/me/time` shows today's expectation,
 * alerts and "n days need attention" beside the punch). Those belong to `worktime`, which
 * `timeclock` never imports (ADR 0041), so `worktime`'s client entry contributes them here. Each
 * section receives `relationshipId` and `localDate` as props. Pure registry: no Vue runtime.
 */
import type { Component } from 'vue';

export interface MyTimeSection {
  /** `<group>.<name>` (`results.today`). */
  readonly id: string;
  /** Position on the page; gaps of ten. Sections at or above 100 come after the receipts. */
  readonly order?: number;
  readonly component: Component;
  /** Also shown when the relationship's Control Mode leaves it without a punch button (exempt). */
  readonly hidesPunch?: boolean;
}

const sections = new Map<string, MyTimeSection>();

/** Adds a section to the punch page; registering an id again replaces it in place. */
export function registerMyTimeSection(section: MyTimeSection): void {
  sections.set(section.id, Object.freeze({ ...section }));
}

/** The sections, ordered. */
export function myTimeSections(): readonly MyTimeSection[] {
  const position = [...sections.keys()];
  return [...sections.values()].sort((a, b) =>
    (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || position.indexOf(a.id) - position.indexOf(b.id));
}
