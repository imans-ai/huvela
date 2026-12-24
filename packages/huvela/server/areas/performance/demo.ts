/**
 * The `performance` area's share of the shared demo story: one part per operation group plus the
 * Brazil pack's part, run in the fixed order below; a `null` part does nothing. The area's
 * dependencies on other modules' seeds are declared here once, for every part. Read by
 * `server/demo/seeds.ts`. A group with no such part is not listed.
 */
import type { DemoSeed } from '../../demo';
import { demo as templates } from './templates/demo';
import { demo as cycles } from './cycles/demo';
import { demo as reviews } from './reviews/demo';
import { demo as calibration } from './calibration/demo';
import { demo as feedback } from './feedback/demo';
import { demo as meetings } from './meetings/demo';
import { demo as development } from './development/demo';

/**
 * A filled part: a `DemoSeed` without dependencies, which this file declares once for the area. It
 * adds its group's facts through entry points, with ids derived from story keys.
 */
type DemoPart = Omit<DemoSeed, 'dependsOn'>;

/** The order of the parts, written once, in group order. */
const parts: readonly (DemoPart | null)[] = [
  templates,
  cycles,
  reviews,
  calibration,
  feedback,
  meetings,
  development,
];

const areaSeed: DemoSeed = {
  dependsOn: ['structure', 'catalog', 'documents', 'approvals', 'access', 'custom-fields', 'import', 'org', 'people'],
  async seed(ctx, story) {
    for (const part of parts) await part?.seed(ctx, story);
  },
};

/** `null` while no part is filled, so that the runner has nothing of this area to order. */
export const demo: DemoSeed | null = parts.some(part => part !== null) ? areaSeed : null;
