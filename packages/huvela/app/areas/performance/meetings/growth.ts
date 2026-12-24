/**
 * The Growth pages as frames: For me › Growth and My team › Growth draw the sections registered
 * here, in `order`, so that feedback, 1:1s, Development Plans, mentoring and `learning` each add
 * theirs without editing the page. A section draws its own heading and states; one with nothing to
 * show for the viewer draws its empty state with the first action.
 *
 * ```ts
 * registerGrowthSection({ lens: 'me', id: 'performance.one_on_ones', order: 20, component: OneOnOnesSection });
 * ```
 */
import { type Component, markRaw } from 'vue';

export type GrowthLens = 'me' | 'team';

export interface GrowthSection {
  readonly lens: GrowthLens;
  /** `<module folder>.<snake_case>`, unique per lens. */
  readonly id: string;
  /** Gaps of ten: feedback 10, 1:1s 20, the Development Plan 30, other areas from 40. */
  readonly order: number;
  readonly component: Component;
}

const sections = new Map<string, GrowthSection>();

/** Adds a section to a Growth page; registering the same id again replaces it. */
export function registerGrowthSection(section: GrowthSection): void {
  sections.set(`${section.lens}:${section.id}`, { ...section, component: markRaw(section.component) });
}

/** The sections of one Growth page, in order. */
export function growthSections(lens: GrowthLens): GrowthSection[] {
  return [...sections.values()].filter(section => section.lens === lens).sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
}
