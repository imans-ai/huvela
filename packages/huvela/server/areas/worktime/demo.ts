/**
 * The `worktime` area's share of the shared demo story: one part per operation group plus the
 * Brazil pack's part, run in the fixed order below; a `null` part does nothing. The area's
 * dependencies on other modules' seeds are declared here once, for every part. Read by
 * `server/demo/seeds.ts`. A group with no such part is not listed.
 */
import type { DemoSeed } from '../../demo';
import { demo as arrangements } from './arrangements/demo';
import { demo as rosters } from './rosters/demo';
import { demo as treatment } from './treatment/demo';
import { demo as results } from './results/demo';
import { demo as bank } from './bank/demo';
import { demo as closing } from './closing/demo';
import { demo as handoff } from './handoff/demo';
import { demo as registration } from './registration/demo';

/**
 * A filled part: a `DemoSeed` without dependencies, which this file declares once for the area. It
 * adds its group's facts through entry points, with ids derived from story keys.
 */
type DemoPart = Omit<DemoSeed, 'dependsOn'>;

/** The order of the parts, written once. */
const parts: readonly (DemoPart | null)[] = [
  arrangements,
  rosters,
  treatment,
  results,
  bank,
  closing,
  handoff,
  registration,
];

const areaSeed: DemoSeed = {
  dependsOn: ['structure', 'rules', 'calendar', 'catalog', 'documents', 'approvals', 'access', 'periods', 'people', 'timeclock', 'time-off', 'pay'],
  async seed(ctx, story) {
    for (const part of parts) await part?.seed(ctx, story);
  },
};

/** `null` while no part is filled, so that the runner has nothing of this area to order. */
export const demo: DemoSeed | null = parts.some(part => part !== null) ? areaSeed : null;
