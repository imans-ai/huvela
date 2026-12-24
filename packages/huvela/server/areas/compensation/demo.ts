/**
 * The `compensation` area's share of the shared demo story: one part per operation group plus the
 * Brazil pack's part, run in the fixed order below; a `null` part does nothing. The area's
 * dependencies on other modules' seeds are declared here once, for every part. Read by
 * `server/demo/seeds.ts`. A group with no such part is not listed.
 */
import type { DemoSeed } from '../../demo';
import { demo as structures } from './structures/demo';
import { demo as reviews } from './reviews/demo';
import { demo as variable } from './variable/demo';
import { demo as rewards } from './rewards/demo';
import { demo as equity } from './equity/demo';
import { demo as cost } from './cost/demo';

/**
 * A filled part: a `DemoSeed` without dependencies, which this file declares once for the area. It
 * adds its group's facts through entry points, with ids derived from story keys.
 */
type DemoPart = Omit<DemoSeed, 'dependsOn'>;

/** The order in which the parts load. */
const parts: readonly (DemoPart | null)[] = [
  structures,
  reviews,
  rewards,
  variable,
  cost,
  equity,
];

const areaSeed: DemoSeed = {
  dependsOn: ['structure', 'rules', 'catalog', 'documents', 'approvals', 'access', 'org', 'people', 'benefits', 'goals'],
  async seed(ctx, story) {
    for (const part of parts) await part?.seed(ctx, story);
  },
};

/** `null` while no part is filled, so that the runner has nothing of this area to order. */
export const demo: DemoSeed | null = parts.some(part => part !== null) ? areaSeed : null;
