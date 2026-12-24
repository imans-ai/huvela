/**
 * Operation group `eligibility`'s part of the `career` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import type { DemoSeed } from '../../../demo';
import { saveEligibilityRules } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx) {
    // The recruiting seed's internal shift-lead Posting remains visible to the demo operator,
    // whose continuous service is less than three years.
    await saveEligibilityRules(ctx, { rules: [{ kind: 'organization_months', months: 36 }] });
  },
};
