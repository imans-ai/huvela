/**
 * Operation group `filings`'s part of the `obligations` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import type { DemoSeed } from '../../../demo';
import { recordExternalFiling } from '../responses';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    await recordExternalFiling(ctx, {
      legalEntityId: story.legalEntity('legal-entity:taruvel-industria').id,
      eventType: 'S-1000',
      factDate: story.anchor,
      receipt: 'DEMO-1.1.1000.0001',
    });
  },
};
